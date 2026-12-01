import type { LoaderFunctionArgs } from "react-router";
import PocketBase, { BaseAuthStore } from "pocketbase";
import { readCookie } from "../utils/guestSession.server";
import { revisionFile } from "../utils/revisionFile.server";

export async function loader({ request, params }: LoaderFunctionArgs) {
  const token = readCookie(request, "avlokan_media");
  if (!token || !params.id || (params.field !== "video" && params.field !== "thumbnail")) {
    return new Response(null, { status: 403, headers: { "Cache-Control": "private, no-store" } });
  }
  const pb = new PocketBase(import.meta.env.VITE_POCKETBASE_URL, new BaseAuthStore());
  pb.authStore.save(token, null);
  return revisionFile(pb, request, params.id, params.field);
}
