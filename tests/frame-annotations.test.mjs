import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "vite";

test("overlapping drawings display the latest start but edits target only the selected time", async t => {
    const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false } });
    t.after(() => vite.close());
    const { annotationAtTime } = await vite.ssrLoadModule("/app/routes/utils/frameAnnotation.ts");
    const first = { id: "first", timestamp: 1, duration: 5 };
    const next = { id: "next", timestamp: 1 + 1 / 60, duration: 5 };
    for (const drawings of [[first, next], [next, first]]) {
        assert.equal(annotationAtTime(drawings, next.timestamp, true), next);
        assert.equal(annotationAtTime(drawings, first.timestamp, true), first);
        assert.equal(annotationAtTime(drawings, 1.1, true), null);
        assert.equal(annotationAtTime(drawings, 1.1, false), next);
        assert.equal(annotationAtTime(drawings, 7, false), null);
    }
});
