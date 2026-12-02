import type PocketBase from "pocketbase";
import type { RecordModel } from "pocketbase";

export type WorkspaceCreationTarget =
  | { kind: "client" }
  | { kind: "project" | "asset"; parent: RecordModel };

export async function createWorkspaceRecord(
  pb: PocketBase,
  target: WorkspaceCreationTarget,
  name: string,
  description: string,
) {
  const { kind } = target;
  const parentId = kind === "client" ? "" : target.parent.id;
  // Reuse the request ID if the server saved the record but the response was lost.
  const key = JSON.stringify(["avlokan:workspace-create", pb.baseURL, pb.authStore.record?.id, kind, parentId, name, description]);
  let id = sessionStorage.getItem(key);
  if (!id) {
    id = crypto.randomUUID().replaceAll("-", "").slice(0, 15);
    sessionStorage.setItem(key, id);
  }
  const record = await pb.send<RecordModel>("/api/avlokan/workspace/create", {
    method: "POST",
    requestKey: null,
    body: { kind, id, parentId, name, description },
  });
  sessionStorage.removeItem(key);
  return record;
}
