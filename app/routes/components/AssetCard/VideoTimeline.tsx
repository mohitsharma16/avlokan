import React, { useState, useEffect, useRef, useCallback } from "react";
import type { Comment, Annotation } from "../../types";

import { ReviewMarker } from "../ReviewMarker";
import { formatTime } from "./utils";
import { feedbackTime, linkedDrawing } from "../../utils/reviewFeedback";

interface VideoTimelineProps {
    videoRef: React.RefObject<HTMLVideoElement | null>;
    comments: Comment[];
    annotations: Annotation[];
    activeCommentId: string | null;
    activeAnnotationId?: string;
    onMarkerClick: (comment: Comment) => void;
    onAnnotationClick: (drawing: Annotation) => void;
    onScrub: () => void;
}

const VideoTimeline: React.FC<VideoTimelineProps> = ({
    videoRef,
    comments,
    annotations,
    activeCommentId,
    activeAnnotationId,
    onMarkerClick,
    onAnnotationClick,
    onScrub,
}) => {
    const trackRef = useRef<HTMLDivElement>(null);
    const [duration, setDuration] = useState(0);
    const [currentTime, setCurrentTime] = useState(0);
    const [trackWidth, setTrackWidth] = useState(0);
    const [openDrawings, setOpenDrawings] = useState<string>();
    useEffect(() => {
        const track = trackRef.current;
        if (!track) return;
        const observer = new ResizeObserver(() => setTrackWidth(track.clientWidth));
        observer.observe(track);
        return () => observer.disconnect();
    }, [duration]);
    // Update duration once video metadata loads
    useEffect(() => {
        const video = videoRef.current;
        if (!video) return;

        const onMeta = () => setDuration(video.duration || 0);
        const onTime = () => setCurrentTime(video.currentTime);

        video.addEventListener("loadedmetadata", onMeta);
        video.addEventListener("timeupdate", onTime);
        video.addEventListener("seeked", onTime);
        onMeta();
        onTime();

        return () => {
            video.removeEventListener("loadedmetadata", onMeta);
            video.removeEventListener("timeupdate", onTime);
            video.removeEventListener("seeked", onTime);
        };
    }, [videoRef]);

    // Drag-to-scrub: pointer capture keeps the drag going even when the cursor leaves the track.
    const [scrubbing, setScrubbing] = useState(false);
    const [scrubTime, setScrubTime] = useState(0);
    const wasPlaying = useRef(false);

    const timeFromX = useCallback(
        (clientX: number) => {
            if (!trackRef.current) return 0;
            const rect = trackRef.current.getBoundingClientRect();
            return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) * duration;
        },
        [duration]
    );

    const seek = useCallback(
        (t: number) => {
            setScrubTime(t);
            if (videoRef.current) videoRef.current.currentTime = t;
        },
        [videoRef]
    );

    const onPointerDown = (e: React.PointerEvent) => {
        if (e.button !== 0 || !videoRef.current || duration === 0) return;
        setOpenDrawings(undefined);
        onScrub();
        e.currentTarget.setPointerCapture(e.pointerId);
        wasPlaying.current = !videoRef.current.paused;
        videoRef.current.pause();
        setScrubbing(true);
        seek(timeFromX(e.clientX));
    };
    const onPointerMove = (e: React.PointerEvent) => {
        if (scrubbing) seek(timeFromX(e.clientX));
    };
    const endScrub = () => {
        if (!scrubbing) return;
        setScrubbing(false);
        if (wasPlaying.current) videoRef.current?.play().catch(() => {});
    };
    const onKeyDown = (e: React.KeyboardEvent) => {
        const step = e.shiftKey ? 5 : 1;
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            e.stopPropagation();
            onScrub();
            setOpenDrawings(undefined);
            const t = Math.max(0, Math.min(duration, (videoRef.current?.currentTime ?? 0) + (e.key === "ArrowRight" ? step : -step)));
            seek(t);
        }
    };

    if (!Number.isFinite(duration) || duration <= 0) return null;

    const commentMarkers = comments.flatMap(comment => {
        const drawing = linkedDrawing(comment, annotations);
        const time = drawing?.timestamp ?? feedbackTime(comment.timestamp);
        const text = comment.text || "";
        return time === null ? [] : [{
            type: "comment" as const,
            id: comment.id,
            time,
            label: `${drawing ? "Linked drawing · " : ""}${comment.name}: ${text.slice(0, 40)}${text.length > 40 ? "…" : ""}`,
            select: () => onMarkerClick(comment),
        }];
    });

    const groups: Annotation[][] = [];
    const markerPosition = (time: number) => Math.max(12, Math.min(trackWidth - 12, time / duration * trackWidth));
    for (const drawing of [...annotations].sort((a, b) => a.timestamp - b.timestamp || a.id.localeCompare(b.id))) {
        const group = groups.at(-1);
        if (group && markerPosition(drawing.timestamp) - markerPosition(group[0].timestamp) < 24) {
            group.push(drawing);
        } else {
            groups.push([drawing]);
        }
    }
    const drawingsToChoose = groups.find(group => group[0].id === openDrawings);

    const shown = scrubbing ? scrubTime : currentTime;
    const shownPct = `${(shown / duration) * 100}%`;

    return (
        <div>
            <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 4 }}>
                <span className="av-eyebrow" style={{ fontSize: 10 }}>Timeline</span>
                <span className="av-mono" style={{ fontSize: 12, color: "var(--color-text-primary)" }}>
                    {formatTime(shown)} <span style={{ color: "var(--color-text-tertiary)" }}>/ {formatTime(duration)}</span>
                </span>
                <span style={{ marginLeft: "auto", display: "inline-flex", gap: 14, fontSize: 11, color: "var(--color-text-tertiary)" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><ReviewMarker kind="comment" />{commentMarkers.length} comment{commentMarkers.length !== 1 ? "s" : ""}</span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><ReviewMarker kind="annotation" />{annotations.length} annotation{annotations.length !== 1 ? "s" : ""}</span>
                </span>
            </div>
        <div className="relative h-12 w-full select-none">
        <div
            className="absolute inset-0"
            style={{ cursor: scrubbing ? "grabbing" : "pointer", touchAction: "none" }}
            role="slider" tabIndex={0} aria-label="Video timeline" aria-valuemin={0} aria-valuemax={Math.round(duration)} aria-valuenow={Math.round(shown)} aria-valuetext={`${formatTime(shown)} of ${formatTime(duration)}`}
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endScrub} onPointerCancel={endScrub} onKeyDown={onKeyDown}
        >
            {/* Track background — grows while scrubbing */}
            <div
                ref={trackRef}
                className="absolute inset-x-0 top-1/2 rounded-full overflow-visible"
                style={{
                    height: scrubbing ? 16 : 10,
                    transform: "translateY(-50%)",
                    background: "var(--color-bg-tertiary)",
                    border: `1px solid ${scrubbing ? "var(--color-accent)" : "var(--color-border)"}`,
                    backgroundImage: "repeating-linear-gradient(90deg, var(--color-border-strong) 0 1px, transparent 1px 24px)",
                    transition: "height 180ms var(--av-ease), border-color 180ms ease",
                }}
            >
                {/* Progress fill */}
                <div
                    className="absolute left-0 top-0 h-full rounded-full pointer-events-none"
                    style={{ width: shownPct, background: "var(--accent)", transition: scrubbing ? "none" : "width 250ms linear" }}
                />
            </div>

            {/* Playhead: grows a handle and time bubble while scrubbing */}
            <div aria-hidden className="absolute pointer-events-none" style={{ left: shownPct, top: scrubbing ? 0 : 6, bottom: scrubbing ? 0 : 6, width: 2, marginLeft: -1, background: "var(--color-accent)", borderRadius: 2, zIndex: 5, transition: scrubbing ? "top 180ms var(--av-ease), bottom 180ms var(--av-ease)" : "left 250ms linear, top 180ms var(--av-ease), bottom 180ms var(--av-ease)" }}>
                <span style={{ position: "absolute", top: -4, left: "50%", width: scrubbing ? 14 : 9, height: scrubbing ? 14 : 9, transform: "translateX(-50%) rotate(45deg)", background: "var(--color-accent)", borderRadius: 3, boxShadow: scrubbing ? "0 0 0 4px color-mix(in srgb, var(--color-accent) 25%, transparent)" : "none", transition: "all 180ms var(--av-ease)" }} />
                {scrubbing && (
                    <span className="av-mono" style={{ position: "absolute", bottom: "calc(100% + 8px)", left: "50%", transform: "translateX(-50%)", padding: "3px 8px", borderRadius: 6, background: "var(--color-accent)", color: "var(--color-accent-ink)", fontSize: 11, fontWeight: 600, whiteSpace: "nowrap" }}>
                        {formatTime(shown)}
                    </span>
                )}
            </div>

        </div>
            {commentMarkers.map(marker => {
                const active = marker.id === activeCommentId;
                const label = `Comment at ${formatTime(marker.time)} · ${marker.label}`;
                return (
                    <button key={`${marker.type}-${marker.id}`} type="button"
                        className={`absolute grid h-6 w-6 -translate-x-1/2 place-items-center rounded focus-visible:z-30 focus-visible:outline-2 ${active ? "z-20" : "z-10"}`}
                        style={{ left: `clamp(12px, ${marker.time / duration * 100}%, calc(100% - 12px))`, top: 0 }}
                        title={label} aria-label={label} aria-current={active || undefined}
                        onClick={marker.select}>
                        <ReviewMarker kind={marker.type} active={active} />
                    </button>
                );
            })}
            {groups.map(group => {
                const first = group[0];
                const active = group.some(drawing => drawing.id === activeAnnotationId);
                const multiple = group.length > 1;
                const label = multiple
                    ? `${group.length} drawings near ${formatTime(first.timestamp)}`
                    : `Drawing at ${formatTime(first.timestamp)} by ${first.createdBy || "Reviewer"}`;
                return (
                    <button key={first.id} type="button"
                        className={`absolute top-1/2 grid h-6 w-6 -translate-x-1/2 place-items-center rounded focus-visible:z-30 focus-visible:outline-2 ${active ? "z-20" : "z-10"}`}
                        style={{ left: `clamp(12px, ${first.timestamp / duration * 100}%, calc(100% - 12px))` }}
                        title={label} aria-label={label} aria-current={active || undefined}
                        aria-expanded={multiple ? openDrawings === first.id : undefined}
                        onClick={() => {
                            if (multiple) setOpenDrawings(openDrawings === first.id ? undefined : first.id);
                            else {
                                setOpenDrawings(undefined);
                                onAnnotationClick(first);
                            }
                        }}>
                        <ReviewMarker kind="annotation" active={active} />
                    </button>
                );
            })}
        </div>
        {drawingsToChoose && drawingsToChoose.length > 1 && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Drawings near this time">
                {drawingsToChoose.map((drawing, index) => (
                    <button key={drawing.id} type="button" className="av-btn av-btn-secondary av-btn-sm"
                        aria-pressed={activeAnnotationId === drawing.id} onClick={() => onAnnotationClick(drawing)}>
                        {index + 1}. {drawing.createdBy || "Reviewer"} · {formatTime(drawing.timestamp)}
                    </button>
                ))}
            </div>
        )}
        </div>
    );
};

export default VideoTimeline;
