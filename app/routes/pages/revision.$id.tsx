export const handle = { public: true };

import { useEffect, useRef, useState } from "react";
import {
  Form,
  useActionData,
  useLoaderData,
  useNavigation,
} from "react-router-dom";
import PocketBase from "pocketbase";
import type { LoaderData, Revision, Comment, ShareLink } from "../types";
import { useCommentEditor } from "../components/AssetCard/useCommentEditor";
import { useAnnotations } from "../components/AssetCard/useAnnotations";
import { useTaskAssignments } from "../hooks/useTaskAssignments";
import CommentsPanel from "../components/AssetCard/CommentsPanel";
import AnnotationToolbar from "../components/AssetCard/AnnotationToolbar";
import VideoTimeline from "../components/AssetCard/VideoTimeline";
import { formatRevisionLabel } from "../utils/revisionVersion";

const pb = new PocketBase(import.meta.env.VITE_POCKETBASE_URL);

interface ActionData {
  errors?: {
    form?: string;
  };
  isAuthorized?: boolean;
  userEmail?: string;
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
      await pb.admins.authWithPassword(
        import.meta.env.VITE_SUPERADMIN_EMAIL,
        import.meta.env.VITE_SUPERADMIN_PASSWORD,
        { requestKey: null }
      );
      shareLink = await pb
        .collection("share_links")
        .getFirstListItem<ShareLink>(pb.filter("token = {:token}", { token }), {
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
    const revision = await pb
      .collection("assets_revision")
      .getOne<Revision>(revisionId, { requestKey: null });

    return { revision, comments: [], revisionId };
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
}: {
  request: Request;
  params: { id: string };
}) {
  const formData = await request.formData();
  const submissionType = formData.get("_action");

  if (submissionType === "authorize") {
    const email = formData.get("email") as string;
    if (!email || !email.includes("@")) {
      return { errors: { form: "Please enter a valid email address." } };
    }
    try {
      await pb.admins.authWithPassword(
        import.meta.env.VITE_SUPERADMIN_EMAIL,
        import.meta.env.VITE_SUPERADMIN_PASSWORD,
        { requestKey: null }
      );

      try {
        await pb
          .collection("users")
          .getFirstListItem(`email = "${email}"`, { requestKey: null });
      } catch (e) {
        const randomPassword = crypto.randomUUID();
        await pb.collection("users").create(
          {
            email,
            emailVisibility: false,
            password: randomPassword,
            passwordConfirm: randomPassword,
          },
          { requestKey: null }
        );
      }
      return { isAuthorized: true, userEmail: email };
    } catch (err) {
      console.error("Action Error - Authentication failed:", err);
      return { errors: { form: "Authentication failed. Please try again." } };
    }
  }

  return { errors: { form: "Invalid form submission." } };
}

export default function RevisionViewer() {
  const { revision } = useLoaderData() as LoaderData;
  const actionData = useActionData() as ActionData | undefined;
  const navigation = useNavigation();

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const discussionRef = useRef<HTMLDivElement>(null);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(null);
  const [previewReady, setPreviewReady] = useState(false);
  const revisionLabel = revision.versionNumber ? formatRevisionLabel(revision.versionNumber) : "Revision";

  const [isAuthorized, setIsAuthorized] = useState(() => {
    if (typeof window !== "undefined") {
      return sessionStorage.getItem("isAuthorized") === "true";
    }
    return false;
  });
  const [reviewerName, setReviewerName] = useState<string | null>(() => {
    if (typeof window !== "undefined") {
      return sessionStorage.getItem("reviewerName");
    }
    return null;
  });

  useEffect(() => {
    if (actionData?.isAuthorized && actionData.userEmail) {
      const name = actionData.userEmail.split("@")[0];
      setIsAuthorized(true);
      setReviewerName(name);
      sessionStorage.setItem("isAuthorized", "true");
      sessionStorage.setItem("reviewerName", name);
    }
  }, [actionData]);

  // Reuse the same annotation hook from AssetCard
  const {
    isAnnotating,
    annotationTool,
    setAnnotationTool,
    currentAnnotation,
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
    user: reviewerName ? { name: reviewerName, email: reviewerName } : null,
    videoRef,
    canvasRef,
    containerRef,
    showModal: isAuthorized,
  });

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
    seekToTimestamp,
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
    user: reviewerName ? { name: reviewerName, email: reviewerName } : null,
    videoRef,
    showModal: isAuthorized,
  });

  // Task assignments hook
  const { tasks, createTask, updateTaskStatus } = useTaskAssignments({
    pb,
    revisionId: revision.id,
  });

  // Fetch comments and annotations when authorized
  useEffect(() => {
    if (isAuthorized && revision.id) {
      fetchComments();
      fetchAnnotations();
    }
  }, [isAuthorized, revision.id]);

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
            {revision.video && (
              <video
                key={revision.id}
                src={pb.files.getURL(revision, revision.video) + "#t=0.001"}
                muted playsInline preload="metadata" aria-hidden="true"
                className="absolute inset-0 h-full w-full object-contain"
                style={{ opacity: previewReady ? 1 : 0 }}
                onLoadedData={() => setPreviewReady(true)}
                onError={() => setPreviewReady(false)}
              />
            )}
          </div>
          <h1 style={{ fontSize: 22, fontWeight: 700, margin: "8px 0 4px" }}>
            {revision.title || "Untitled revision"}
          </h1>
          <p style={{ fontSize: 13.5, color: "var(--text-secondary)", margin: "0 0 20px" }}>
            Enter your email to review this cut. The part before @ appears beside your feedback.
          </p>
          <Form method="post">
            <input type="hidden" name="_action" value="authorize" />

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

      <main className="mx-auto flex min-h-0 w-full flex-1 flex-col gap-4 overflow-y-auto p-3 lg:flex-row lg:overflow-hidden lg:p-4">
          <div className="flex min-h-0 min-w-0 flex-col lg:flex-[2]">
            {revision.video && (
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
                    src={pb.files.getURL(revision, revision.video)}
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
                      outline: currentAnnotation?.id === activeAnnotationId
                        ? '2px solid var(--color-accent)'
                        : undefined,
                      outlineOffset: -2,
                      borderRadius: 4,
                    }}
                  >
                    <canvas ref={canvasRef} />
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
                  activeCommentId={activeCommentId} activeAnnotationId={currentAnnotation?.id ?? activeAnnotationId ?? undefined}
                  onMarkerClick={(id, time) => {
                    if (videoRef.current) videoRef.current.currentTime = time;
                    setActiveCommentId(id);
                  }}
                  onAnnotationClick={(id, time) => {
                    if (videoRef.current) videoRef.current.currentTime = time;
                    setActiveAnnotationId(id);
                  }} />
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
                onSeekToTimestamp={seekToTimestamp}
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
      </main>
    </div>
  );
}
