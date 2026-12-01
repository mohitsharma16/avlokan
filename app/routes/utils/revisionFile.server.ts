import type PocketBase from "pocketbase";

export async function revisionFile(pb: PocketBase, request: Request, id: string, field: "video" | "thumbnail") {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:",
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
  });
  const revision = await pb.collection("assets_revision").getOne(id, { fields: `id,collectionId,${field}`, requestKey: null })
    .catch(error => { if ([401, 403, 404].includes(error.status)) return null; throw error; });
  if (!revision?.[field]) return new Response(null, { status: 404, headers });
  const token = await pb.files.getToken({ requestKey: null });
  const range = request.headers.get("Range");
  const upstream = await fetch(pb.files.getURL(revision, revision[field], { token }), {
    headers: range ? { Range: range, "Accept-Encoding": "identity" } : { "Accept-Encoding": "identity" },
    method: request.method === "HEAD" ? "HEAD" : "GET", signal: request.signal, redirect: "error",
  });
  for (const key of ["Content-Type", "Content-Length", "Content-Range", "Accept-Ranges"]) {
    const value = upstream.headers.get(key);
    if (value) headers.set(key, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}
