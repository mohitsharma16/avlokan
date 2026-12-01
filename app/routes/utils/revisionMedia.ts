import type PocketBase from "pocketbase";
import type { MediaType, Revision } from "../types";

const formats: { label: string; mediaType: MediaType; extensions: string[]; mimes: string[] }[] = [
  { label: "MP4", mediaType: "video", extensions: ["mp4"], mimes: ["video/mp4"] },
  { label: "MOV", mediaType: "video", extensions: ["mov", "qt"], mimes: ["video/quicktime"] },
  { label: "MKV", mediaType: "video", extensions: ["mkv"], mimes: ["video/x-matroska", "video/matroska"] },
  { label: "PNG", mediaType: "image", extensions: ["png"], mimes: ["image/png"] },
  { label: "JPEG", mediaType: "image", extensions: ["jpg", "jpeg"], mimes: ["image/jpeg"] },
  { label: "WebP", mediaType: "image", extensions: ["webp"], mimes: ["image/webp"] },
  { label: "SVG", mediaType: "svg", extensions: ["svg"], mimes: ["image/svg+xml"] },
  { label: "MP3", mediaType: "audio", extensions: ["mp3"], mimes: ["audio/mpeg", "audio/mp3", "audio/x-mp3"] },
  { label: "WAV", mediaType: "audio", extensions: ["wav"], mimes: ["audio/wav", "audio/wave", "audio/x-wav", "audio/vnd.wave"] },
  { label: "GLB", mediaType: "model", extensions: ["glb"], mimes: ["model/gltf-binary"] },
];

export const revisionFileAccept = formats.flatMap(format => [
  ...format.extensions.map(extension => "." + extension),
  ...format.mimes,
]).join(",");
export const revisionFormatList = formats.map(format => format.label).join(", ");

export function revisionFormatsFor(...types: MediaType[]) {
  return formats.filter(format => types.includes(format.mediaType)).map(format => format.label).join(" · ");
}

export function isStillImage(type: MediaType) {
  return type === "image" || type === "svg";
}

export function revisionFileFormat(file: Pick<File, "name" | "type">) {
  const extension = file.name.toLowerCase().split(".").pop();
  const mime = file.type.toLowerCase();
  return formats.find(format => extension && format.extensions.includes(extension) &&
    (!mime || mime === "application/octet-stream" || format.mimes.includes(mime)));
}

export function workspaceMediaUrl(id: string, field: "video" | "thumbnail") {
  return `/workspace-media/${encodeURIComponent(id)}/${field}`;
}

export function revisionMedia(_pb: PocketBase, revision: Revision) {
  return {
    type: revision.mediaType || "video",
    url: revision.video ? revision.sharedMediaUrl ?? workspaceMediaUrl(revision.id, "video") : "",
  } as const;
}
