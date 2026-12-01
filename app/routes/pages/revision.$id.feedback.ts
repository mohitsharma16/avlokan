import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import type PocketBase from "pocketbase";
import { verifiedReview } from "../utils/guestSession.server";
import { isImagePoint } from "../utils/imageFeedback";
import { isModelViewpoint, isModelSurfacePoint } from "../utils/modelViewpoint";

const headers = { "Cache-Control": "private, no-store" };
const fields = {
  comments: "id,name,timestamp,text,revisionId,annotationId,imagePosition,modelViewpoint,parentId,mentions,created,updated",
  tasks: "id,commentId,revisionId,assignedTo,assignedBy,status,description,created,updated",
  annotations: "id,revisionId,timestamp,duration,canvasData,createdBy,deleted,created,updated",
};
function invalid(): never { throw new Response(null, { status: 400, headers }); }
function missing(): never { throw new Response(null, { status: 404, headers }); }

// Until project memberships exist, guests can address the inviter and people
// already assigned work on this revision.
async function participants(pb: PocketBase, revisionId: string, creator?: string) {
  const tasks = await pb.collection("tasks").getFullList({
    filter: pb.filter("revisionId = {:revisionId}", { revisionId }), fields: "assignedTo", requestKey: null,
  });
  return new Set([creator, ...tasks.map(task => task.assignedTo)].filter(id => typeof id === "string" && id));
}

export async function loader({ params, request }: LoaderFunctionArgs) {
  const { serverPb: pb, shareLink } = await verifiedReview(request, params.id);
  const { revisionId } = shareLink;
  const collection = params.collection;
  if (params.recordId || !collection) missing();
  const query = new URL(request.url).searchParams;
  const page = Number(query.get("page") || 1);
  const perPage = Number(query.get("perPage") || 100);
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(perPage) || perPage < 1 || perPage > 1000) invalid();
  if (collection === "users") {
    const ids = await participants(pb, revisionId, shareLink.createdBy);
    const filter = Array.from(ids, id => pb.filter("id = {:id}", { id })).join(" || ");
    const result = await pb.collection("users").getList(page, perPage, {
      filter: filter || "id = ''", sort: "id", fields: "id,name", requestKey: null,
    });
    return Response.json(result, { headers });
  }
  if (collection !== "comments" && collection !== "tasks" && collection !== "annotations") missing();
  const result = await pb.collection(collection).getList(page, perPage, {
    filter: pb.filter("revisionId = {:revisionId}", { revisionId }),
    sort: collection === "tasks" ? "-created,id" : collection === "comments" ? "created,id" : "id",
    fields: fields[collection], requestKey: null,
  });
  return Response.json(result, { headers });
}

async function related(pb: PocketBase, collection: string, id: unknown, revisionId: string) {
  if (typeof id !== "string" || !/^[a-zA-Z0-9_]{15}$/.test(id)) invalid();
  const record = await pb.collection(collection).getFirstListItem(
    pb.filter("id = {:id} && revisionId = {:revisionId}", { id, revisionId }), { requestKey: null },
  ).catch(error => { if (error.status === 404) missing(); throw error; });
  return record;
}

export async function action({ params, request }: ActionFunctionArgs) {
  const { serverPb: pb, shareLink } = await verifiedReview(request, params.id);
  const { revisionId } = shareLink;
  const name = shareLink.recipientEmail.split("@")[0];
  const { collection, recordId } = params;
  const options = { requestKey: null };
  if (!request.headers.get("content-type")?.startsWith("application/json")) invalid();
  const input = await request.json().catch(invalid);
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      (input.revisionId !== undefined && input.revisionId !== revisionId)) invalid();

  if (request.method === "PATCH" && collection === "tasks" && recordId) {
    if (!["open", "in_progress", "done"].includes(input.status)) invalid();
    await related(pb, "tasks", recordId, revisionId);
    const task = await pb.collection("tasks").update(recordId, { status: input.status }, options);
    return Response.json(task, { headers });
  }
  if (request.method !== "POST" || recordId) missing();
  const notify = async (userId: string, type: string, message: string) => {
    await pb.collection("notifications").create({ revisionId, userId, type, message, sourceUser: name, read: false }, options)
      .catch(() => console.warn("Could not deliver a shared review notification."));
  };
  if (collection === "comments") {
    const { text, timestamp, parentId, annotationId, imagePosition, modelViewpoint } = input;
    if (typeof text !== "string" || !text.trim() || (timestamp !== undefined && typeof timestamp !== "string") ||
        (imagePosition && !isImagePoint(imagePosition)) || (modelViewpoint && (!isModelViewpoint(modelViewpoint) ||
          (modelViewpoint.surfacePoint && !isModelSurfacePoint(modelViewpoint.surfacePoint))))) invalid();
    if (parentId) await related(pb, "comments", parentId, revisionId);
    if (annotationId) await related(pb, "annotations", annotationId, revisionId);
    let mentions: string[] = [];
    if (input.mentions) {
      try { mentions = typeof input.mentions === "string" ? JSON.parse(input.mentions) : input.mentions; } catch { invalid(); }
      const allowed = await participants(pb, revisionId, shareLink.createdBy);
      if (!Array.isArray(mentions) || !mentions.every(id => allowed.has(id))) invalid();
      mentions = [...new Set(mentions)];
    }
    const record = await pb.collection("comments").create({
      name, revisionId, text, timestamp, parentId, annotationId, imagePosition, modelViewpoint,
      mentions: mentions.length ? JSON.stringify(mentions) : undefined,
    }, options);
    await Promise.all(mentions.map(id => notify(id, "mention", `${name} mentioned you in a review comment.`)));
    return Response.json(record, { headers });
  }
  if (collection === "tasks") {
    const comment = await related(pb, "comments", input.commentId, revisionId);
    if (!(await participants(pb, revisionId, shareLink.createdBy)).has(input.assignedTo)) invalid();
    const task = await pb.collection("tasks").create({
      revisionId, commentId: comment.id, assignedTo: input.assignedTo, assignedBy: name,
      description: comment.text, status: "open",
    }, options);
    await notify(input.assignedTo, "task_assigned", `${name} assigned you a task: "${comment.text}"`);
    return Response.json(task, { headers });
  }
  if (collection === "annotations") {
    const paths = input.canvasData?.paths;
    if (input.canvasData?.kind !== "image" || !Array.isArray(paths) || !paths.length || paths.length > 50 ||
        !paths.every(path => Array.isArray(path) && path.length >= 2 && path.every(isImagePoint))) invalid();
    const revision = await pb.collection("assets_revision").getOne(revisionId, { ...options, fields: "mediaType" });
    if (revision.mediaType !== "image" && revision.mediaType !== "svg") invalid();
    const record = await pb.collection("annotations").create({ revisionId, createdBy: name, canvasData: { kind: "image", paths } }, options);
    return Response.json(record, { headers });
  }
  missing();
}
