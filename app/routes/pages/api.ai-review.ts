import { parseReviewResult } from "../services/aiReviewService";
import type { ActionFunctionArgs } from "react-router";
import PocketBase from "pocketbase";

const GEMINI_MODEL = "gemini-2.0-flash";
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_JSON_BYTES = Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 1024;
const AI_REVIEW_LIMIT_PER_HOUR = 10;
// This sliding window is shared by requests handled by this Node process.
const aiReviewRequests = new Map<string, number[]>();

const ANALYSIS_PROMPT = `You are a professional UI/UX design reviewer. Analyze the provided screenshot of a video frame and identify design issues.

Categorize your findings into these categories:
- typography: Font readability, size hierarchy, consistency, line spacing
- color_contrast: WCAG contrast compliance, foreground/background issues, color harmony
- layout: Alignment, spacing, visual weight distribution, grid consistency
- accessibility: Missing focus indicators, small touch targets, text over busy backgrounds

For each finding, provide:
- category: one of "typography", "color_contrast", "layout", "accessibility"
- severity: "info" (minor suggestion), "warning" (should fix), or "error" (critical issue)
- title: brief one-line title
- description: detailed explanation of the issue
- suggestion: actionable fix recommendation
- bounds: (optional) approximate bounding box as fractions of image dimensions {x, y, width, height} where values are 0-1

Respond ONLY with valid JSON in this exact format:
{
  "summary": "Brief overall assessment of the design (1-2 sentences)",
  "findings": [
    {
      "category": "typography",
      "severity": "warning",
      "title": "...",
      "description": "...",
      "suggestion": "...",
      "bounds": { "x": 0.1, "y": 0.2, "width": 0.3, "height": 0.1 }
    }
  ]
}

If the frame shows non-UI content (e.g. live action video, nature footage), respond with:
{
  "summary": "This frame does not appear to contain UI/design elements to review.",
  "findings": []
}`;

function jsonResponse(body: unknown, status = 200, headers: HeadersInit = {}) {
    return Response.json(body, {
        status,
        headers: { "Cache-Control": "no-store", ...Object.fromEntries(new Headers(headers).entries()) },
    });
}

class PayloadTooLargeError extends Error {}

async function readLimitedJson(request: Request) {
    const contentLength = request.headers.get("Content-Length");
    if (contentLength && Number(contentLength) > MAX_JSON_BYTES) throw new PayloadTooLargeError();
    if (!request.body) throw new Error("Missing request body.");

    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > MAX_JSON_BYTES) {
            await reader.cancel();
            throw new PayloadTooLargeError();
        }
        chunks.push(value);
    }

    const body = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
        body.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(body)) as unknown;
}

async function authorizeRevision(request: Request, revisionId: string) {
    const authorization = request.headers.get("Authorization") ?? "";
    const match = /^Bearer\s+([^\s]+)$/i.exec(authorization);
    if (!match || match[1].length > 4096) return { error: jsonResponse({ error: "Sign in to use AI review." }, 401) };

    const userPb = new PocketBase(import.meta.env.VITE_POCKETBASE_URL);
    userPb.authStore.save(match[1], null);
    try {
        const auth = await userPb.collection("users").authRefresh({ requestKey: null });
        userPb.authStore.save(auth.token, auth.record);
    } catch {
        return { error: jsonResponse({ error: "Your session has expired. Sign in again." }, 401) };
    }

    try {
        // Use the reviewer's token so PocketBase collection rules decide whether
        // this account can access the requested revision.
        const revision = await userPb.collection("assets_revision").getOne(revisionId, { requestKey: null });
        if (revision.mediaType && revision.mediaType !== "video") {
            return { error: jsonResponse({ error: "Frame analysis is available for video revisions." }, 422) };
        }
    } catch {
        return { error: jsonResponse({ error: "You do not have access to this revision." }, 403) };
    }

    return { userId: userPb.authStore.record?.id as string | undefined };
}

function validateImage(image: unknown): image is string {
    if (typeof image !== "string" || image.length === 0 || image.length > Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 4) {
        return false;
    }
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(image)) return false;

    const bytes = Buffer.from(image, "base64");
    return bytes.byteLength > 3 && bytes.byteLength <= MAX_IMAGE_BYTES &&
        bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function reserveAIReview(userId: string, now = Date.now()) {
    const windowStart = now - 60 * 60 * 1000;
    const recent = (aiReviewRequests.get(userId) ?? []).filter((timestamp) => timestamp > windowStart);
    if (recent.length >= AI_REVIEW_LIMIT_PER_HOUR) {
        aiReviewRequests.set(userId, recent);
        return Math.max(1, Math.ceil((recent[0] + 60 * 60 * 1000 - now) / 1000));
    }
    recent.push(now);
    aiReviewRequests.set(userId, recent);
    return null;
}

export async function action({ request }: ActionFunctionArgs) {
    const contentType = request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
    if (contentType !== "application/json") {
        return jsonResponse({ error: "Send the frame as an application/json request." }, 415);
    }

    const revisionId = request.headers.get("X-Review-Revision") ?? "";
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(revisionId)) {
        return jsonResponse({ error: "A valid revision ID is required." }, 400);
    }

    const authorization = await authorizeRevision(request, revisionId);
    if (authorization.error) return authorization.error;
    if (!authorization.userId) return jsonResponse({ error: "Your account could not be verified." }, 401);

    let body: unknown;
    try {
        body = await readLimitedJson(request);
    } catch (error) {
        if (error instanceof PayloadTooLargeError) {
            return jsonResponse({ error: "The captured frame is too large. Use a smaller video frame and try again." }, 413);
        }
        return jsonResponse({ error: "The request body must contain valid JSON." }, 400);
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
        return jsonResponse({ error: "The request must include a captured image." }, 400);
    }
    const { image } = body as { image?: unknown };

    if (!validateImage(image)) {
        return jsonResponse({ error: "The frame must be a valid JPEG smaller than 4 MB." }, 415);
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        return jsonResponse({ error: "AI review is not configured on the server." }, 503);
    }

    const retryAfter = reserveAIReview(authorization.userId);
    if (retryAfter !== null) {
        return jsonResponse(
            { error: "You've reached the AI review limit. Try again after the limit resets." },
            429,
            { "Retry-After": String(retryAfter) }
        );
    }

    try {
        const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`;
        const geminiRes = await fetch(geminiUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                contents: [{ parts: [
                    { text: ANALYSIS_PROMPT },
                    { inlineData: { mimeType: "image/jpeg", data: image } },
                ] }],
                generationConfig: {
                    temperature: 0.3,
                    maxOutputTokens: 4096,
                    responseMimeType: "application/json",
                },
            }),
        });

        if (!geminiRes.ok) {
            if (geminiRes.status === 429) {
                return jsonResponse({ error: "The AI service is busy. Wait a moment and try again." }, 503);
            }
            return jsonResponse({ error: "AI analysis failed. Try another frame or retry in a moment." }, 502);
        }

        try {
            const data = await geminiRes.json();
            const candidate = data?.candidates?.[0];
            const text = candidate?.content?.parts?.[0]?.text;
            if (typeof text !== "string" || (candidate.finishReason && candidate.finishReason !== "STOP")) {
                throw new Error("Missing or incomplete candidate");
            }
            return jsonResponse(parseReviewResult(JSON.parse(text)));
        } catch {
            return jsonResponse({ error: "AI returned an incomplete review. Try another frame." }, 502);
        }
    } catch {
        return jsonResponse({ error: "AI review could not reach the provider. Please retry." }, 502);
    }
}
