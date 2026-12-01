export const handle = { public: true };

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Form,
  useActionData,
  useLoaderData,
  useNavigation,
} from "react-router-dom";
import { SharedReviewClient } from "../utils/sharedReviewClient";
import ReactMarkdown from "react-markdown";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import type { Revision, Comment } from "../types";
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
import { revisionMedia } from "../utils/revisionMedia";
import { headers as privateReviewHeaders, loader as loadSharedRevision, action as submitInvitationVerification } from "./revision.$id.server";

export const headers = privateReviewHeaders;

export const loader = loadSharedRevision;
export const action = submitInvitationVerification;

function VerifyInvitation({ shareToken }: { shareToken: string }) {
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const email = actionData?.email;
  const submitting = navigation.state === "submitting";
  const destination = `?token=${encodeURIComponent(shareToken)}`;

  return (
    <main className="av-anim-fade-in grid min-h-svh place-items-center bg-(--color-bg) p-6">
      <section className="av-surface av-anim-scale-in w-full max-w-md p-6 sm:p-8" aria-labelledby="verify-invitation-heading">
        <span className="text-sm font-bold text-(--color-accent-text)">Avlokan</span>
        <h1 id="verify-invitation-heading" className="mb-2 mt-3 text-xl font-semibold">Verify your invitation</h1>
        <p className="mb-5 text-sm text-(--color-text-secondary)">
          {email ? "Enter the code sent to your email." : "Enter the email address that received the invitation to get a verification code."}
        </p>
        {actionData?.error && <p role="alert" className="mb-4 text-sm text-(--danger)">{actionData.error}</p>}
        {actionData?.message && <p role="status" className="mb-4 text-sm">{actionData.message}</p>}
        <Form method="post" action={destination} className="space-y-3">
          <input type="hidden" name="_action" value={email ? "verify-code" : "send-code"} />
          {email ? (
            <>
              <input type="hidden" name="email" value={email} />
              <label className="av-label" htmlFor="review-code">Verification code</label>
              <input id="review-code" name="code" className="av-input" inputMode="numeric"
                autoComplete="one-time-code" maxLength={8} pattern="[0-9]{8}" required />
            </>
          ) : (
            <>
              <label className="av-label" htmlFor="review-email">Email address</label>
              <input id="review-email" name="email" className="av-input" type="email"
                autoComplete="email" maxLength={254} required />
            </>
          )}
          <button type="submit" disabled={submitting} className="av-btn av-btn-primary w-full">
            {email ? "Verify and open review" : "Send verification code"}
          </button>
        </Form>
        {email && (
          <Form method="post" action={destination} className="mt-3">
            <input type="hidden" name="_action" value="send-code" />
            <input type="hidden" name="email" value={email} />
            <button type="submit" disabled={submitting} className="av-btn av-btn-ghost w-full">Send another code</button>
          </Form>
        )}
      </section>
    </main>
  );
}

export default function RevisionViewer() {
  const { revision, shareToken, reviewerName } = useLoaderData<typeof loader>();
  if (!revision || !reviewerName) return <VerifyInvitation shareToken={shareToken} />;
  return <InvitedReview key={shareToken} revision={revision} shareToken={shareToken} reviewerName={reviewerName} />;
}

type ReviewProps = { revision: Revision; shareToken: string; reviewerName: string };

function InvitedReview(props: ReviewProps) {
  const [denied, setDenied] = useState(false);
  const pb = useMemo(() => new SharedReviewClient(props.revision.id, props.shareToken, () => setDenied(true)),
    [props.revision.id, props.shareToken]);
  if (denied) return <main className="p-6" role="alert">Your review access has ended. Reopen your invitation or request a new one.</main>;
  return <SharedRevision {...props} pb={pb} />;
}

function SharedRevision({ revision, shareToken, reviewerName, pb }: ReviewProps & { pb: SharedReviewClient }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const savedCanvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const discussionRef = useRef<HTMLDivElement>(null);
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
    showModal: isVideo,
  });

  const { activeCommentId, activeAnnotationId, selectionVersion, selectComment, selectDrawing, clearSelection } =
    useFeedbackSelection(videoRef, comments, revision.id, isVideo);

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
    toggleAnnotating,
    undo,
    redo,
    canUndo,
    canRedo,
    canDraw,
    editingDrawing,
    saving,
    needsRetry,
    conflict,
    error: drawingError,
    startNewDrawing,
    reloadSaved,
    saveAsNewDrawing,
  } = useAnnotations({
    pb,
    revision,
    videoRef,
    canvasRef,
    savedCanvasRef,
    containerRef,
    showModal: isVideo,
    selectedAnnotationId: activeAnnotationId,
    selectionVersion,
    guestUrl: `/revision/${revision.id}/drawings?token=${encodeURIComponent(shareToken)}`,
  });

  // Task assignments hook
  const assignments = useTaskAssignments({
    pb,
    revisionId: revision.id,
  });
  const { tasks, createTask, updateTaskStatus } = assignments;

  // Fetch comments when authorized.
  useEffect(() => {
    if (isVideo && revision.id) {
      fetchComments();
    }
  }, [isVideo, revision.id]);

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
            >
              <ReactMarkdown rehypePlugins={[rehypeRaw, rehypeSanitize]}>{revision.description}</ReactMarkdown>
            </div>
          )}
        </div>
      </header>

      {isAudio ? (
        <main className="flex min-h-0 flex-1">
          <AudioReview key={revision.id} pb={pb} revision={revision} user={reviewer} assignments={assignments} sharedReview />
        </main>
      ) : isModel ? (
        <main className="flex min-h-0 flex-1">
          <ModelReview key={revision.id} pb={pb} revision={revision} user={reviewer} assignments={assignments} sharedReview />
        </main>
      ) : !isVideo ? (
        <main className="flex min-h-0 flex-1">
          <ImageReview key={revision.id} pb={pb} revision={revision} user={reviewer} assignments={assignments} sharedReview />
        </main>
      ) : <main className="mx-auto flex min-h-0 w-full flex-1 flex-col gap-4 overflow-y-auto p-3 lg:flex-row lg:overflow-hidden lg:p-4">
          <div className="flex min-h-0 min-w-0 shrink-0 flex-col lg:flex-[2]">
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
                <div className="relative aspect-video min-h-0 flex-none bg-black lg:aspect-auto lg:flex-1" ref={containerRef}>
                  <video
                    ref={videoRef}
                    playsInline
                    src={media.url}
                    controls
                    controlsList="nodownload"
                    disablePictureInPicture
                    className="absolute inset-0 h-full w-full object-contain"
                    style={{ zIndex: 1 }}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: '100%',
                      zIndex: 10,
                      pointerEvents: canDraw ? 'auto' : 'none',
                    }}
                  >
                    <canvas ref={savedCanvasRef} style={{ position: "absolute", inset: 0 }} />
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
                      editingDrawing={editingDrawing}
                      saving={saving}
                      needsRetry={needsRetry}
                      conflict={conflict}
                      error={drawingError}
                      onNew={startNewDrawing}
                      onReload={reloadSaved}
                      onSaveCopy={saveAsNewDrawing}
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
                {!isAnnotating && drawingError && <p className="m-0 text-xs text-(--danger)" role="status">{drawingError}</p>}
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

          <div ref={discussionRef} className="flex h-[min(38rem,100%)] min-h-[18rem] min-w-0 shrink-0 flex-col lg:h-auto lg:min-h-0 lg:flex-1">
            <div
              className="flex min-h-0 flex-1 flex-col"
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
                keepComposerVisible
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
