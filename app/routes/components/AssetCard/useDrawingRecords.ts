import { useCallback, useEffect, useMemo, useState } from "react";
import type PocketBase from "pocketbase";
import type { Annotation } from "../../types";
import { mergeDrawings } from "../../utils/frameAnnotation";
import { subscribeToRecords } from "../../utils/subscribeToRecords";
import { listVideoDrawings, writeVideoDrawing } from "../../utils/videoDrawings";
import type { DrawingResult, DrawingWrite } from "../../utils/videoDrawings";

async function requestGuestDrawings<T>(url: string, write?: DrawingWrite): Promise<T> {
    const form = new FormData();
    if (write) form.set("drawing", JSON.stringify(write));
    const response = await fetch(url, { method: "POST", body: form });
    if (!response.ok) throw new Error("Could not access drawings.");
    return response.json();
}

export function useDrawingRecords(pb: PocketBase, revisionId: string, enabled: boolean, guestUrl?: string) {
    const [store, setStore] = useState<{ revisionId: string; records: Annotation[] }>({ revisionId, records: [] });
    const [loadError, setLoadError] = useState("");
    const merge = useCallback((records: Annotation[]) => {
        setStore(previous => {
            const next = mergeDrawings(previous.revisionId === revisionId ? previous.records : [],
                records.filter(record => record.revisionId === revisionId));
            return previous.records === next ? previous : { revisionId, records: next };
        });
    }, [revisionId]);
    const annotations = useMemo(() => store.revisionId === revisionId
        ? store.records.filter(record => !record.deleted) : [], [store, revisionId]);

    useEffect(() => {
        if (!enabled) return;
        let active = true;
        let loading = false;
        let refreshQueued = false;
        const refresh = async () => {
            if (!active) return;
            if (loading) {
                refreshQueued = true;
                return;
            }
            loading = true;
            try {
                const records = await (guestUrl ? requestGuestDrawings<Annotation[]>(guestUrl) : listVideoDrawings(pb, revisionId));
                if (active) {
                    merge(records);
                    setLoadError("");
                }
            } catch {
                if (active) setLoadError("Could not refresh saved drawings. Trying again when this review reconnects.");
            } finally {
                loading = false;
                if (refreshQueued) {
                    refreshQueued = false;
                    void refresh();
                }
            }
        };
        const unsubscribe = guestUrl ? undefined : subscribeToRecords(pb, "annotations", ({ action, record }) => {
            if (record.revisionId !== revisionId) return;
            const drawing = record as unknown as Annotation;
            merge([action === "delete" ? { ...drawing, deleted: true } : drawing]);
        }, () => { void refresh(); });
        void refresh();
        const interval = window.setInterval(refresh, guestUrl ? 4000 : 30000);
        window.addEventListener("online", refresh);
        window.addEventListener("focus", refresh);
        return () => {
            active = false;
            unsubscribe?.();
            window.clearInterval(interval);
            window.removeEventListener("online", refresh);
            window.removeEventListener("focus", refresh);
        };
    }, [enabled, guestUrl, merge, pb, revisionId]);

    const write = useCallback((drawing: DrawingWrite) => guestUrl
        ? requestGuestDrawings<DrawingResult>(guestUrl, drawing)
        : writeVideoDrawing(pb, revisionId, drawing), [guestUrl, pb, revisionId]);

    return { annotations, merge, write, loadError };
}
