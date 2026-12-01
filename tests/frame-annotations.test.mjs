import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "vite";

test("overlapping drawings display independently in a stable order, including at zero", async t => {
    const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false } });
    t.after(() => vite.close());
    const { visibleDrawings } = await vite.ssrLoadModule("/app/routes/utils/frameAnnotation.ts");
    const first = { id: "first", timestamp: 0, duration: 1 };
    const same = { id: "same", timestamp: 0, duration: 5 };
    const next = { id: "next", timestamp: 1 / 60, duration: 5 };
    const drawings = [same, next, first];
    assert.deepEqual(visibleDrawings(drawings, 0), [first, same]);
    assert.deepEqual(visibleDrawings(drawings, next.timestamp), [first, same, next]);
    assert.deepEqual(visibleDrawings(drawings, 2), [same, next]);
    assert.deepEqual(visibleDrawings(drawings, 7), []);
});

test("visible drawings are available to attach before selecting a timeline marker", async t => {
    const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false } });
    t.after(() => vite.close());
    const { drawingForAttachment, visibleDrawings } = await vite.ssrLoadModule("/app/routes/utils/frameAnnotation.ts");
    const old = { id: "legacy", timestamp: 0, duration: 5 };
    const adjacent = { id: "adjacent", timestamp: 1 / 60, duration: 5 };
    const drawings = visibleDrawings([adjacent, old], 1);
    assert.equal(drawingForAttachment(drawings, {}), adjacent);
    assert.equal(drawingForAttachment(drawings, { selectedId: old.id }), old);
    assert.equal(drawingForAttachment(drawings, { draftTime: 0, lastSavedId: adjacent.id }), old);
    assert.equal(drawingForAttachment(drawings, { draftTime: 1, lastSavedId: adjacent.id }), null);
});

test("snapshot, realtime and write acknowledgements preserve the latest version and tombstones", async t => {
    const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false } });
    t.after(() => vite.close());
    const { mergeDrawings } = await vite.ssrLoadModule("/app/routes/utils/frameAnnotation.ts");
    const first = { id: "first", editVersion: 1 };
    const next = { id: "next", editVersion: 1 };
    const edited = { ...first, editVersion: 2 };
    const cleared = { ...next, editVersion: 2, deleted: true };
    assert.deepEqual(mergeDrawings([edited, cleared], [first, next, cleared]), [edited, cleared]);
    assert.deepEqual(mergeDrawings([first, next], [edited, cleared]), [edited, cleared]);
});

test("video draw coordinates follow the contained video across letterbox layouts", async t => {
    const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false } });
    t.after(() => vite.close());
    const { videoDrawingViewport } = await vite.ssrLoadModule("/app/routes/utils/frameAnnotation.ts");
    assert.deepEqual(videoDrawingViewport(1200, 450, 1600, 900), { left: 200, top: 0, scale: 0.8 });
    assert.deepEqual(videoDrawingViewport(400, 450, 1600, 900), { left: 0, top: 112.5, scale: 0.4 });
});
