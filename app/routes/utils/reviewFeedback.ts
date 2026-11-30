import type { Annotation, Comment } from "../types";

function parseTime(value: string | undefined): number | null {
    const time = value?.trim();
    if (!time || !/^\d+(?::\d+){0,2}(?:\.\d+)?$/.test(time)) return null;
    const seconds = time.split(":").reduce((total, part) => total * 60 + Number(part), 0);
    return Number.isFinite(seconds) ? seconds : null;
}

export function feedbackTime(timestamp: string): number | null {
    return parseTime(timestamp?.split("-")[0]);
}

export function feedbackInterval(timestamp: string) {
    const [from, to] = timestamp?.split("-") ?? [];
    const start = parseTime(from);
    if (start === null) return null;
    const end = parseTime(to);
    return { start, end: end !== null && end > start ? end : null };
}

export function formatFeedbackTime(seconds: number) {
    const milliseconds = Math.max(0, Math.round(seconds * 1000));
    const minutes = String(Math.floor(milliseconds / 60000)).padStart(2, "0");
    const remainder = String(Math.floor(milliseconds / 1000) % 60).padStart(2, "0");
    const fraction = String(milliseconds % 1000).padStart(3, "0").replace(/0+$/, "");
    return minutes + ":" + remainder + (fraction ? "." + fraction : "");
}

export function linkedDrawing(comment: Comment, drawings: Annotation[]) {
    if (!comment.annotationId) return undefined;
    return drawings.find(drawing =>
        drawing.id === comment.annotationId && drawing.revisionId === comment.revisionId
    );
}
