import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import PocketBase from "pocketbase";
import { createServer as createViteServer } from "vite";

test("shared review requires the intended recipient's single-use email code", { timeout: 60_000 }, async t => {
    const root = await realpath(tmpdir());
    const fixture = await mkdtemp(join(root, "avlokan-invitation-test-"));
    const data = join(fixture, "data");
    const migrations = join(fixture, "migrations");
    const hooks = join(fixture, "hooks");
    let pocketbase;
    let vite;
    const delivered = [];
    const smtp = createServer(connection => {
        let pending = "";
        let message = "";
        let delivering = false;
        connection.write("220 localhost ESMTP\r\n");
        connection.on("data", chunk => {
            pending += chunk;
            let newline;
            while ((newline = pending.indexOf("\r\n")) !== -1) {
                const line = pending.slice(0, newline);
                pending = pending.slice(newline + 2);
                if (delivering && line === ".") {
                    delivered.push(message.replaceAll("=\r\n", ""));
                    delivering = false;
                    message = "";
                    connection.write("250 OK\r\n");
                } else if (delivering) {
                    message += line + "\r\n";
                } else if (line === "DATA") {
                    delivering = true;
                    connection.write("354 Send data\r\n");
                } else if (line === "QUIT") {
                    connection.end("221 Bye\r\n");
                } else {
                    connection.write("250 localhost\r\n");
                }
            }
        });
    });
    const previous = Object.fromEntries(["POCKETBASE_SUPERUSER_EMAIL", "POCKETBASE_SUPERUSER_PASSWORD", "GUEST_SESSION_SECRET"]
        .map(name => [name, process.env[name]]));
    t.after(async () => {
        for (const [name, value] of Object.entries(previous)) {
            if (value === undefined) delete process.env[name];
            else process.env[name] = value;
        }
        await vite?.close();
        if (pocketbase?.exitCode === null && pocketbase.signalCode === null) {
            const exited = once(pocketbase, "close");
            pocketbase.kill();
            await exited;
        }
        await new Promise(resolve => smtp.close(resolve));
        assert.equal(dirname(await realpath(fixture)), root);
        await rm(fixture, { recursive: true, force: true });
    });
    await mkdir(migrations);
    await mkdir(hooks);
    await writeFile(join(migrations, "1795512006_invitation_fixture.js"), `
      migrate((app) => {
        const revisions = new Collection({ name: "assets_revision", type: "base" });
        revisions.fields.add(new TextField({ name: "title" }));
        revisions.fields.add(new TextField({ name: "mediaType" }));
        revisions.fields.add(new FileField({ name: "video" }));
        revisions.listRule = "";
        revisions.viewRule = "";
        app.save(revisions);
        const revision = new Record(revisions);
        revision.set("id", "testrevision001");
        revision.set("title", "Private revision title");
        app.save(revision);
        const invitations = new Collection({ name: "share_links", type: "base" });
        invitations.fields.add(new TextField({ name: "token", required: true }));
        invitations.fields.add(new TextField({ name: "revisionId", required: true }));
        invitations.fields.add(new TextField({ name: "createdBy" }));
        invitations.fields.add(new NumberField({ name: "expires", required: true }));
        invitations.createRule = "";
        app.save(invitations);
        const legacy = new Record(invitations);
        legacy.set("token", "legacy-invitation");
        legacy.set("revisionId", revision.id);
        legacy.set("expires", Date.now() + 600000);
        app.save(legacy);
        for (const [name, names] of Object.entries({
          comments: ["name", "text", "timestamp", "revisionId", "parentId", "annotationId", "mentions"],
          tasks: ["commentId", "revisionId", "assignedTo", "assignedBy", "status", "description"],
          annotations: ["revisionId", "createdBy"], notifications: ["revisionId", "userId", "type", "sourceUser", "message"],
        })) {
          const collection = new Collection({ name, type: "base", listRule: "", viewRule: "", createRule: "", updateRule: "" });
          for (const key of names) collection.fields.add(new TextField({ name: key }));
          collection.fields.add(new AutodateField({ name: "created", onCreate: true }));
          if (name === "annotations") collection.fields.add(new JSONField({ name: "canvasData" }));
          app.save(collection);
        }
      });
    `);
    await cp("pb_migrations/1795512007_shared_review_verification.js", join(migrations, "1795512007_shared_review_verification.js"));
    await cp("pb_migrations/1795512008_shared_review_access.js", join(migrations, "1795512008_shared_review_access.js"));
    await cp("pb_hooks/shared_review_verification.pb.js", join(hooks, "shared_review_verification.pb.js"));

    smtp.listen(0, "127.0.0.1");
    await once(smtp, "listening");
    const listener = createServer();
    listener.listen(0, "127.0.0.1");
    await once(listener, "listening");
    const port = listener.address().port;
    await new Promise(resolve => listener.close(resolve));
    const base = `http://127.0.0.1:${port}`;
    const binary = process.env.POCKETBASE_BIN || "pocketbase";
    const adminEmail = "admin@example.test";
    const password = crypto.randomUUID();
    const flags = ["--dir", data, "--migrationsDir", migrations, "--hooksDir", hooks];
    execFileSync(binary, ["superuser", "upsert", adminEmail, password, ...flags, "--automigrate=false"], { windowsHide: true });
    pocketbase = spawn(binary, ["serve", "--http", `127.0.0.1:${port}`, ...flags], { windowsHide: true });
    let logs = "";
    pocketbase.stdout.on("data", chunk => { logs += chunk; });
    pocketbase.stderr.on("data", chunk => { logs += chunk; });
    const admin = new PocketBase(base);
    for (let attempt = 0; attempt < 60; attempt++) {
        if (pocketbase.exitCode !== null) assert.fail(logs);
        if (await admin.health.check().catch(() => null)) break;
        await delay(100);
    }
    await admin.admins.authWithPassword(adminEmail, password);
    await admin.settings.update({
        smtp: { enabled: true, host: "127.0.0.1", port: smtp.address().port, tls: false },
        meta: { senderAddress: "review@example.test", senderName: "Avlokan" },
    });
    const recipientEmail = "reviewer@example.test";
    const revisionId = "testrevision001";
    const anonymous = new PocketBase(base);
    const image = await readFile(new URL("./fixtures/review.png", import.meta.url));
    const revision = await admin.collection("assets_revision").update(revisionId, {
        mediaType: "image", video: new File([image], "review.png", { type: "image/png" }),
    });
    const rawMedia = admin.files.getURL(revision, revision.video);
    assert.equal((await fetch(rawMedia)).status, 404);
    await assert.rejects(anonymous.collection("users").create({
        email: "outside@example.test", password, passwordConfirm: password,
    }));
    await assert.rejects(anonymous.collection("share_links").create({ revisionId, recipientEmail }));
    await assert.rejects(anonymous.collection("assets_revision").getOne(revisionId), { status: 404 });
    const owner = new PocketBase(base);
    await admin.collection("users").create({
        email: "owner@example.test", password, passwordConfirm: password,
    });
    await owner.collection("users").authWithPassword("owner@example.test", password);
    assert.equal((await owner.collection("assets_revision").getOne(revisionId)).title, "Private revision title");
    const invite = await owner.collection("share_links").create({ revisionId, recipientEmail });
    assert.equal(invite.recipientEmail, recipientEmail);
    assert.ok(invite.token.length >= 32);

    Object.assign(process.env, {
        POCKETBASE_SUPERUSER_EMAIL: adminEmail,
        POCKETBASE_SUPERUSER_PASSWORD: password,
        GUEST_SESSION_SECRET: crypto.randomUUID(),
    });
    vite = await createViteServer({
        configFile: false,
        define: { "import.meta.env.VITE_POCKETBASE_URL": JSON.stringify(base) },
        resolve: { alias: { "~": resolve("app") } },
        server: { middlewareMode: true, hmr: false },
    });
    const { loader, action } = await vite.ssrLoadModule("/app/routes/pages/revision.$id.server.ts");
    const { action: drawings } = await vite.ssrLoadModule("/app/routes/pages/revision.$id.drawings.ts");
    const feedback = await vite.ssrLoadModule("/app/routes/pages/revision.$id.feedback.ts");
    const media = await vite.ssrLoadModule("/app/routes/pages/revision.$id.media.ts");
    const workspaceMedia = await vite.ssrLoadModule("/app/routes/pages/workspace-media.ts");
    const url = (token, path = "") => `http://localhost/revision/${revisionId}${path}?token=${token}`;
    const get = (token, cookie, id = revisionId) => loader({
        params: { id }, request: new Request(url(token), { headers: cookie ? { Cookie: cookie } : {} }),
    });
    const submit = (operation, email, code) => action({
        params: { id: revisionId }, request: new Request(url(invite.token), {
            method: "POST", body: new URLSearchParams({ _action: operation, email, ...(code ? { code } : {}) }),
        }),
    });
    const guestDrawings = cookie => drawings({
        params: { id: revisionId }, request: new Request(url(invite.token, "/drawings"), {
            method: "POST", body: new FormData(), headers: cookie ? { Cookie: cookie } : {},
        }),
    });
    const pending = await get(invite.token);
    const records = (collection, cookie, body, recordId, token = invite.token) => {
        const params = { id: revisionId, collection, recordId };
        const request = new Request(url(token), {
            method: body ? recordId ? "PATCH" : "POST" : "GET",
            headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
            body: body ? JSON.stringify(body) : undefined,
        });
        return (body ? feedback.action : feedback.loader)({ params, request });
    };
    const file = (route, cookie) => route.loader({ params: { id: revisionId, field: "video" },
        request: new Request(url(invite.token), { headers: { Cookie: cookie, Range: "bytes=0-6" } }) });
    await assert.rejects(records("comments"), { status: 403 });
    await assert.rejects(file(media, ""), { status: 403 });
    const workspaceFile = await file(workspaceMedia, "avlokan_media=" + owner.authStore.token);
    assert.deepEqual(Buffer.from(await workspaceFile.arrayBuffer()), image.subarray(0, 7));
    assert.equal(pending.data.revision, null);
    assert.equal(pending.data.reviewerName, null);
    assert.equal((await guestDrawings()).status, 403);
    await assert.rejects(get("legacy-invitation"), { status: 403 });
    await assert.rejects(get(invite.token, undefined, "wrongrevision00"), { status: 403 });

    assert.ok((await submit("send-code", "other@example.test")).data.error);
    assert.equal(delivered.length, 0);
    assert.equal((await submit("send-code", recipientEmail.toUpperCase())).data.email, recipientEmail);
    assert.equal(delivered[0].split("\r\n").find(line => line.startsWith("To: ")), "To: reviewer@example.test");
    const code = delivered[0].match(/Your verification code is (\d{8})/)?.[1];
    assert.ok(code);
    assert.equal((await get(invite.token)).data.revision, null);
    assert.equal((await submit("send-code", recipientEmail)).data.email, recipientEmail);
    assert.equal(delivered.length, 1);

    const wrongCode = (Number(code) + 1).toString().padStart(8, "0").slice(-8);
    assert.ok((await submit("verify-code", recipientEmail, wrongCode)).data.error);
    assert.ok((await submit("verify-code", "other@example.test", code)).data.error);
    const verified = await submit("verify-code", recipientEmail, code);
    assert.equal(verified.status, 303);
    const cookie = verified.headers.get("set-cookie").split(";")[0];
    assert.equal((await get(invite.token, cookie)).data.revision.title, "Private revision title");
    assert.ok((await submit("verify-code", recipientEmail, code)).data.error);

    const separate = await owner.collection("share_links").create({ revisionId, recipientEmail });
    const guestFile = await file(media, cookie);
    assert.equal(guestFile.status, 206);
    assert.deepEqual(Buffer.from(await guestFile.arrayBuffer()), image.subarray(0, 7));
    const post = { text: "Visible review comment", name: "spoofed", revisionId };
    const comment = await (await records("comments", cookie, post)).json();
    assert.equal(comment.name, "reviewer");
    assert.equal((await (await records("comments", cookie)).json()).items[0].id, comment.id);
    assert.equal((await (await records("users", cookie)).json()).items[0].id, owner.authStore.record.id);
    const task = await (await records("tasks", cookie, { commentId: comment.id, assignedTo: owner.authStore.record.id })).json();
    assert.equal((await (await records("tasks", cookie, { status: "done" }, task.id)).json()).status, "done");
    const otherTask = await admin.collection("tasks").create({ revisionId: "otherrevision00", status: "open" });
    await assert.rejects(records("tasks", cookie, { status: "done" }, otherTask.id), { status: 404 });
    const drawing = { canvasData: { kind: "image", paths: [[{ x: 0, y: 0 }, { x: 1, y: 1 }]] } };
    assert.equal((await (await records("annotations", cookie, drawing)).json()).revisionId, revisionId);
    const other = await admin.collection("comments").create({ text: "Other review", revisionId: "otherrevision00" });
    await assert.rejects(records("comments", cookie, { ...post, parentId: other.id }), { status: 404 });
    await assert.rejects(records("comments", cookie, { ...post, mentions: ["outsideuserid00"] }), { status: 400 });
    assert.deepEqual((await (await records("comments", cookie)).json()).items.map(item => item.id), [comment.id]);
    await assert.rejects(records("comments", cookie, post, undefined, separate.token), { status: 403 });
    assert.equal((await anonymous.collection("comments").getFullList()).length, 0);
    await assert.rejects(anonymous.collection("comments").create(post));
    await assert.rejects(anonymous.collection("tasks").update(task.id, { status: "open" }));
    await assert.rejects(anonymous.collection("annotations").create({ ...drawing, revisionId }));
    assert.equal((await get(separate.token, cookie)).data.revision, null);
    await admin.collection("share_links").update(separate.id, { expires: Date.now() - 1 });
    await assert.rejects(get(separate.token, cookie), { status: 403 });
    await admin.collection("share_links").update(invite.id, { expires: Date.now() - 1 });
    await assert.rejects(records("comments", cookie, post), { status: 403 });
    await assert.rejects(file(media, cookie), { status: 403 });
    await admin.collection("share_links").update(invite.id, { expires: invite.expires });
    await admin.collection("share_links").update(invite.id, { revoked: true });
    await assert.rejects(get(invite.token, cookie), { status: 403 });
    assert.equal((await guestDrawings(cookie)).status, 403);
    for (const collection of ["comments", "tasks", "annotations", "users"]) {
        await assert.rejects(records(collection, cookie), { status: 403 });
    }
    await assert.rejects(records("comments", cookie, post), { status: 403 });
    await assert.rejects(records("tasks", cookie, { status: "open" }, task.id), { status: 403 });
    await assert.rejects(records("annotations", cookie, drawing), { status: 403 });
    await assert.rejects(file(media, cookie), { status: 403 });
    assert.equal((await owner.collection("tasks").getOne(task.id)).status, "done");
});
