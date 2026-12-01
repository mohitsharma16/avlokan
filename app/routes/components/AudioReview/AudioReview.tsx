import { useEffect, useRef, useState } from "react";
import type PocketBase from "pocketbase";
import type { useTaskAssignments } from "../../hooks/useTaskAssignments";
import type { Comment, Revision } from "../../types";
import { feedbackInterval } from "../../utils/reviewFeedback";
import { revisionMedia } from "../../utils/revisionMedia";
import CommentsPanel from "../AssetCard/CommentsPanel";
import { useCommentEditor } from "../AssetCard/useCommentEditor";
import { AudioWaveform, type AudioRange } from "./AudioWaveform";

interface AudioReviewProps {
  pb: PocketBase;
  revision: Revision;
  user: { name?: string; email?: string } | null;
  assignments: ReturnType<typeof useTaskAssignments>;
  sharedReview?: boolean;
}

export function AudioReview({ pb, revision, user, assignments, sharedReview = false }: AudioReviewProps) {
  const audio = useRef<HTMLAudioElement>(null);
  const src = revisionMedia(pb, revision).url;
  const editor = useCommentEditor({ pb, revision, user, mediaRef: audio, showModal: true });
  const { fetchComments, attachMediaTime } = editor;
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [error, setError] = useState(false);
  const [startInput, setStartInput] = useState("");
  const [endInput, setEndInput] = useState("");
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const start = Number(startInput);
  const end = Number(endInput);
  const range = startInput !== "" && endInput !== "" &&
    Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end <= duration &&
    Math.round(end * 1000) > Math.round(start * 1000)
    ? { start, end }
    : null;
  const selectedComment = editor.comments.find(comment => comment.id === activeCommentId);
  const interval = selectedComment && feedbackInterval(selectedComment.timestamp);
  const savedRange = interval && interval.end !== null ? { start: interval.start, end: interval.end } : null;

  useEffect(() => { void fetchComments(); }, [fetchComments]);

  useEffect(() => {
    const player = audio.current;
    if (player && Number.isFinite(player.duration)) setDuration(player.duration);
  }, [src]);

  function clearRange() {
    setStartInput("");
    setEndInput("");
  }

  function seek(seconds: number) {
    if (!audio.current || duration <= 0) return;
    const next = Math.max(0, Math.min(duration, seconds));
    audio.current.pause();
    audio.current.currentTime = next;
    setTime(next);
  }

  function selectComment(comment: Comment) {
    const stored = feedbackInterval(comment.timestamp);
    if (!stored) return;
    clearRange();
    setActiveCommentId(comment.id);
    seek(stored.start);
  }

  function selectRange(points: AudioRange) {
    const first = Math.round(points.start * 1000) / 1000;
    const last = Math.min(duration, Math.round(points.end * 1000) / 1000);
    setActiveCommentId(null);
    setStartInput(String(first));
    setEndInput(String(last));
    seek(first);
  }

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col overflow-y-auto md:flex-row">
      <section aria-label="Audio review" className="min-w-0 flex-1 space-y-4 p-4 md:overflow-y-auto md:p-6">
        {src && (
          <audio ref={audio} src={src} controls controlsList="nodownload" preload="metadata" className="w-full"
            aria-label="Audio playback"
            onDurationChange={event => {
              const seconds = event.currentTarget.duration;
              setDuration(Number.isFinite(seconds) && seconds > 0 ? seconds : 0);
            }}
            onTimeUpdate={event => setTime(event.currentTarget.currentTime)}
            onSeeked={event => setTime(event.currentTarget.currentTime)}
            onError={() => setError(true)} />
        )}
        {(!src || error) && (
          <p role="alert">This audio couldn’t be opened. Reopen the review or upload a playable MP3 or WAV.</p>
        )}
        <AudioWaveform src={src} duration={duration} time={time} range={range ?? savedRange}
          comments={editor.comments} activeCommentId={activeCommentId} onSelectComment={selectComment}
          onSeek={seconds => { setActiveCommentId(null); clearRange(); seek(seconds); }}
          onRange={selectRange} />
        <div className="flex flex-wrap items-end gap-3" role="group" aria-label="Choose a comment range">
          <label className="av-label">
            Start (seconds)
            <input type="number" step="0.001" min={0} max={duration} value={startInput} disabled={duration <= 0}
              className="av-input mt-1 w-28" onChange={event => { setActiveCommentId(null); setStartInput(event.target.value); }} />
          </label>
          <label className="av-label">
            End (seconds)
            <input type="number" step="0.001" min={0} max={duration} value={endInput} disabled={duration <= 0}
              className="av-input mt-1 w-28" onChange={event => { setActiveCommentId(null); setEndInput(event.target.value); }} />
          </label>
          <button type="button" className="av-btn av-btn-secondary av-btn-sm" disabled={!range}
            onClick={() => { if (range) { seek(range.start); attachMediaTime(range.start, range.end); } }}>
            Add range to comment
          </button>
          <button type="button" className="av-btn av-btn-secondary av-btn-sm" disabled={duration <= 0}
            onClick={() => {
              if (!audio.current) return;
              audio.current.pause();
              clearRange();
              setActiveCommentId(null);
              attachMediaTime(audio.current.currentTime);
            }}>
            Comment at this time
          </button>
        </div>
        {startInput !== "" && endInput !== "" && !range && (
          <p role="status" className="m-0 text-xs">Enter a start before the end, with both times inside the clip.</p>
        )}
      </section>
      <aside aria-label="Audio discussion" className={`w-full shrink-0 border-(--color-border) md:min-h-0 md:w-88 md:border-l ${sharedReview
        ? "flex h-[min(38rem,100%)] min-h-[18rem] flex-col overflow-hidden md:h-auto"
        : "min-h-80 overflow-y-auto"}`}>
        <CommentsPanel {...editor} keepComposerVisible={sharedReview} annotations={[]} activeCommentId={activeCommentId} showRangePresets={false}
          onAttachDrawing={editor.attachDrawing} onRemoveDrawing={editor.removeDrawingAttachment} onSelectComment={selectComment}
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
