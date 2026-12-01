import { useEffect, useState } from "react";
import type PocketBase from "pocketbase";
import type { Annotation, Comment, ImagePoint, Revision, Task } from "../../types";
import type { useTaskAssignments } from "../../hooks/useTaskAssignments";
import { imageDrawingPaths, isImagePoint } from "../../utils/imageFeedback";
import { linkedDrawing } from "../../utils/reviewFeedback";
import { revisionMedia } from "../../utils/revisionMedia";
import { subscribeToRecords } from "../../utils/subscribeToRecords";
import CommentsPanel from "../AssetCard/CommentsPanel";
import { useCommentEditor } from "../AssetCard/useCommentEditor";
import { ImagePaths, ImageSurface } from "./ImageSurface";

interface ImageReviewProps {
  pb: PocketBase;
  revision: Revision;
  user: { name?: string; email?: string } | null;
  assignments: ReturnType<typeof useTaskAssignments>;
  sharedReview?: boolean;
}

export function ImageReview({ pb, revision, user, assignments, sharedReview = false }: ImageReviewProps) {
  const editor = useCommentEditor({ pb, revision, user, showModal: true, timed: false });
  const { fetchComments, attachDrawing, setImagePosition } = editor;
  const media = revisionMedia(pb, revision);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [mode, setMode] = useState<"pan" | "pin" | "draw">("pan");
  const [drawing, setDrawing] = useState<ImagePoint[][]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [selection, setSelection] = useState<{ commentId: string; point: ImagePoint } | null>(null);
  const [drawingSelection, setDrawingSelection] = useState<string | null>(null);

  useEffect(() => { void fetchComments(); }, [fetchComments]);
  const annotationsCollection = pb.collection("annotations");
  useEffect(() => {
    let active = true;
    const refresh = () => annotationsCollection.getFullList<Annotation>({
      filter: pb.filter("revisionId = {:revision}", { revision: revision.id }), requestKey: null,
    }).then(records => {
      if (active) setAnnotations(records);
    }).catch(() => {
      if (active) setError("Could not load drawings. Reopen this review to try again.");
    });
    const unsubscribe = subscribeToRecords(pb, "annotations", ({ action, record }) => {
      if (record.revisionId !== revision.id) return;
      setAnnotations(previous => {
        const others = previous.filter(item => item.id !== record.id);
        return action === "delete" ? others : [...others, record as unknown as Annotation];
      });
    }, undefined, refresh);
    void refresh();
    return () => {
      active = false;
      unsubscribe();
    };
  }, [annotationsCollection, pb, revision.id]);

  const selectedComment = editor.comments.find(comment => comment.id === selection?.commentId);
  const selectedDrawing = (selectedComment && linkedDrawing(selectedComment, annotations))?.id ?? drawingSelection;
  const pins = editor.comments.filter(comment => isImagePoint(comment.imagePosition));

  function selectComment(comment: Comment) {
    const annotation = linkedDrawing(comment, annotations);
    const anchor = isImagePoint(comment.imagePosition)
      ? comment.imagePosition
      : annotation && imageDrawingPaths(annotation)[0]?.[0];
    if (anchor) setSelection({ commentId: comment.id, point: anchor });
    setDrawingSelection(null);
  }

  function placePin(point: ImagePoint) {
    setImagePosition(point);
    setMode("pan");
    setSelection(null);
  }

  async function saveDrawing() {
    if (!drawing.length || saving) return;
    setError("");
    setSaving(true);
    try {
      const annotation = await annotationsCollection.create<Annotation>({
        revisionId: revision.id,
        createdBy: user?.email || user?.name || "Reviewer",
        canvasData: { kind: "image", paths: drawing },
      });
      setAnnotations(previous => [...previous.filter(item => item.id !== annotation.id), annotation]);
      if (!editor.imagePosition) setImagePosition(drawing[0][0]);
      attachDrawing(annotation);
      setMode("pan");
      setDrawing([]);
      setSelection(null);
      setDrawingSelection(annotation.id);
    } catch {
      setError("Could not save drawing. Your sketch is still here. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col overflow-y-auto md:flex-row">
      <section aria-label="Image review" className="flex min-h-[23rem] min-w-0 flex-1 flex-col gap-2 p-3 md:min-h-0">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Image feedback tools">
          <button type="button" className="av-btn av-btn-secondary av-btn-sm" aria-pressed={mode === "pan"}
            onClick={() => setMode("pan")}>Pan</button>
          <button type="button" className="av-btn av-btn-secondary av-btn-sm" aria-pressed={mode === "pin"} disabled={saving}
            onClick={() => setMode("pin")}>Place pin</button>
          <button type="button" className="av-btn av-btn-secondary av-btn-sm" aria-pressed={mode === "draw"} disabled={saving}
            onClick={() => setMode("draw")}>Draw</button>
          {drawing.length > 0 && (
            <>
              <button type="button" className="av-btn av-btn-secondary av-btn-sm" disabled={saving}
                onClick={() => setDrawing(paths => paths.slice(0, -1))}>Undo stroke</button>
              <button type="button" className="av-btn av-btn-primary av-btn-sm" disabled={saving} onClick={saveDrawing}>
                {saving ? "Saving…" : "Save drawing"}
              </button>
            </>
          )}
        </div>
        {mode === "pin" && <p role="status" className="m-0 text-xs">Choose a spot on the image. Press Enter in the preview to pin its center.</p>}
        {error && <p role="alert" className="m-0 text-sm text-(--color-danger)">{error}</p>}
        <ImageSurface key={media.url} src={media.url} svg={media.type === "svg"} title={revision.title || "Revision"}
          mode={mode} focus={selection} onPin={placePin}
          onStroke={path => { if (!saving) setDrawing(paths => paths.length < 50 ? [...paths, path] : paths); }}>
          {zoom => (
            <>
              {annotations.filter(item => item.id !== selectedDrawing).map(item => (
                <ImagePaths key={item.id} paths={imageDrawingPaths(item)} />
              ))}
              {annotations.filter(item => item.id === selectedDrawing).map(item => (
                <ImagePaths key={item.id} paths={imageDrawingPaths(item)} selected />
              ))}
              {drawing.length > 0 && <ImagePaths paths={drawing} />}
              {pins.map((comment, index) => {
                const position = comment.imagePosition;
                if (!position) return null;
                const active = selection?.commentId === comment.id;
                return (
                  <button key={comment.id} type="button" className={`absolute grid size-7 place-items-center rounded-full border-2 border-white bg-black text-xs font-bold text-white shadow-md focus-visible:outline-2 ${active ? "z-10 outline-2 outline-offset-2 outline-white" : ""}`}
                    aria-label={`Pin ${index + 1}: ${comment.name} · ${comment.text.slice(0, 45)}`} aria-current={active || undefined}
                    onClick={() => selectComment(comment)}
                    style={{ left: `${position.x * 100}%`, top: `${position.y * 100}%`, transform: `translate(-50%, -50%) scale(${1 / zoom})` }}>
                    {index + 1}
                  </button>
                );
              })}
              {editor.imagePosition && (
                <span aria-hidden="true" className="pointer-events-none absolute grid size-7 place-items-center rounded-full border-2 border-dashed border-white bg-black text-white"
                  style={{ left: `${editor.imagePosition.x * 100}%`, top: `${editor.imagePosition.y * 100}%`, transform: `translate(-50%, -50%) scale(${1 / zoom})` }}>+</span>
              )}
            </>
          )}
        </ImageSurface>
      </section>
      <aside aria-label="Image discussion" className={`w-full shrink-0 border-(--color-border) md:min-h-0 md:w-88 md:border-l ${sharedReview
        ? "flex h-[min(38rem,100%)] min-h-[18rem] flex-col overflow-hidden md:h-auto"
        : "min-h-80 overflow-y-auto"}`}>
        <CommentsPanel
          {...editor}
          keepComposerVisible={sharedReview}
          timed={false}
          activeCommentId={selection?.commentId}
          annotations={annotations}
          onAttachDrawing={attachDrawing}
          onRemoveDrawing={() => { editor.removeDrawingAttachment(); setDrawingSelection(null); }}
          onRemovePin={() => setImagePosition(null)}
          onSelectComment={selectComment}
          onTimeRangeDurationChange={editor.setTimeRangeDuration}
          onExecuteCommand={editor.executeCommand}
          onRemovePill={editor.removePill}
          onEditorChange={editor.handleEditorChange}
          onEditorMount={editor.handleEditorMount}
          onSubmit={() => { void editor.handleSubmit(); setDrawingSelection(null); }}
          onSelectMention={editor.selectMention}
          onReply={editor.setReplyingTo}
          onCancelReply={editor.cancelReply}
          users={editor.allUsers}
          tasks={assignments.tasks}
          onAssignTask={(comment: Comment, userId: string) => assignments.createTask(comment.id, userId, user?.name || user?.email || "Reviewer", comment.text)}
          onUpdateTaskStatus={(taskId: string, status: Task["status"]) => assignments.updateTaskStatus(taskId, status)}
        />
      </aside>
    </div>
  );
}
