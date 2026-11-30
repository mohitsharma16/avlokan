import { useEffect, useState } from "react";
import type PocketBase from "pocketbase";
import type { useTaskAssignments } from "../../hooks/useTaskAssignments";
import type { ModelViewpoint, Revision } from "../../types";
import { isModelViewpoint } from "../../utils/modelViewpoint";
import { revisionMedia } from "../../utils/revisionMedia";
import CommentsPanel from "../AssetCard/CommentsPanel";
import { useCommentEditor } from "../AssetCard/useCommentEditor";
import { ModelPreview, type ViewpointControls } from "./ModelPreview";

interface ModelReviewProps {
  pb: PocketBase;
  revision: Revision;
  user: { name?: string; email?: string } | null;
  assignments: ReturnType<typeof useTaskAssignments>;
}

export function ModelReview({ pb, revision, user, assignments }: ModelReviewProps) {
  const editor = useCommentEditor({ pb, revision, user, showModal: true, timed: false });
  const { fetchComments } = editor;
  const [controls, setControls] = useState<ViewpointControls | null>(null);
  const [selection, setSelection] = useState<{ id: string; viewpoint: ModelViewpoint } | null>(null);

  useEffect(() => { void fetchComments(); }, [fetchComments]);

  useEffect(() => {
    if (selection && controls) controls.restore(selection.viewpoint);
  }, [controls, selection]);

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col overflow-y-auto md:flex-row">
      <section aria-label="3D model review" className="flex min-h-[26rem] min-w-0 flex-1 flex-col gap-3 p-4 md:min-h-0 md:overflow-y-auto md:p-6">
        <ModelPreview src={revisionMedia(pb, revision).url} title={revision.title || "Revision"} onReady={setControls} />
        <button type="button" className="av-btn av-btn-secondary av-btn-sm self-start" disabled={!controls}
          onClick={() => { if (controls) editor.attachViewpoint(controls.capture()); }}>
          Attach current viewpoint
        </button>
      </section>
      <aside aria-label="Model discussion" className="min-h-80 w-full shrink-0 overflow-y-auto border-(--color-border) md:min-h-0 md:w-88 md:border-l">
        <CommentsPanel {...editor} timed={false} annotations={[]} activeCommentId={selection?.id}
          composerPlaceholder="Leave feedback on this view…"
          onAttachDrawing={editor.attachDrawing} onRemoveDrawing={editor.removeDrawingAttachment}
          onRemoveViewpoint={editor.removeViewpoint}
          onSelectComment={comment => {
            if (isModelViewpoint(comment.modelViewpoint)) setSelection({ id: comment.id, viewpoint: comment.modelViewpoint });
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
