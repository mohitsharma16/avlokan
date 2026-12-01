import type { ActionFunctionArgs } from "react-router";
import { listVideoDrawings, writeVideoDrawing } from "../utils/videoDrawings";
import type { DrawingWrite } from "../utils/videoDrawings";
import {
  encodeBase64Url, findActiveInvitation, guestSessionKey, readVerifiedGuest,
} from "../utils/guestSession.server";

export async function action({ request, params }: ActionFunctionArgs) {
  const url = new URL(request.url);
  const invitation = await findActiveInvitation(params.id, url.searchParams.get("token"));
  if (!invitation) return new Response(null, { status: 403 });
  const { serverPb, shareLink } = invitation;
  const { revisionId } = shareLink;
  const guest = await readVerifiedGuest(request, shareLink);
  if (!guest) return new Response(null, { status: 403 });
  const formData = await request.formData();
  const value = formData.get("drawing");
  if (value === null) return Response.json(await listVideoDrawings(serverPb, revisionId));
  if (typeof value !== "string" || value.length > 1_000_000) return new Response(null, { status: 400 });
  let write: DrawingWrite;
  try {
    write = JSON.parse(value);
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!write || !["create", "update"].includes(write.operation) ||
    typeof write.id !== "string" || !/^[a-z0-9]{15}$/.test(write.id) ||
    typeof write.mutationId !== "string" || !/^[a-z0-9]{15}$/.test(write.mutationId) ||
    !Number.isSafeInteger(write.expectedVersion) || write.expectedVersion < 0 ||
    !Number.isFinite(write.timestamp) || write.timestamp < 0 ||
    !Number.isFinite(write.duration) || write.duration < 0 ||
    !Array.isArray(write.canvasData?.objects) || typeof write.deleted !== "boolean" ||
    (write.operation === "create" && (write.deleted || write.expectedVersion !== 0))) {
    return new Response(null, { status: 400 });
  }
  if (write.operation === "update") {
    const saved = await serverPb.collection("annotations").getOne(write.id, { requestKey: null }).catch(() => null);
    if (!saved || saved.revisionId !== revisionId || saved.canvasData?.kind === "image") {
      return Response.json({ conflict: null });
    }
  }
  const author = await crypto.subtle.sign("HMAC", await guestSessionKey(), new TextEncoder().encode(`drawing:${revisionId}:${guest.email}`));
  const result = await writeVideoDrawing(serverPb, revisionId, write, {
    authorId: `guest-${encodeBase64Url(new Uint8Array(author))}`,
    createdBy: guest.email.split("@")[0],
  });
  return Response.json(result);
}
