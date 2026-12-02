import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import PocketBase from "pocketbase";

test("workspace creation authenticates users, links records atomically and handles retries", { timeout: 30000 }, async () => {
  const binary = process.env.POCKETBASE_BIN || "pocketbase";
  const dir = await mkdtemp(join(tmpdir(), "avlokan-workspace-test-"));
  const flags = ["--dir", dir, "--migrationsDir", join(dir, "migrations"),
    "--automigrate=false", "--hooksDir", resolve("pb_hooks")];
  const password = crypto.randomUUID();
  let child;
  try {
    execFileSync(binary, ["superuser", "upsert", "admin@example.test", password, ...flags], { stdio: "pipe" });
    const listener = createServer();
    listener.listen(0, "127.0.0.1");
    await once(listener, "listening");
    const address = "127.0.0.1:" + listener.address().port;
    await new Promise(resolve => listener.close(resolve));
    child = spawn(binary, ["serve", "--http", address, ...flags], { windowsHide: true });
    const admin = new PocketBase(`http://${address}`);
    for (let attempt = 0; attempt < 100; attempt++) {
      if (child.exitCode !== null) throw new Error("PocketBase exited during startup.");
      if (await admin.health.check().catch(() => null)) break;
      await delay(50);
    }
    await admin.collection("_superusers").authWithPassword("admin@example.test", password);
    const signedIn = "@request.auth.id != ''";
    const rules = { type: "base", listRule: signedIn, viewRule: signedIn, createRule: signedIn, updateRule: signedIn };
    const name = { name: "name", type: "text" };
    const description = { name: "description", type: "editor" };
    const assets = await admin.collections.create({ ...rules, name: "assets", fields: [name] });
    const projects = await admin.collections.create({ ...rules, name: "projects", fields: [
      name, description, { name: "project_assets", type: "relation", collectionId: assets.id, maxSelect: 2 },
    ] });
    await admin.collections.create({ ...rules, name: "clients", fields: [
      name, description, { name: "client_projects", type: "relation", collectionId: projects.id, maxSelect: 2 },
    ] });
    await admin.collection("users").create({ email: "member@example.test", password, passwordConfirm: password });
    const member = new PocketBase(admin.baseURL);
    const create = (kind, id, name, parentId = "", pb = member) => pb.send("/api/avlokan/workspace/create", {
      method: "POST", requestKey: null, body: { kind, id, name, parentId, description: "Project brief" },
    });
    await assert.rejects(create("client", "testclient00001", "Client"), { status: 401 });
    await member.collection("users").authWithPassword("member@example.test", password);
    await assert.rejects(create("client", "testclient00001", "   "), { status: 400 });

    const client = await create("client", "testclient00001", "  Client  ");
    assert.equal(client.name, "Client");
    assert.equal(client.description, "Project brief");
    const project = await create("project", "testproject0001", "Project", client.id);
    assert.equal((await member.collection("clients").getOne(client.id)).client_projects[0], project.id);
    const [first, second] = await Promise.all([
      create("asset", "testasset000001", "First asset", project.id),
      create("asset", "testasset000002", "Second asset", project.id),
    ]);
    assert.deepEqual((await member.collection("projects").getOne(project.id)).project_assets.sort(), [first.id, second.id]);
    assert.equal((await create("asset", first.id, "First asset", project.id)).id, first.id);
    await assert.rejects(create("asset", first.id, "Different name", project.id), { status: 409 });
    await assert.rejects(create("asset", "testasset000003", "Overflow", project.id), { status: 400 });
    assert.deepEqual((await member.collection("assets").getFullList({ sort: "id" })).map(record => record.id), [first.id, second.id]);
    await admin.collections.update(projects.id, { updateRule: null });
    await assert.rejects(create("asset", "testasset000003", "Forbidden", project.id), { status: 403 });
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill();
      await exited;
    }
    await rm(dir, { recursive: true, force: true });
  }
});
