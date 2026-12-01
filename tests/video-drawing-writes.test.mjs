import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { once } from "node:events";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { setTimeout } from "node:timers/promises";
import PocketBase from "pocketbase";
import { createServer as createViteServer } from "vite";

const binary = process.env.POCKETBASE_BIN || "pocketbase";

test("PocketBase preserves legacy records and serializes concurrent drawing writes", { timeout: 60_000 }, async t => {
    const tempRoot = await realpath(tmpdir());
    const fixture = await mkdtemp(join(tempRoot, "avlokan-drawing-test-"));
    let process;
    const stop = async () => {
        if (process?.exitCode !== null) return;
        const closed = once(process, "close");
        process.kill();
        await closed;
    };
    t.after(async () => {
        await stop();
        assert.equal(dirname(await realpath(fixture)), tempRoot);
        await rm(fixture, { recursive: true, force: true });
    });
    const data = join(fixture, "data");
    const migrations = join(fixture, "migrations");
    const hooks = join(fixture, "hooks");
    await mkdir(migrations);
    await mkdir(hooks);
    const listener = createServer();
    listener.listen(0, "127.0.0.1");
    await once(listener, "listening");
    const port = listener.address().port;
    listener.close();
    await once(listener, "close");
    const url = `http://127.0.0.1:${port}`;
    const appFlags = ["--dir", data, "--migrationsDir", migrations, "--hooksDir", hooks];
    const email = "admin@example.test";
    const password = "drawing-test-password";
    const setup = spawnSync(binary, ["superuser", "upsert", email, password, ...appFlags], { encoding: "utf8" });
    assert.equal(setup.status, 0, setup.stderr || setup.error?.message);
    const start = async () => {
        process = spawn(binary, ["serve", "--http", `127.0.0.1:${port}`, ...appFlags], { windowsHide: true });
        let logs = "";
        process.stdout.on("data", chunk => { logs += chunk; });
        process.stderr.on("data", chunk => { logs += chunk; });
        for (let attempt = 0; attempt < 60 && process.exitCode === null; attempt++) {
            if (await fetch(`${url}/api/health`).then(response => response.ok).catch(() => false)) return;
            await setTimeout(100);
        }
        assert.fail(`PocketBase did not start. ${logs}`);
    };

    await start();
    const admin = new PocketBase(url);
    await admin.collection("_superusers").authWithPassword(email, password);
    await admin.collections.create({
        name: "annotations", type: "base", listRule: "", viewRule: "", createRule: "", updateRule: "", deleteRule: "",
        fields: [
            { name: "revisionId", type: "text", required: true },
            { name: "timestamp", type: "number", min: 0 },
            { name: "canvasData", type: "json", required: true },
            { name: "duration", type: "number" },
            { name: "createdBy", type: "text" },
        ],
    });
    const revision = "test-revision";
    const oldCanvas = { objects: [{ type: "Rect", left: 40, top: 30 }, { type: "Circle", left: 60, top: 70 }] };
    const legacy = await admin.collection("annotations").create({
        revisionId: revision, timestamp: 0, canvasData: oldCanvas, createdBy: "Legacy reviewer",
    });
    const firstUser = await admin.collection("users").create({
        email: "first@example.test", password, passwordConfirm: password, name: "First reviewer",
    });
    await admin.collection("users").create({
        email: "next@example.test", password, passwordConfirm: password, name: "Next reviewer",
    });
    await stop();
    await cp("pb_hooks/video_drawings.pb.js", join(hooks, "video_drawings.pb.js"));
    await cp("pb_migrations/1795512006_video_drawing_versions.js", join(migrations, "1795512006_video_drawing_versions.js"));
    await start();

    const first = new PocketBase(url);
    const next = new PocketBase(url);
    await first.collection("users").authWithPassword("first@example.test", password);
    await next.collection("users").authWithPassword("next@example.test", password);
    const vite = await createViteServer({ configFile: false, server: { middlewareMode: true, hmr: false } });
    t.after(() => vite.close());
    const { drawingId, listVideoDrawings, writeVideoDrawing } = await vite.ssrLoadModule("/app/routes/utils/videoDrawings.ts");
    assert.deepEqual((await first.collection("annotations").getOne(legacy.id)).canvasData, oldCanvas);

    const base = {
        operation: "create", timestamp: 0, duration: 5, expectedVersion: 0, deleted: false,
        canvasData: { ...oldCanvas, space: "video" },
    };
    const circle = { ...base, id: drawingId(), mutationId: drawingId() };
    const arrow = { ...base, id: drawingId(), mutationId: drawingId() };
    const adjacent = { ...base, id: drawingId(), mutationId: drawingId(), timestamp: 1 / 60 };
    const outcomes = await Promise.all([
        writeVideoDrawing(first, revision, circle), writeVideoDrawing(next, revision, arrow),
        writeVideoDrawing(next, revision, adjacent),
    ]);
    assert.equal(outcomes[0].saved.authorId, firstUser.id);
    assert.equal(outcomes[0].saved.timestamp, 0);
    assert.equal(outcomes[1].saved.id, arrow.id);
    assert.equal(outcomes[2].saved.timestamp, adjacent.timestamp);
    assert.equal((await writeVideoDrawing(first, revision, circle)).saved.id, circle.id);
    assert.equal((await listVideoDrawings(first, revision)).length, 4);
    const anonymous = new PocketBase(url);
    assert.deepEqual((await listVideoDrawings(anonymous, revision)).map(record => record.id), [legacy.id]);

    const imageDrawings = anonymous.collection("annotations");
    const imageData = { kind: "image", paths: [[{ x: 0.2, y: 0.4 }]] };
    const image = await imageDrawings.create({ revisionId: "image-revision", canvasData: imageData });
    assert.deepEqual((await imageDrawings.getOne(image.id)).canvasData, imageData);
    await imageDrawings.delete(image.id);

    const interrupted = { ...base, id: drawingId(), mutationId: drawingId() };
    first.beforeSend = (url, options) => {
        options.fetch = async (...args) => {
            if (options.method === "POST") {
                const response = await fetch(...args);
                assert.equal(response.status, 200);
                await response.arrayBuffer();
            }
            throw new Error("Disconnected after the save");
        };
        return { url, options };
    };
    await assert.rejects(writeVideoDrawing(first, revision, interrupted));
    first.beforeSend = null;
    assert.equal((await writeVideoDrawing(first, revision, interrupted)).saved.id, interrupted.id);
    assert.equal((await listVideoDrawings(first, revision)).length, 5);

    const update = {
        ...circle, operation: "update", expectedVersion: 1, duration: 3, mutationId: drawingId(),
    };
    const competing = { ...update, duration: 10, mutationId: drawingId() };
    const edits = await Promise.all([
        writeVideoDrawing(first, revision, update), writeVideoDrawing(next, revision, competing),
    ]);
    assert.equal(edits.filter(result => result.saved).length, 1);
    assert.equal(edits.filter(result => result.conflict?.editVersion === 2).length, 1);
    const clear = { ...update, deleted: true, mutationId: drawingId(), canvasData: { objects: [] } };
    assert.equal((await writeVideoDrawing(first, revision, clear)).conflict.editVersion, 2);
    const confirmed = { ...clear, expectedVersion: 2 };
    assert.equal((await writeVideoDrawing(first, revision, confirmed)).saved.deleted, true);
    assert.equal((await writeVideoDrawing(first, revision, confirmed)).saved.editVersion, 3);
    const records = await listVideoDrawings(next, revision);
    assert.deepEqual(records.filter(record => !record.deleted).map(record => record.id).sort(),
        [legacy.id, arrow.id, adjacent.id, interrupted.id].sort());
});
