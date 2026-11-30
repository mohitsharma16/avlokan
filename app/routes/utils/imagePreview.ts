export function svgViewBoxRatio(source: string): number | undefined {
  const document = new DOMParser().parseFromString(source, "image/svg+xml");
  const root = document.documentElement;
  if (document.doctype || root.localName !== "svg" || root.namespaceURI !== "http://www.w3.org/2000/svg" ||
      document.querySelector("parsererror")) {
    throw new Error("This SVG could not be read. Export a valid SVG with its SVG namespace and try again.");
  }

  const width = root.getAttribute("width");
  const height = root.getAttribute("height");
  if (width && height && !width.includes("%") && !height.includes("%")) return undefined;
  const [, , viewWidth, viewHeight] = (root.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
  if (viewWidth > 0 && viewHeight > 0) {
    const ratio = viewWidth / viewHeight;
    if (Number.isFinite(ratio) && ratio > 0) return ratio;
  }
  return undefined;
}

export async function validateStillImage(file: File, svg: boolean) {
  if (svg && file.size > 5 * 1024 * 1024) {
    throw new Error("Export an SVG under 5 MB and try again.");
  }
  if (svg) svgViewBoxRatio(await file.text());
  const blob = svg ? file.slice(0, file.size, "image/svg+xml") : file;
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error("Missing image dimensions.");
  } catch {
    throw new Error(svg
      ? "This SVG could not be rendered. Check its dimensions or viewBox and export it again."
      : "This image could not be opened. Export a valid PNG, JPEG or WebP and try again.");
  } finally {
    URL.revokeObjectURL(url);
  }
}
