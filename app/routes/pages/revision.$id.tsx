export const handle = { public: true };

import { useEffect, useRef, useState } from "react";
import {
  Form,
  useActionData,
  useLoaderData,
  useNavigation,
} from "react-router-dom";
import { redirectDocument } from "react-router";
import PocketBase from "pocketbase";
import type { LoaderData, Revision, Comment, ShareLink } from "../types";
import { useCommentEditor } from "../components/AssetCard/useCommentEditor";
import { useAnnotations } from "../components/AssetCard/useAnnotations";
import { useTaskAssignments } from "../hooks/useTaskAssignments";
import CommentsPanel from "../components/AssetCard/CommentsPanel";
import AnnotationToolbar from "../components/AssetCard/AnnotationToolbar";
import VideoTimeline from "../components/AssetCard/VideoTimeline";
import { DrawingOutline } from "../components/AssetCard/DrawingOutline";
import { useFeedbackSelection } from "../hooks/useFeedbackSelection";
import { formatRevisionLabel } from "../utils/revisionVersion";
import { ImageReview } from "../components/ImageReview/ImageReview";
import { AudioReview } from "../components/AudioReview/AudioReview";
import { ModelReview } from "../components/ModelReview/ModelReview";
import { isStillImage, revisionMedia } from "../utils/revisionMedia";

const pb = new PocketBase(import.meta.env.VITE_POCKETBASE_URL);
const GUEST_SESSION_TTL_SECONDS = 8 * 60 * 60;
const textEncoder = new TextEncoder();

interface GuestSession {
  revisionId: string;
  shareLinkId: string;
  email: string;
  expires: number;
}

function getServerPocketBaseCredentials() {
  const email = process.env.POCKETBASE_SUPERUSER_EMAIL || process.env.VITE_SUPERADMIN_EMAIL;
  const password = process.env.POCKETBASE_SUPERUSER_PASSWORD || process.env.VITE_SUPERADMIN_PASSWORD;
  if (!email || !password) {
    throw new Error("PocketBase superuser credentials are not configured on the server.");
  }
  return { email, password };
}

function createServerPocketBase() {
  getServerPocketBaseCredentials();
  return new PocketBase(import.meta.env.VITE_POCKETBASE_URL);
}

async function authenticateServerPocketBase(serverPb: PocketBase) {
  const { email, password } = getServerPocketBaseCredentials();
  await serverPb.admins.authWithPassword(email, password, { requestKey: null });
}

function guestSessionSecret() {
  return process.env.GUEST_SESSION_SECRET;
}

function encodeBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeBase64Url(value: string) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function guestSessionKey() {
  const secret = guestSessionSecret();
  if (!secret || secret.length < 32) {
    throw new Error("GUEST_SESSION_SECRET must contain at least 32 characters and be configured on the server.");
  }
  return crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

function guestCookieName(revisionId: string, shareLinkId: string) {
  return `avlokan_guest_${revisionId}_${shareLinkId}`;
}

function readCookie(request: Request, name: string) {
  const entry = request.headers.get("Cookie")?.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  return entry?.slice(name.length + 1);
}

async function signGuestSession(session: GuestSession) {
  const payload = encodeBase64Url(textEncoder.encode(JSON.stringify(session)));
  const signature = await crypto.subtle.sign("HMAC", await guestSessionKey(), textEncoder.encode(payload));
  return `${payload}.${encodeBase64Url(new Uint8Array(signature))}`;
}

async function verifyGuestSession(value: string | undefined, expected: Pick<GuestSession, "revisionId" | "shareLinkId">) {
  if (!value || value.length > 4096) return null;
  try {
    const [payload, encodedSignature, extra] = value.split(".");
    if (!payload || !encodedSignature || extra !== undefined) return null;
    const valid = await crypto.subtle.verify(
      "HMAC",
      await guestSessionKey(),
      decodeBase64Url(encodedSignature),
      textEncoder.encode(payload)
    );
    if (!valid) return null;

    const session = JSON.parse(new TextDecoder().decode(decodeBase64Url(payload))) as GuestSession;
    if (
      session.revisionId !== expected.revisionId ||
      session.shareLinkId !== expected.shareLinkId ||
      !session.email ||
      !Number.isFinite(session.expires) ||
      Date.now() >= session.expires
    ) return null;
    return session;
  } catch {
    return null;
  }
}

interface ActionData {
  errors?: {
    form?: string;
  };
}

export async function loader({
  params,
  request,
}: {
  params: { id: string };
  request: Request;
}) {
  const revisionId = params.id;
  if (!revisionId) {
    throw new Response("Not Found", { status: 404 });
  }
  const url = new URL(request.url);
  const token = url.searchParams.get("token");

  // Look up the share link server-side — the token and expiry live in the
  // "share_links" collection, not in the URL, so a reviewer can't tamper
  // with the expiry by editing the query string.
  let shareLink: ShareLink | null = null;
  if (token) {
    try {
      const serverPb = createServerPocketBase();
      await authenticateServerPocketBase(serverPb);
      shareLink = await serverPb
        .collection("share_links")
        .getFirstListItem<ShareLink>(serverPb.filter("token = {:token}", { token }), {
          requestKey: null,
        });
    } catch (err) {
      console.error("Loader Error - Failed to validate share link:", err);
      shareLink = null;
    }
  }

  if (
    !shareLink ||
    shareLink.revisionId !== revisionId ||
    Date.now() > Number(shareLink.expires)
  ) {
    throw new Response(
      "The share link is invalid or has expired. Please request a new one.",
      { status: 403 }
    );
  }

  try {
    const serverPb = createServerPocketBase();
    await authenticateServerPocketBase(serverPb);
    const revision = await serverPb
      .collection("assets_revision")
      .getOne<Revision>(revisionId, { requestKey: null });

    const guestSession = await verifyGuestSession(
      readCookie(request, guestCookieName(revisionId, shareLink.id)),
      { revisionId, shareLinkId: shareLink.id }
    );

    return {
      revision,
      comments: [],
      revisionId,
      shareToken: token,
      isAuthorized: Boolean(guestSession),
      reviewerName: guestSession?.email.split("@")[0] ?? null,
    };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      console.log("Fetch aborted, likely due to HMR. Ignoring.");
    }
    console.error("Loader Error - Failed to fetch revision data:", error);
    throw new Response("This revision could not be found.", { status: 404 });
  }
}

export async function action({
  request,
  params,
}: {
  request: Request;
  params: { id: string };
}) {
  const formData = await request.formData();
  const submissionType = formData.get("_action");

  if (submissionType === "authorize") {
    const emailInput = formData.get("email");
    const email = typeof emailInput === "string" ? emailInput.trim().toLowerCase() : "";
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { errors: { form: "Please enter a valid email address." } };
    }

    const revisionId = params.id;
    const tokenInput = formData.get("token");
    const token = typeof tokenInput === "string" ? tokenInput : "";
    if (!revisionId || !token) {
      return { errors: { form: "This invitation is invalid or has expired." } };
    }

    try {
      const serverPb = createServerPocketBase();
      await authenticateServerPocketBase(serverPb);
      const shareLink = await serverPb
        .collection("share_links")
        .getFirstListItem<ShareLink>(serverPb.filter("token = {:token}", { token }), { requestKey: null });

      if (
        shareLink.revisionId !== revisionId ||
        !Number.isFinite(Number(shareLink.expires)) ||
        Date.now() >= Number(shareLink.expires)
      ) {
        return { errors: { form: "This invitation is invalid or has expired." } };
      }

      const expires = Math.min(
        Number(shareLink.expires),
        Date.now() + GUEST_SESSION_TTL_SECONDS * 1000
      );
      const session = await signGuestSession({
        revisionId,
        shareLinkId: shareLink.id,
        email,
        expires,
      });
      const maxAge = Math.max(1, Math.floor((expires - Date.now()) / 1000));
      const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
      const cookie = `${guestCookieName(revisionId, shareLink.id)}=${session}; HttpOnly; SameSite=Lax; Path=/revision/${encodeURIComponent(revisionId)}; Max-Age=${maxAge}${secure}`;

      const destination = `/revision/${encodeURIComponent(revisionId)}?${new URLSearchParams({ token })}`;
      return redirectDocument(destination, {
        status: 303,
        headers: { "Set-Cookie": cookie },
      });
    } catch (err) {
      console.error("Action Error - Authentication failed:", err);
      return { errors: { form: "This invitation could not be verified. Please request a new link." } };
    }
  }

  return { errors: { form: "Invalid form submission." } };
}

export default function RevisionViewer() {
  const { revision, shareToken, isAuthorized, reviewerName } = useLoaderData() as LoaderData & {
    shareToken: string;
    isAuthorized: boolean;
    reviewerName: string | null;
  };
  const actionData = useActionData() as ActionData | undefined;
  const navigation = useNavigation();

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const discussionRef = useRef<HTMLDivElement>(null);
  const [previewReady, setPreviewReady] = useState(false);
  const revisionLabel = revision.versionNumber ? formatRevisionLabel(revision.versionNumber) : "Revision";
  const media = revisionMedia(pb, revision);
  const isVideo = media.type === "video";
  const isAudio = media.type === "audio";
  const isModel = media.type === "model";
  const reviewer = reviewerName ? { name: reviewerName, email: reviewerName } : null;

  // Reuse the same comment editor hook from AssetCard
  const {
    comments,
    commentAtCurrentTime,
    commentText,
    timestampPills,
    showCommandPalette,
    filteredCommands,
    selectedCommandIndex,
    timeRangeDuration,
    setTimeRangeDuration,
    handleEditorChange,
    handleEditorMount,
    handleSubmit,
    executeCommand,
    removePill,
    drawingAttachment,
    attachDrawing,
    removeDrawingAttachment,
    fetchComments,
    // @Mentions
    showMentionSuggestions,
    filteredUsers,
    selectedMentionIndex,
    selectMention,
    allUsers,
    // Threading
    replyingTo,
    setReplyingTo,
    cancelReply,
    // Task assignment
  } = useCommentEditor({
    pb,
    revision,
    user: reviewer,
    mediaRef: videoRef,
    showModal: isAuthorized && isVideo,
  });

  const { activeCommentId, activeAnnotationId, selectComment, selectDrawing, clearSelection } =
    useFeedbackSelection(videoRef, comments, revision.id, isAuthorized && isVideo);

  // Reuse the same annotation hook from AssetCard
  const {
    isAnnotating,
    annotationTool,
    setAnnotationTool,
    currentAnnotation,
    selectedDrawingBounds,
    annotations,
    brushColor,
    setBrushColor,
    brushSize,
    setBrushSize,
    annotationDuration,
    setAnnotationDuration,
    saveAnnotation,
    clearCurrentAnnotations,
    fetchAnnotations,
    toggleAnnotating,
    undo,
    redo,
    canUndo,
    canRedo,
  } = useAnnotations({
    pb,
    revision,
    user: reviewer,
    videoRef,
    canvasRef,
    containerRef,
    showModal: isAuthorized && isVideo,
    selectedAnnotationId: activeAnnotationId,
  });

  // Task assignments hook
  const assignments = useTaskAssignments({
    pb,
    revisionId: isAuthorized ? revision.id : "",
  });
  const { tasks, createTask, updateTaskStatus } = assignments;

  // Fetch comments and annotations when authorized
  useEffect(() => {
    if (isAuthorized && isVideo && revision.id) {
      fetchComments();
      fetchAnnotations();
    }
  }, [isAuthorized, isVideo, revision.id]);

  if (!isAuthorized) {
    return (
      <div
        className="av-anim-fade-in"
        style={{
          minHeight: "100svh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "var(--bg)",
          padding: 24,
          fontFamily: "var(--font-sans)",
        }}
      >
        <div
          className="av-anim-scale-in"
          style={{
            background: "var(--bg-elevated)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-xl)",
            boxShadow: "var(--shadow-modal)",
            padding: 32,
            maxWidth: 420,
            width: "100%",
          }}
        >
          <span style={{ fontSize: 13, fontWeight: 700, letterSpacing: "-0.01em", color: "var(--color-accent-text)" }}>
            Avlokan
          </span>
          <div className="relative my-4 grid aspect-video place-items-center overflow-hidden rounded-md bg-black">
            <span className="av-mono text-white">{revisionLabel}</span>
            {isVideo && media.url && (
              <video
                key={revision.id}
                src={media.url + "#t=0.001"}
                muted playsInline preload="metadata" aria-hidden="true"
                className="absolute inset-0 h-full w-full object-contain"
                style={{ opacity: previewReady ? 1 : 0 }}
                onLoadedData={() => setPreviewReady(true)}
                onError={() => setPreviewReady(false)}
              />
            )}
            {isStillImage(media.type) && media.url && (
              <img alt="" src={media.url} draggable={false} className="absolute inset-0 h-full w-full object-contain"
                onError={event => { event.currentTarget.hidden = true; }} />
            )}
          </div>
          <h1 style={{ fontSize: 22, fontWeight: 700, margin: "8px 0 4px" }}>
            {revision.title || "Untitled revision"}
          </h1>
          <p style={{ fontSize: 13.5, color: "var(--text-secondary)", margin: "0 0 20px" }}>
            Enter your email to review this revision. The part before @ appears beside your feedback.
          </p>
          <Form method="post">
            <input type="hidden" name="_action" value="authorize" />
            <input type="hidden" name="token" value={shareToken} />

            {actionData?.errors?.form && (
              <div
                style={{
                  marginBottom: 16,
                  padding: 10,
                  background: "color-mix(in srgb, var(--danger) 10%, transparent)",
                  border: "1px solid color-mix(in srgb, var(--danger) 25%, transparent)",
                  color: "var(--danger)",
                  borderRadius: "var(--radius-md)",
                  fontSize: 13,
                }}
              >
                {actionData.errors.form}
              </div>
            )}

            <label className="av-label" htmlFor="review-email">Email address</label>
            <input
              id="review-email"
              autoComplete="email"
              type="email"
              name="email"
              placeholder="you@company.com"
              className="av-input"
              style={{ marginBottom: 16 }}
              required
              disabled={navigation.state === "submitting"}
            />
            <button
              type="submit"
              disabled={navigation.state === "submitting"}
              className="av-btn av-btn-primary"
              style={{ width: "100%" }}
            >
              {navigation.state === "submitting"
                ? "Opening…"
                : "Open review"}
            </button>
          </Form>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-[100svh] min-h-0 flex-col overflow-hidden bg-(--color-bg)" style={{ fontFamily: "var(--font-sans)" }}>
      <header className="shrink-0 border-b border-(--color-border) bg-(--color-bg-secondary)">
        <div className="mx-auto w-full px-4 py-3 sm:px-6">
          <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: "-0.01em", color: "var(--color-accent-text)" }}>
            Avlokan
          </span>
          <h1 style={{ fontSize: 22, fontWeight: 700, letterSpacing: "-0.02em", color: "var(--text-primary)", margin: "4px 0 0" }}>
            {revision.title}
            {revision.versionNumber && <span className="av-badge av-badge-plain av-mono ml-2">{revisionLabel}</span>}
          </h1>
          {revision.description && (
            <div
              className="prose max-w-none mt-2"
              style={{ fontSize: 14, color: "var(--text-secondary)" }}
              dangerouslySetInnerHTML={{ __html: revision.description }}
            />
          )}
        </div>
      </header>

      {isAudio ? (
        <main className="flex min-h-0 flex-1">
          <AudioReview key={revision.id} pb={pb} revision={revision} user={reviewer} assignments={assignments} />
        </main>
      ) : isModel ? (
        <main className="flex min-h-0 flex-1">
          <ModelReview key={revision.id} pb={pb} revision={revision} user={reviewer} assignments={assignments} />
        </main>
      ) : !isVideo ? (
        <main className="flex min-h-0 flex-1">
          <ImageReview key={revision.id} pb={pb} revision={revision} user={reviewer} assignments={assignments} />
        </main>
      ) : <main className="mx-auto flex min-h-0 w-full flex-1 flex-col gap-4 overflow-y-auto p-3 lg:flex-row lg:overflow-hidden lg:p-4">
          <div className="flex min-h-0 min-w-0 flex-col lg:flex-[2]">
            {media.url && (
              <div
                className="relative flex min-h-0 flex-1 flex-col"
                style={{
                  background: "var(--color-bg-secondary)",
                  border: "1px solid var(--color-border)",
                  borderRadius: "var(--av-radius-lg)",
                  overflow: "hidden",
                }}
              >
                <div className="relative min-h-0 flex-1 bg-black" ref={containerRef}>
                  <video
                    ref={videoRef}
                    playsInline
                    src={media.url}
                    controls
                    controlsList="nodownload"
                    disablePictureInPicture
                    className="absolute inset-0 h-full w-full object-contain"
                    style={{ position: 'relative', zIndex: 1, maxHeight: "100%" }}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: '100%',
                      zIndex: 10,
                      pointerEvents: isAnnotating ? 'auto' : 'none',
                    }}
                  >
                    <canvas ref={canvasRef} />
                    <DrawingOutline bounds={selectedDrawingBounds} />
                  </div>

                  {/* Annotation Toolbar */}
                  {isAnnotating && (
                    <AnnotationToolbar
                      annotationTool={annotationTool}
                      setAnnotationTool={setAnnotationTool}
                      brushColor={brushColor}
                      setBrushColor={setBrushColor}
                      brushSize={brushSize}
                      setBrushSize={setBrushSize}
                      annotationDuration={annotationDuration}
                      setAnnotationDuration={setAnnotationDuration}
                      onSave={saveAnnotation}
                      onClear={clearCurrentAnnotations}
                      onUndo={undo}
                      onRedo={redo}
                      canUndo={canUndo}
                      canRedo={canRedo}
                    />
                  )}

                  {/* Annotation Toggle Button */}
                  <button
                    onClick={toggleAnnotating}
                    className="absolute right-4 top-4 z-20"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      padding: "9px 16px",
                      borderRadius: "var(--av-radius-md)",
                      border: isAnnotating ? "1px solid var(--danger)" : "none",
                      background: isAnnotating ? "color-mix(in srgb, var(--danger) 12%, transparent)" : "var(--accent)",
                      color: isAnnotating ? "var(--danger)" : "var(--color-accent-ink)",
                      fontFamily: "var(--font-sans)",
                      fontSize: 14,
                      fontWeight: 500,
                      letterSpacing: "-0.01em",
                      boxShadow: isAnnotating ? "none" : "var(--shadow-card)",
                      cursor: "pointer",
                      transition: "var(--transition)",
                    }}
                  >
                    {isAnnotating ? 'Exit Annotation' : 'Annotate'}
                  </button>
                </div>
                <div className="shrink-0 border-t border-(--color-border) p-3">
                <VideoTimeline videoRef={videoRef} comments={comments} annotations={annotations}
                  activeCommentId={activeCommentId} activeAnnotationId={activeAnnotationId}
                  onMarkerClick={comment => selectComment(comment, annotations)}
                  onAnnotationClick={selectDrawing}
                  onScrub={clearSelection} />
                <div className="flex flex-wrap items-center justify-between gap-2 px-2 pt-3">
                  <p className="m-0 text-sm">Pause on a frame to leave feedback.</p>
                  <button type="button" className="av-btn av-btn-secondary av-btn-sm" onClick={() => {
                    discussionRef.current?.scrollIntoView({ block: "start" });
                    commentAtCurrentTime();
                  }}>Comment at this time</button>
                </div>
                </div>
              </div>
            )}
          </div>

          <div ref={discussionRef} className="flex min-h-[24rem] min-w-0 flex-col lg:min-h-0 lg:flex-1">
            <div
              style={{
                background: "var(--bg-elevated)",
                border: "1px solid var(--border)",
                borderRadius: "var(--radius-lg)",
                boxShadow: "var(--shadow-card)",
                overflow: "hidden",
              }}
            >
              <CommentsPanel
                comments={comments}
                activeCommentId={activeCommentId}
                isAnnotating={isAnnotating}
                currentAnnotation={currentAnnotation}
                showCommandPalette={showCommandPalette}
                filteredCommands={filteredCommands}
                selectedCommandIndex={selectedCommandIndex}
                timestampPills={timestampPills}
                commentText={commentText}
                timeRangeDuration={timeRangeDuration}
                onTimeRangeDurationChange={setTimeRangeDuration}
                annotations={annotations}
                drawingAttachment={drawingAttachment}
                onAttachDrawing={attachDrawing}
                onRemoveDrawing={removeDrawingAttachment}
                onSelectComment={comment => selectComment(comment, annotations)}
                onExecuteCommand={executeCommand}
                onRemovePill={removePill}
                onEditorChange={handleEditorChange}
                onEditorMount={handleEditorMount}
                onSubmit={handleSubmit}
                // @Mentions
                showMentionSuggestions={showMentionSuggestions}
                filteredUsers={filteredUsers}
                selectedMentionIndex={selectedMentionIndex}
                onSelectMention={selectMention}
                // Threading
                replyingTo={replyingTo}
                onReply={setReplyingTo}
                onCancelReply={cancelReply}
                // Tasks
                tasks={tasks}
                onUpdateTaskStatus={updateTaskStatus}
                // Assign dropdown
                users={allUsers}
                onAssignTask={(comment: Comment, userId: string) => createTask(comment.id, userId, reviewerName || "Reviewer", comment.text)}
              />
            </div>
          </div>
      </main>}
    </div>
  );
}
