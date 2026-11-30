import type { Annotation } from "../types";

// Media timestamps in microseconds avoid assuming a constant video frame rate.
export function frameKey(seconds: number) {
    return Math.round(seconds * 1_000_000);
}

export function annotationAtTime(annotations: Annotation[], time: number, editing: boolean, selectedId?: string) {
    const frame = frameKey(time);
    const selected = selectedId && annotations.find(annotation =>
        annotation.id === selectedId && frameKey(annotation.timestamp) === frame
    );
    if (selected) return selected;
    let latest: Annotation | null = null;
    for (const annotation of annotations) {
        if (frameKey(annotation.timestamp) === frame) return annotation;
        if (!editing && annotation.timestamp <= time && time <= annotation.timestamp + (annotation.duration || 5)
            && (!latest || annotation.timestamp > latest.timestamp)) {
            latest = annotation;
        }
    }
    return latest;
}
