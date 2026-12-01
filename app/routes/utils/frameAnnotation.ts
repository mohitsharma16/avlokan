import type { Annotation } from "../types";

// Media timestamps in microseconds avoid assuming a constant video frame rate.
export function frameKey(seconds: number) {
    return Math.round(seconds * 1_000_000);
}

export function visibleDrawings(annotations: Annotation[], time: number) {
    return annotations.filter(drawing => frameKey(drawing.timestamp) <= frameKey(time) &&
        time <= drawing.timestamp + (drawing.duration || 5))
        .sort((a, b) => a.timestamp - b.timestamp || a.id.localeCompare(b.id));
}

export function drawingForAttachment(visible: Annotation[], {
    selectedId, lastSavedId, draftTime,
}: { selectedId?: string; lastSavedId?: string; draftTime?: number }) {
    const candidates = draftTime === undefined ? visible : visible.filter(drawing =>
        frameKey(drawing.timestamp) === frameKey(draftTime));
    return candidates.find(drawing => drawing.id === selectedId) ??
        candidates.find(drawing => drawing.id === lastSavedId) ??
        candidates.at(-1) ?? null;
}

export function mergeDrawings(current: Annotation[], incoming: Annotation[]) {
    const byId = new Map(current.map(record => [record.id, record]));
    let changed = false;
    for (const record of incoming) {
        const existing = byId.get(record.id);
        const version = record.editVersion ?? 0;
        const existingVersion = existing?.editVersion ?? 0;
        if (!existing || version > existingVersion ||
            (version === existingVersion && record.deleted && !existing.deleted)) {
            byId.set(record.id, record);
            changed = true;
        }
    }
    return changed ? Array.from(byId.values()) : current;
}

export function videoDrawingViewport(width: number, height: number, videoWidth: number, videoHeight: number) {
    const fit = Math.min(width / videoWidth, height / videoHeight);
    return {
        left: (width - videoWidth * fit) / 2,
        top: (height - videoHeight * fit) / 2,
        scale: videoWidth * fit / 1000,
    };
}
