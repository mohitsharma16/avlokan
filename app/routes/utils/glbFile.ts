const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const HEADER_BYTES = 20;
const MAX_JSON_BYTES = 4 * 1024 * 1024;

const supportedExtensions = new Set([
  "KHR_lights_punctual", "KHR_materials_anisotropy", "KHR_materials_clearcoat",
  "KHR_materials_dispersion", "KHR_materials_emissive_strength", "KHR_materials_ior",
  "KHR_materials_iridescence", "KHR_materials_sheen", "KHR_materials_specular",
  "KHR_materials_transmission", "KHR_materials_unlit", "KHR_materials_volume",
  "KHR_mesh_quantization", "KHR_meshopt_compression", "KHR_texture_transform",
  "EXT_materials_bump", "EXT_meshopt_compression", "EXT_mesh_gpu_instancing",
  "EXT_texture_avif", "EXT_texture_webp",
]);
const embeddedImages = new Set(["image/png", "image/jpeg", "image/webp", "image/avif"]);
const invalidFile = "This is not a valid GLB 2.0 file. Export the model as GLB and try again.";
export const modelLoadError = "This model couldn’t be rendered. Export a self-contained GLB with compatible geometry and textures.";

export function modelDataUri(uri: string) {
  return /^data:(?:application\/(?:octet-stream|gltf-buffer)|image\/(?:png|jpeg|webp|avif));base64,/i.test(uri);
}

function jsonSize(header: ArrayBuffer, size: number) {
  if (header.byteLength < HEADER_BYTES) throw new Error(invalidFile);
  const view = new DataView(header);
  if (view.getUint32(0, true) !== GLB_MAGIC || view.getUint32(4, true) !== 2 ||
      view.getUint32(8, true) !== size || view.getUint32(16, true) !== JSON_CHUNK) {
    throw new Error(invalidFile);
  }
  const length = view.getUint32(12, true);
  if (!length || length % 4 || length > size - HEADER_BYTES) throw new Error(invalidFile);
  if (length > MAX_JSON_BYTES) throw new Error("The model description is too large. Simplify the scene and export a new GLB.");
  return length;
}

function inspectJson(chunk: ArrayBuffer | Uint8Array) {
  let json: {
    asset?: { version?: string; minVersion?: string };
    buffers?: { uri?: string }[];
    images?: { uri?: string; mimeType?: string }[];
    extensionsUsed?: string[];
    extensionsRequired?: string[];
  };
  try {
    json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(chunk));
    if (json?.asset?.version !== "2.0" || (json.asset.minVersion && json.asset.minVersion !== "2.0") ||
        [json.buffers, json.images, json.extensionsUsed, json.extensionsRequired].some(value =>
          value !== undefined && !Array.isArray(value))) throw new Error();
  } catch {
    throw new Error(invalidFile);
  }
  if (json.extensionsUsed?.some(name => name === "KHR_draco_mesh_compression" || name === "KHR_texture_basisu")) {
    throw new Error("Export the GLB with Draco mesh compression and Basis/KTX2 textures disabled.");
  }
  const unsupported = json.extensionsRequired?.find(name => !supportedExtensions.has(name));
  if (unsupported) throw new Error("This GLB needs an unsupported extension. Re-export it with optional extensions disabled.");

  const isExternal = (item: { uri?: string } | null) =>
    !item || (item.uri !== undefined && (typeof item.uri !== "string" || !modelDataUri(item.uri)));
  if (json.buffers?.some(isExternal) || json.images?.some(isExternal)) {
    throw new Error("This GLB refers to an external resource. Embed the buffers and textures when exporting it.");
  }
  if (json.images?.some(image => image.mimeType && !embeddedImages.has(image.mimeType))) {
    throw new Error("Use embedded PNG, JPEG, WebP or AVIF textures and export the GLB again.");
  }
}

export async function validateGlbFile(file: Blob) {
  const length = jsonSize(await file.slice(0, HEADER_BYTES).arrayBuffer(), file.size);
  inspectJson(await file.slice(HEADER_BYTES, HEADER_BYTES + length).arrayBuffer());
}

export function validateGlbBytes(bytes: ArrayBuffer) {
  const length = jsonSize(bytes, bytes.byteLength);
  inspectJson(new Uint8Array(bytes, HEADER_BYTES, length));
}
