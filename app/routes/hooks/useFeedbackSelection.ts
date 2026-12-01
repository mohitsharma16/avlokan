import { useEffect, useState } from "react";
import type { RefObject } from "react";
import type { Annotation, Comment } from "../types";
import { feedbackTime, linkedDrawing } from "../utils/reviewFeedback";

type Selection = { kind: "comment" | "drawing"; id: string };

export function useFeedbackSelection(
    videoRef: RefObject<HTMLVideoElement | null>,
    comments: Comment[],
    revisionId: string,
    enabled: boolean,
    followPlayback = false,
) {
    const [selection, setSelection] = useState<Selection | null>(null);
    const [selectionVersion, setSelectionVersion] = useState(0);
    const [playbackCommentId, setPlaybackCommentId] = useState<string | null>(null);
    const selectedComment = selection?.kind === "comment"
        ? comments.find(comment => comment.id === selection.id && comment.revisionId === revisionId)
        : undefined;

    useEffect(() => {
        setSelection(null);
        setPlaybackCommentId(null);
    }, [enabled, revisionId]);

    useEffect(() => {
        const video = videoRef.current;
        if (!enabled || !video) return;

        const onPlay = () => {
            setSelection(null);
            setPlaybackCommentId(null);
        };
        const onTimeUpdate = () => {
            if (!followPlayback || video.paused) return;
            let closest: string | null = null;
            let distance = 2;
            for (const comment of comments) {
                if (comment.revisionId !== revisionId) continue;
                const time = feedbackTime(comment.timestamp);
                if (time === null) continue;
                const gap = Math.abs(video.currentTime - time);
                if (gap < distance) {
                    distance = gap;
                    closest = comment.id;
                }
            }
            setPlaybackCommentId(closest);
        };
        video.addEventListener("play", onPlay);
        video.addEventListener("timeupdate", onTimeUpdate);
        return () => {
            video.removeEventListener("play", onPlay);
            video.removeEventListener("timeupdate", onTimeUpdate);
        };
    }, [comments, enabled, followPlayback, revisionId, videoRef]);

    function seek(time: number | null) {
        const video = videoRef.current;
        if (!video || time === null) return;
        video.pause();
        video.currentTime = time;
        setSelectionVersion(version => version + 1);
    }

    function selectComment(comment: Comment, drawings: Annotation[]) {
        setSelection({ kind: "comment", id: comment.id });
        seek(linkedDrawing(comment, drawings)?.timestamp ?? feedbackTime(comment.timestamp));
    }

    function selectDrawing(drawing: Annotation) {
        const comment = selectedComment?.annotationId === drawing.id
            ? selectedComment
            : comments.find(item => item.annotationId === drawing.id && item.revisionId === drawing.revisionId);
        setSelection(comment ? { kind: "comment", id: comment.id } : { kind: "drawing", id: drawing.id });
        seek(drawing.timestamp);
        return Boolean(comment);
    }

    function clearSelection() {
        setSelection(null);
        setPlaybackCommentId(null);
    }

    return {
        activeCommentId: selection ? selectedComment?.id ?? null : playbackCommentId,
        activeAnnotationId: selection?.kind === "drawing" ? selection.id : selectedComment?.annotationId,
        selectionVersion,
        selectComment,
        selectDrawing,
        clearSelection,
    };
}
