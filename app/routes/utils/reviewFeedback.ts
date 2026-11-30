import type { Annotation, Comment } from "../types";

export function feedbackTime(timestamp: string): number | null {
    const start = timestamp?.split("-")[0].trim();
    if (!start || !/^\d+(?::\d+){0,2}(?:\.\d+)?$/.test(start)) return null;
    const seconds = start.split(":").reduce((time, part) => time * 60 + Number(part), 0);
    return Number.isFinite(seconds) ? seconds : null;
}

export function linkedDrawing(comment: Comment, drawings: Annotation[]) {
    if (!comment.annotationId) return undefined;
    return drawings.find(drawing =>
        drawing.id === comment.annotationId && drawing.revisionId === comment.revisionId
    );
}
