import { data, redirectDocument } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import type { Revision } from "../types";
import {
  findActiveInvitation, guestCookieName, readVerifiedGuest,
  signGuestSession, verifyInvitationEmail, GUEST_SESSION_TTL_SECONDS,
} from "../utils/guestSession.server";

const privateHeaders = { "Cache-Control": "private, no-store", "Referrer-Policy": "same-origin" };
const invalidInvitation = "This invitation is invalid or has expired. Please request a new one.";

export function headers() {
  return privateHeaders;
}

interface ActionData {
  email?: string;
  message?: string;
  error?: string;
}

export async function loader({ params, request }: LoaderFunctionArgs) {
  const token = new URL(request.url).searchParams.get("token");
  const invitation = await findActiveInvitation(params.id, token);
  if (!invitation || !token) throw new Response(invalidInvitation, { status: 403, headers: privateHeaders });

  const { serverPb, shareLink } = invitation;
  const guest = await readVerifiedGuest(request, shareLink);
  if (!guest) {
    return data({ shareToken: token, revision: null, reviewerName: null }, { headers: privateHeaders });
  }
  const revision = await serverPb.collection("assets_revision")
    .getOne<Revision>(shareLink.revisionId, { fields: "id,title,description,versionNumber,mediaType,video", requestKey: null }).catch(error => {
      if (error.status === 404) throw new Response("This revision could not be found.", { status: 404, headers: privateHeaders });
      throw error;
    });
  revision.sharedMediaUrl = `/revision/${encodeURIComponent(revision.id)}/media?${new URLSearchParams({ token })}`;
  return data({ shareToken: token, revision, reviewerName: guest.email.split("@")[0] }, { headers: privateHeaders });
}

export async function action({ request, params }: ActionFunctionArgs) {
  const form = await request.formData();
  const operation = form.get("_action");
  const emailInput = form.get("email");
  const email = typeof emailInput === "string" ? emailInput.trim().toLowerCase() : "";
  const respond = (result: ActionData) => data(result, { headers: privateHeaders });
  if (operation !== "send-code" && operation !== "verify-code") {
    return respond({ error: "Invalid form submission." });
  }
  const token = new URL(request.url).searchParams.get("token");
  const invitation = await findActiveInvitation(params.id, token);
  if (!invitation || !token) return respond({ error: invalidInvitation });
  const { serverPb, shareLink } = invitation;
  if (email !== shareLink.recipientEmail) {
    return respond({ error: "Enter the email address that received this invitation." });
  }

  const code = form.get("code");
  if (operation === "verify-code" && (typeof code !== "string" || !/^\d{8}$/.test(code.trim()))) {
    return respond({ email, error: "Enter the eight-digit code from your email." });
  }
  try {
    if (operation === "send-code") {
      await verifyInvitationEmail(serverPb, shareLink);
      return respond({ email, message: "Check your email for an eight-digit verification code." });
    }
    await verifyInvitationEmail(serverPb, shareLink, (code as string).trim());
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (operation === "verify-code") {
      return respond({ email, error: "This code is invalid or has expired. Try again or request a new code." });
    }
    if (status === 429) {
      return respond({ email, message: "A code was recently sent. Check your email or try again in a minute." });
    }
    return respond({ error: "The verification email could not be sent. Try again shortly." });
  }

  const { revisionId } = shareLink;
  const expires = Math.min(shareLink.expires, Date.now() + GUEST_SESSION_TTL_SECONDS * 1000);
  const session = await signGuestSession({ revisionId, shareLinkId: shareLink.id, email, expires, verified: true });
  const maxAge = Math.max(1, Math.floor((expires - Date.now()) / 1000));
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  const cookie = `${guestCookieName(revisionId, shareLink.id)}=${session}; HttpOnly; SameSite=Lax; Path=/revision/${encodeURIComponent(revisionId)}; Max-Age=${maxAge}${secure}`;
  const destination = `/revision/${encodeURIComponent(revisionId)}?${new URLSearchParams({ token })}`;
  return redirectDocument(destination, { status: 303, headers: { ...privateHeaders, "Set-Cookie": cookie } });
}
