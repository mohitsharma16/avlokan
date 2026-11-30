import { useRef, useState } from "react";
import type { PointerEvent } from "react";
import type { Comment } from "../../types";
import { feedbackInterval, formatFeedbackTime } from "../../utils/reviewFeedback";
import { ReviewMarker } from "../ReviewMarker";
import { useWaveform } from "./useWaveform";

export interface AudioRange {
  start: number;
  end: number;
}

interface AudioWaveformProps {
  src: string;
  duration: number;
  time: number;
  range: AudioRange | null;
  comments: Comment[];
  activeCommentId: string | null;
  onSeek: (time: number) => void;
  onRange: (range: AudioRange) => void;
  onSelectComment: (comment: Comment) => void;
}

export function AudioWaveform({
  src, duration, time, range, comments, activeCommentId, onSeek, onRange, onSelectComment,
}: AudioWaveformProps) {
  const { peaks, failed } = useWaveform(src, duration > 0);
  const gesture = useRef<{ id: number; x: number; start: number } | null>(null);
  const [dragRange, setDragRange] = useState<AudioRange | null>(null);
  const shownRange = dragRange ?? range;
  const clampTime = (value: number) => Math.min(duration, Math.max(0, value));
  const percent = (value: number) => duration > 0 ? clampTime(value) / duration * 100 : 0;
  const getTime = (event: PointerEvent<HTMLDivElement>) => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    return width ? clampTime((event.clientX - left) / width * duration) : 0;
  };

  function drag(event: PointerEvent<HTMLDivElement>) {
    const from = gesture.current;
    if (!from || from.id !== event.pointerId || Math.abs(from.x - event.clientX) < 4) return;
    const to = getTime(event);
    setDragRange({ start: Math.min(from.start, to), end: Math.max(from.start, to) });
  }

  function finish(event: PointerEvent<HTMLDivElement>, canceled = false) {
    const from = gesture.current;
    if (!from || from.id !== event.pointerId) return;
    gesture.current = null;
    setDragRange(null);
    if (canceled) return;
    const to = getTime(event);
    const start = Math.min(from.start, to);
    const end = Math.max(from.start, to);
    if (Math.abs(from.x - event.clientX) >= 4 && end - start >= 0.001) onRange({ start, end });
    else onSeek(to);
  }

  const markers = comments.flatMap(comment => {
    const interval = feedbackInterval(comment.timestamp);
    if (!interval) return [];
    return [{ comment, interval }];
  });

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="av-eyebrow">Waveform</span>
        <span className="av-mono text-xs">{formatFeedbackTime(time)} / {formatFeedbackTime(duration)}</span>
      </div>
      {shownRange && (
        <p className="av-mono m-0 text-xs" role="status">
          Selected range {formatFeedbackTime(shownRange.start)}–{formatFeedbackTime(shownRange.end)}
        </p>
      )}
      <div className="relative rounded-md border border-(--color-border-strong) bg-(--color-bg-tertiary)">
        <div role="slider" tabIndex={duration > 0 ? 0 : -1} aria-label="Audio waveform"
          aria-disabled={duration <= 0 || undefined} aria-valuemin={0} aria-valuemax={duration} aria-valuenow={clampTime(time)}
          aria-valuetext={`${formatFeedbackTime(time)} of ${formatFeedbackTime(duration)}`}
          className="relative h-36 cursor-crosshair select-none overflow-hidden outline-offset-2"
          style={{ touchAction: "pan-y" }}
          onPointerDown={event => {
            if (event.button !== 0 || duration <= 0) return;
            gesture.current = { id: event.pointerId, x: event.clientX, start: getTime(event) };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={drag} onPointerUp={event => finish(event)}
          onPointerCancel={event => finish(event, true)}
          onLostPointerCapture={event => finish(event, true)}
          onKeyDown={event => {
            const step = event.shiftKey ? 5 : 1;
            const shortcuts: Record<string, number | undefined> = {
              ArrowLeft: time - step, ArrowDown: time - step, ArrowRight: time + step,
              ArrowUp: time + step, Home: 0, End: duration,
            };
            const next = shortcuts[event.key];
            if (next === undefined || duration <= 0) return;
            event.preventDefault();
            onSeek(clampTime(next));
          }}>
          {shownRange && (
            <div aria-hidden="true" data-audio-range className="pointer-events-none absolute inset-y-0 border-x-2 border-(--color-accent) bg-(--color-accent)/15"
              style={{ left: `${percent(shownRange.start)}%`, width: `${percent(shownRange.end) - percent(shownRange.start)}%` }} />
          )}
          <svg aria-hidden="true" viewBox="0 0 240 100" preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full text-(--color-text-secondary)">
            {peaks.length > 0 ? (
              <path fill="none" stroke="currentColor" strokeWidth=".65"
                d={peaks.map((peak, index) => {
                  const amplitude = Math.max(1, peak * 46);
                  return `M${index + 0.5} ${50 - amplitude}v${amplitude * 2}`;
                }).join("")} />
            ) : <path stroke="currentColor" strokeWidth=".5" d="M0 50h240" />}
          </svg>
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-0.5 bg-(--color-accent)"
            style={{ left: `clamp(0px, ${percent(time)}%, calc(100% - 2px))` }} />
        </div>
        {markers.map(({ comment, interval }) => {
          const selected = activeCommentId === comment.id;
          const label = `Comment at ${comment.timestamp}: ${comment.text.slice(0, 45)}`;
          return (
            <button key={comment.id} type="button" aria-current={selected || undefined} title={label} aria-label={label}
              className={`absolute top-1 grid size-6 -translate-x-1/2 place-items-center rounded focus-visible:z-30 ${selected ? "z-20" : "z-10"}`}
              style={{ left: `clamp(12px, ${percent(interval.start)}%, calc(100% - 12px))` }}
              onClick={() => onSelectComment(comment)}>
              <ReviewMarker kind="comment" active={selected} />
            </button>
          );
        })}
      </div>
      {failed && <p className="m-0 text-xs" role="status">Couldn’t draw the waveform. You can still play the audio and attach time feedback.</p>}
      {!failed && peaks.length === 0 && duration > 0 && <p className="m-0 text-xs" role="status">Loading waveform…</p>}
      <p className="m-0 text-xs text-(--color-text-secondary)">Click the waveform to seek or drag across it to select a range.</p>
    </div>
  );
}
