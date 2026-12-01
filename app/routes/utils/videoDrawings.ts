import type PocketBase from "pocketbase";
import type { Annotation } from "../types";

export type DrawingWrite = {
    operation: "create" | "update";
    id: string;
    mutationId: string;
    expectedVersion: number;
    timestamp: number;
    duration: number;
    canvasData: Annotation["canvasData"];
    deleted: boolean;
};

export type DrawingResult = { saved: Annotation } | { conflict: Annotation | null };

export function drawingId() {
    const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
    return Array.from(crypto.getRandomValues(new Uint8Array(15)), byte => alphabet[byte % alphabet.length]).join("");
}

export function listVideoDrawings(pb: PocketBase, revisionId: string) {
    return pb.collection("annotations").getFullList<Annotation>({
        filter: pb.filter("revisionId = {:revision}", { revision: revisionId }),
        requestKey: null,
    });
}

export async function writeVideoDrawing(
    pb: PocketBase, revisionId: string, write: DrawingWrite, guest?: { authorId: string; createdBy: string },
): Promise<DrawingResult> {
    const collection = pb.collection("annotations");
    const changes = {
        editVersion: write.expectedVersion + 1,
        mutationId: write.mutationId,
        duration: write.duration,
        canvasData: write.canvasData,
        deleted: write.deleted,
    };
    try {
        const saved = write.operation === "create"
            ? await collection.create<Annotation>({
                ...changes, id: write.id, revisionId, timestamp: write.timestamp, ...guest,
            }, { requestKey: null })
            : await collection.update<Annotation>(write.id, { ...changes, revisionId }, { requestKey: null });
        return { saved };
    } catch (error) {
        let latest: Annotation;
        try {
            latest = await collection.getOne<Annotation>(write.id, { requestKey: null });
        } catch (readError) {
            if (write.operation === "update" && (readError as { status?: number }).status === 404) {
                return { conflict: null };
            }
            throw error;
        }
        if (latest.revisionId !== revisionId) throw error;
        const authorId = guest?.authorId ?? pb.authStore.record?.id;
        if (write.operation === "create" && authorId && latest.authorId === authorId) return { saved: latest };
        if (latest.mutationId === write.mutationId && latest.editVersion === changes.editVersion) return { saved: latest };
        if (write.operation === "update" && (latest.deleted || (latest.editVersion ?? 0) !== write.expectedVersion)) {
            return { conflict: latest };
        }
        throw error;
    }
}
