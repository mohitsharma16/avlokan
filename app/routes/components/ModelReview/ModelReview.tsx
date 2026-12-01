import { useEffect, useMemo, useState } from "react";
import type PocketBase from "pocketbase";
import type { useTaskAssignments } from "../../hooks/useTaskAssignments";
import type { ModelViewpoint, Revision } from "../../types";
import { isModelSurfacePoint, isModelViewpoint } from "../../utils/modelViewpoint";
import { revisionMedia } from "../../utils/revisionMedia";
import CommentsPanel from "../AssetCard/CommentsPanel";
import { useCommentEditor } from "../AssetCard/useCommentEditor";
import { ModelPreview, type ModelSurfacePin, type ViewpointControls } from "./ModelPreview";

interface ModelReviewProps {
  pb: PocketBase;
  revision: Revision;
  user: { name?: string; email?: string } | null;
  assignments: ReturnType<typeof useTaskAssignments>;
  sharedReview?: boolean;
}

export function ModelReview({ pb, revision, user, assignments, sharedReview = false }: ModelReviewProps) {
  const editor = useCommentEditor({ pb, revision, user, showModal: true, timed: false });
  const { fetchComments } = editor;
  const [controls, setControls] = useState<ViewpointControls | null>(null);
  const [placingPin, setPlacingPin] = useState(false);
  const [selection, setSelection] = useState<{ id: string; viewpoint?: ModelViewpoint } | null>(null);
  const activeCommentId = selection?.id;
  const draftPoint = editor.modelViewpoint?.surfacePoint;
  const pins = useMemo(() => {
    const result: ModelSurfacePin[] = [];
    for (const comment of editor.comments) {
      const point = comment.modelViewpoint?.surfacePoint;
      if (!isModelSurfacePoint(point)) continue;
      const number = result.length + 1;
      result.push({
        id: comment.id,
        point,
        number,
        label: `Surface pin ${number}: ${comment.name} · ${comment.text.slice(0, 45)}`,
        selected: activeCommentId === comment.id,
      });
    }
    if (draftPoint) result.push({ id: "draft", point: draftPoint, label: "Draft surface pin" });
    return result;
  }, [activeCommentId, draftPoint, editor.comments]);

  useEffect(() => { void fetchComments(); }, [fetchComments]);

  useEffect(() => {
    if (selection?.viewpoint && controls) controls.restore(selection.viewpoint);
  }, [controls, selection]);

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col overflow-y-auto md:flex-row">
      <section aria-label="3D model review" className="flex min-h-[26rem] min-w-0 flex-1 flex-col gap-3 p-4 md:min-h-0 md:overflow-y-auto md:p-6">
        <ModelPreview src={revisionMedia(pb, revision).url} title={revision.title || "Revision"} onReady={setControls}
          pins={pins} placingPin={placingPin} onCancelPin={() => setPlacingPin(false)}
          onPlacePin={(surfacePoint, viewpoint) => {
            setPlacingPin(false);
            editor.attachViewpoint({ ...viewpoint, surfacePoint });
          }}
          onSelectPin={id => setSelection({ id })} />
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Model feedback tools">
          <button type="button" className="av-btn av-btn-primary av-btn-sm" disabled={!controls}
            aria-pressed={placingPin} onClick={() => setPlacingPin(active => !active)}>
            {placingPin ? "Cancel pin" : draftPoint ? "Move draft pin" : "Place surface pin"}
          </button>
          <button type="button" className="av-btn av-btn-secondary av-btn-sm" disabled={!controls}
            onClick={() => {
              if (!controls) return;
              setPlacingPin(false);
              const view = controls.capture();
              editor.attachViewpoint(draftPoint ? { ...view, surfacePoint: draftPoint } : view);
            }}>
            {draftPoint ? "Update pin viewpoint" : "Attach current viewpoint"}
          </button>
        </div>
      </section>
      <aside aria-label="Model discussion" className={`w-full shrink-0 border-(--color-border) md:min-h-0 md:w-88 md:border-l ${sharedReview
        ? "flex h-[min(38rem,100%)] min-h-[18rem] flex-col overflow-hidden md:h-auto"
        : "min-h-80 overflow-y-auto"}`}>
        <CommentsPanel {...editor} keepComposerVisible={sharedReview} timed={false} annotations={[]} activeCommentId={activeCommentId}
          composerPlaceholder="Leave feedback on this view…"
          onAttachDrawing={editor.attachDrawing} onRemoveDrawing={editor.removeDrawingAttachment}
          onRemoveViewpoint={editor.removeViewpoint}
          onRemoveSurfacePin={editor.removeSurfacePin}
          onSelectComment={comment => {
            if (!isModelViewpoint(comment.modelViewpoint)) return;
            setPlacingPin(false);
            setSelection({ id: comment.id, viewpoint: comment.modelViewpoint });
          }}
          onTimeRangeDurationChange={editor.setTimeRangeDuration}
          onExecuteCommand={editor.executeCommand} onRemovePill={editor.removePill}
          onEditorChange={editor.handleEditorChange} onEditorMount={editor.handleEditorMount} onSubmit={editor.handleSubmit}
          onSelectMention={editor.selectMention} onReply={editor.setReplyingTo} onCancelReply={editor.cancelReply}
          users={editor.allUsers} tasks={assignments.tasks} onUpdateTaskStatus={assignments.updateTaskStatus}
          onAssignTask={(comment, userId) =>
            assignments.createTask(comment.id, userId, user?.name || user?.email || "Reviewer", comment.text)}
        />
      </aside>
    </div>
  );
}
