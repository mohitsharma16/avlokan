import { formatRevisionLabel } from "../../utils/revisionVersion";
import React, { useState, useEffect, useRef, useCallback } from "react";
import type { AssetCardProps, Comment } from "../../types";
import { useAuth } from "../../contexts/AuthContext";
import { useModalHistory } from "../../hooks/useModalHistory";
import { useAnnotations } from "./useAnnotations";
import type { AnnotationTool } from "./useAnnotations";
import { useCommentEditor } from "./useCommentEditor";
import { useTaskAssignments } from "../../hooks/useTaskAssignments";
import { useVideoZoom } from "../../hooks/useVideoZoom";
import { useKeyboardShortcuts } from "../../hooks/useKeyboardShortcuts";
import AnnotationToolbar from "./AnnotationToolbar";
import CommentsPanel from "./CommentsPanel";
import AIReviewPanel from "./AIReviewPanel";
import VideoTimeline from "./VideoTimeline";
import { DrawingOutline } from "./DrawingOutline";
import { useFeedbackSelection } from "../../hooks/useFeedbackSelection";
import KeyboardShortcutsHelp from "./KeyboardShortcutsHelp";
import { generateShareLink } from "./utils";
import { Badge, type Status } from "../design";
import { ImageReview } from "../ImageReview/ImageReview";
import { AudioReview } from "../AudioReview/AudioReview";
import { ModelReview } from "../ModelReview/ModelReview";
import { isStillImage, revisionMedia } from "../../utils/revisionMedia";

const AssetCard: React.FC<AssetCardProps> = ({ revision, context = [], onOpen, onClose, initiallyOpen = false }) => {
  const { user, pb } = useAuth();
  const media = revisionMedia(pb, revision);
  const isVideo = media.type === "video";
  const isAudio = media.type === "audio";
  const isModel = media.type === "model";
  const videoUrl = isVideo ? media.url : "";
  const reviewer = user ? { name: user.name, email: user.email } : null;
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const savedCanvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [playerContainer, setPlayerContainer] = useState<HTMLDivElement | null>(null);
  const attachPlayer = useCallback((node: HTMLDivElement | null) => {
    containerRef.current = node;
    setPlayerContainer(node);
  }, []);

  const [showModal, setShowModal] = useState(initiallyOpen);
  const openReview = () => {
    setShowModal(true);
    onOpen?.();
  };
  const closeReview = () => {
    setShowModal(false);
    onClose?.();
  };
  useModalHistory(showModal, closeReview, `review-${revision.id}`);
  const [sidebarWidth, setSidebarWidth] = useState(320);
  const [discussionOpen, setDiscussionOpen] = useState(false);
  const discussionId = React.useId();
  const [isResizing, setIsResizing] = useState(false);
  const [showHelpOverlay, setShowHelpOverlay] = useState(false);

  // Snap-to-grid state
  const [snapToGrid, setSnapToGrid] = useState(false);
  const [gridSize, setGridSize] = useState(16);
  const [cursorPosition, setCursorPosition] = useState<{ x: number; y: number } | null>(null);
  const [shapeSize, setShapeSize] = useState<{ w: number; h: number } | null>(null);

  // Comment editor hook
  const {
    comments,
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
    user,
    mediaRef: videoRef,
    showModal: showModal && isVideo,
  });

  const { activeCommentId, activeAnnotationId, selectionVersion, selectComment, selectDrawing, clearSelection } =
    useFeedbackSelection(videoRef, comments, revision.id, showModal && isVideo, true);

  // Annotation hook
  const {
    isAnnotating,
    annotationTool,
    setAnnotationTool,
    currentAnnotation,
    selectedDrawingBounds,
    brushColor,
    setBrushColor,
    brushSize,
    setBrushSize,
    annotationDuration,
    setAnnotationDuration,
    saveAnnotation,
    clearCurrentAnnotations,
    toggleAnnotating,
    fabricCanvasRef,
    undo,
    redo,
    canUndo,
    canRedo,
    deleteSelected,
    annotations,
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
    showModal: showModal && isVideo,
    selectedAnnotationId: activeAnnotationId,
    selectionVersion,
  });

  // Task assignments hook
  const assignments = useTaskAssignments({
    pb,
    revisionId: showModal ? revision.id : "",
  });
  const { tasks, createTask, updateTaskStatus } = assignments;

  // Zoom hook
  const {
    zoomLevel,
    zoomIn,
    zoomOut,
    resetZoom,
    transformStyle,
    isZoomed,
  } = useVideoZoom(playerContainer);

  // Keyboard shortcuts hook
  useKeyboardShortcuts({
    videoRef,
    isModalOpen: showModal,
    onCloseModal: closeReview,
    onSubmitComment: handleSubmit,
    onToggleAnnotating: toggleAnnotating,
    onToggleHelp: () => setShowHelpOverlay((p) => !p),
  });

  // Sidebar resize logic
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return;

      const newWidth = window.innerWidth - e.clientX;
      const minWidth = 280;
      const maxWidth = window.innerWidth * 0.6;

      setSidebarWidth(Math.max(minWidth, Math.min(newWidth, maxWidth)));
    };

    const handleMouseUp = () => {
      setIsResizing(false);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    if (isResizing) {
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
    }

    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isResizing]);

  const handleResizeStart = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizing(true);
  };

  // Fetch comments when the modal opens.
  useEffect(() => {
    if (showModal && isVideo) {
      fetchComments();
    }
  }, [showModal, isVideo, revision.id, pb]);

  // Keyboard shortcuts for annotation tools
  useEffect(() => {
    if (!isAnnotating) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't intercept shortcuts when editing a Textbox on the canvas
      const canvas = fabricCanvasRef.current;
      if (canvas) {
        const activeObj = canvas.getActiveObject();
        if (activeObj && (activeObj as any).isEditing) return;
      }

      // Don't intercept when typing in an input/textarea/contenteditable
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement)?.isContentEditable) return;

      // Undo: Ctrl+Z
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key === 'z') {
        e.preventDefault();
        undo();
        return;
      }

      // Redo: Ctrl+Shift+Z or Ctrl+Y
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'z') {
        e.preventDefault();
        redo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'y') {
        e.preventDefault();
        redo();
        return;
      }

      // Delete selected
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteSelected();
        return;
      }

      // Escape: deselect
      if (e.key === 'Escape') {
        if (canvas) {
          canvas.discardActiveObject();
          canvas.requestRenderAll();
        }
        return;
      }

      // Tool shortcuts (single letter, no modifiers)
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const toolMap: Record<string, AnnotationTool> = {
        v: 'select',
        p: 'pen',
        r: 'rectangle',
        c: 'circle',
        a: 'arrow',
        h: 'highlight',
        t: 'text',
      };

      const tool = toolMap[e.key.toLowerCase()];
      if (tool) {
        setAnnotationTool(tool);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAnnotating, undo, redo, deleteSelected, setAnnotationTool, fabricCanvasRef]);

  const handleShareClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const link = await generateShareLink(pb, revision.id, user?.email);
      await navigator.clipboard.writeText(link);
      alert("Share link copied to clipboard!");
    } catch (err) {
      console.error("Failed to generate share link:", err);
      alert("Failed to generate share link. Please try again.");
    }
  };

  // Review-level status derived from this revision's tasks
  const taskCounts = {
    open: tasks.filter((t: any) => t.status === "open").length,
    in_progress: tasks.filter((t: any) => t.status === "in_progress").length,
    done: tasks.filter((t: any) => t.status === "done").length,
  };
  const reviewStatus: Status =
    tasks.length === 0 ? "in_review"
    : taskCounts.done === tasks.length ? "resolved"
    : taskCounts.in_progress > 0 ? "in_progress"
    : "changes_requested";

  return (
    <>
      {!initiallyOpen && <article
        onClick={openReview}
        className="av-surface av-surface-interactive"
        role="button" tabIndex={0} aria-label={`Open review: ${revision.title || "Untitled revision"}`}
        onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) { e.preventDefault(); openReview(); } }}
        style={{ overflow: "hidden", cursor: "pointer", fontFamily: "var(--font-sans)" }}
      >
        <div style={{ position: "relative", width: "100%", aspectRatio: "16/9", background: "var(--color-bg-tertiary)" }}>
          {videoUrl && (
            <video
              src={videoUrl}
              controls
              style={{ width: "100%", height: "100%", objectFit: "cover" }}
              onClick={(e) => e.stopPropagation()}
            />
          )}
          {isStillImage(media.type) && media.url && (
            <img alt="" src={media.url} loading="lazy" draggable={false} className="h-full w-full object-contain" />
          )}
          {isAudio && <span className="absolute inset-0 grid place-items-center av-eyebrow">Audio</span>}
          {isModel && <span className="absolute inset-0 grid place-items-center av-eyebrow">3D model</span>}
          <span className="av-badge av-badge-plain av-mono" style={{ position: "absolute", top: 10, left: 10, background: "rgba(9,9,11,0.72)", color: "#F5F5F4", borderColor: "rgba(255,255,255,0.16)", backdropFilter: "blur(6px)", pointerEvents: "none" }}>
            {formatRevisionLabel(revision.versionNumber)}
          </span>
        </div>
        <div style={{ padding: "14px 16px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
            <h3 style={{ fontSize: 15, fontWeight: 600, margin: 0, letterSpacing: "-0.02em", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {revision.title || "Untitled revision"}
            </h3>
            <button onClick={handleShareClick} className="av-btn av-btn-ghost av-btn-sm" style={{ flexShrink: 0, color: "var(--color-accent-text)" }} aria-label="Copy share link">
              Share
            </button>
          </div>
          <time className="av-mono" style={{ fontSize: 11, color: "var(--color-text-tertiary)" }}>
            {new Date(revision.created).toLocaleString()}
          </time>
          {!!revision.description && (
            <div
              style={{ fontSize: 13, color: "var(--color-text-secondary)", lineHeight: 1.5, maxHeight: 60, overflow: "hidden" }}
              dangerouslySetInnerHTML={{ __html: revision.description }}
            />
          )}
        </div>
      </article>}

      {showModal && (
        <div role="dialog" aria-modal="true" aria-label={`Review: ${revision.title || "Untitled revision"}`} style={{ position: "fixed", inset: 0, zIndex: 200, background: "var(--color-bg)", display: "flex", flexDirection: "column", fontFamily: "var(--font-sans)" }}>
          {/* ── Review header: path · revision · status · tasks ── */}
          <header style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 56, padding: "0 16px", borderBottom: "1px solid var(--color-border)", background: "var(--color-bg-secondary)", flexWrap: "wrap" }}>
            <button onClick={closeReview} className="av-btn av-btn-secondary" aria-label="Back to revisions">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
              Back
              <span className="av-kbd" style={{ marginLeft: 2 }}>Esc</span>
            </button>

            <nav aria-label="Path" style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, fontSize: 13.5, color: "var(--color-text-tertiary)" }}>
              {[...context, revision.title || "Untitled revision"].map((c, i, arr) => (
                <React.Fragment key={`${c}-${i}`}>
                  {i > 0 && <span aria-hidden>/</span>}
                  <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 220, color: i === arr.length - 1 ? "var(--color-text-primary)" : undefined, fontWeight: i === arr.length - 1 ? 600 : 400 }}>{c}</span>
                </React.Fragment>
              ))}
            </nav>

            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span className="av-badge av-badge-plain av-mono" style={{ color: "var(--color-accent-text)", borderColor: "var(--color-accent)" }}>
                {formatRevisionLabel(revision.versionNumber)}
              </span>
              <Badge status={reviewStatus} />
              <span className="av-mono" style={{ fontSize: 11.5, color: "var(--color-text-secondary)" }} aria-label="Task summary">
                {tasks.length === 0
                  ? "No tasks"
                  : `${tasks.length} task${tasks.length !== 1 ? "s" : ""} · ${taskCounts.in_progress} in progress · ${taskCounts.done} done`}
              </span>
            </div>

            <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
              <button onClick={handleShareClick} className="av-btn av-btn-secondary av-btn-sm">Share</button>
              {isVideo && <button onClick={toggleAnnotating} className={`av-btn av-btn-sm ${isAnnotating ? "av-btn-danger" : "av-btn-primary"}`} aria-pressed={isAnnotating}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                  {isAnnotating ? <path d="M6 18L18 6M6 6l12 12" /> : <path d="M4 20l4-1 10.5-10.5a2.1 2.1 0 00-3-3L5 16l-1 4z" />}
                </svg>
                {isAnnotating ? "Exit annotation" : "Annotate"}
              </button>}
            </div>
          </header>

          {isAudio ? <AudioReview key={revision.id} pb={pb} revision={revision} user={reviewer} assignments={assignments} />
            : isModel ? <ModelReview key={revision.id} pb={pb} revision={revision} user={reviewer} assignments={assignments} />
            : !isVideo ? <ImageReview key={revision.id} pb={pb} revision={revision} user={reviewer} assignments={assignments} /> : (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-visible">
            {/* ── Left: frame + docked timeline ── */}
            <div className="av-review-player relative flex min-w-0 flex-none flex-col md:flex-1">
              <div className="relative aspect-video min-h-0 flex-none overflow-hidden bg-black md:aspect-auto md:flex-1" ref={attachPlayer}>
                {videoUrl && (
                  <div className="absolute inset-0" style={transformStyle}>
                    <video
                      ref={videoRef}
                      src={videoUrl}
                      controls
                      autoPlay
                      className="w-full h-full object-contain"
                      style={{ position: 'relative', zIndex: 1 }}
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
                  </div>
                )}

                {/* Zoom Toolbar */}
                <div className="absolute bottom-14 left-4 z-20 flex items-center gap-1 backdrop-blur-sm px-1.5 py-1" style={{ background: "rgba(9,9,11,0.72)", border: "1px solid rgba(255,255,255,0.12)", borderRadius: "var(--av-radius-md)" }}>
                  <button onClick={zoomOut} className="text-white text-sm px-1.5 py-0.5 hover:bg-white/20 rounded" title="Zoom out" aria-label="Zoom out">−</button>
                  <span className="text-white text-xs font-mono min-w-[36px] text-center">{Math.round(zoomLevel * 100)}%</span>
                  <button onClick={zoomIn} className="text-white text-sm px-1.5 py-0.5 hover:bg-white/20 rounded" title="Zoom in" aria-label="Zoom in">+</button>
                  {isZoomed && (
                    <button onClick={resetZoom} className="text-white text-xs px-1.5 py-0.5 hover:bg-white/20 rounded ml-1" title="Reset zoom" aria-label="Reset zoom">Reset</button>
                  )}
                </div>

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
                  snapToGrid={snapToGrid}
                  onToggleSnap={() => setSnapToGrid((p) => !p)}
                  gridSize={gridSize}
                  onGridSizeChange={setGridSize}
                  cursorPosition={cursorPosition}
                  shapeSize={shapeSize}
                />
              )}
              {/* Docked timeline: playhead, comment + annotation markers */}
              <div style={{ borderTop: "1px solid var(--color-border)", background: "var(--color-bg-secondary)", padding: "10px 16px 12px" }}>
                {!isAnnotating && drawingError && <p className="m-0 text-xs text-(--danger)" role="status">{drawingError}</p>}
                <VideoTimeline
                  videoRef={videoRef}
                  comments={comments}
                  annotations={annotations}
                  activeCommentId={activeCommentId}
                  activeAnnotationId={activeAnnotationId}
                  onMarkerClick={comment => {
                    setDiscussionOpen(true);
                    selectComment(comment, annotations);
                  }}
                  onAnnotationClick={drawing => {
                    if (selectDrawing(drawing)) setDiscussionOpen(true);
                  }}
                  onScrub={clearSelection}
                />
              </div>
            </div>

            {/* ── Right: comments + AI review ── */}
            <button
              type="button"
              className="av-btn av-btn-secondary mx-4 my-2 shrink-0 self-start md:hidden!"
              aria-controls={discussionId}
              aria-expanded={discussionOpen}
              onClick={() => setDiscussionOpen(open => !open)}
            >
              {discussionOpen ? "Hide discussion" : "Show discussion"}
            </button>
            <div
              id={discussionId}
              className={`w-full flex-none flex-col md:flex md:w-(--discussion-width) ${discussionOpen ? "flex" : "hidden"}`}
              style={{
                "--discussion-width": `${sidebarWidth}px`,
                background: "var(--color-bg-secondary)",
                borderLeft: "1px solid var(--color-border)",
                minHeight: 0,
              } as React.CSSProperties}
            >
              <div style={{ flex: 1, overflowY: "auto" }}>
                <CommentsPanel
                  comments={comments}
                  isAnnotating={isAnnotating}
                  currentAnnotation={currentAnnotation}
                  showCommandPalette={showCommandPalette}
                  filteredCommands={filteredCommands}
                  selectedCommandIndex={selectedCommandIndex}
                  timestampPills={timestampPills}
                  commentText={commentText}
                  timeRangeDuration={timeRangeDuration}
                  onTimeRangeDurationChange={setTimeRangeDuration}
                  onResizeStart={handleResizeStart}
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
                  activeCommentId={activeCommentId}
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
                  onAssignTask={(comment: Comment, userId: string) => createTask(comment.id, userId, user?.name || user?.email || "Reviewer", comment.text)}
                />
                <div className="px-4 pb-4">
                  <AIReviewPanel videoRef={videoRef} revisionId={revision.id} />
                </div>
              </div>
            </div>
          </div>
          )}
        </div>
      )}

      {/* Keyboard Shortcuts Help Overlay */}
      <KeyboardShortcutsHelp
        isOpen={showHelpOverlay}
        onClose={() => setShowHelpOverlay(false)}
      />
    </>
  );
};

export default AssetCard;
