import type { Annotation, ImagePoint } from "../types";

export function isImagePoint(value: unknown): value is ImagePoint {
  if (!value || typeof value !== "object" || !("x" in value) || !("y" in value)) return false;
  return [value.x, value.y].every(coordinate =>
    typeof coordinate === "number" && Number.isFinite(coordinate) && coordinate >= 0 && coordinate <= 1
  );
}

export function imageDrawingPaths(annotation: Annotation): ImagePoint[][] {
  const data = annotation.canvasData;
  if (data?.kind !== "image" || !Array.isArray(data.paths)) return [];
  return data.paths.filter((path: unknown) =>
    Array.isArray(path) && path.length >= 2 && path.every(isImagePoint)
  );
}

export function pointOnImage(rect: Pick<DOMRect, "left" | "top" | "width" | "height">, x: number, y: number): ImagePoint {
  return {
    x: Math.max(0, Math.min(1, (x - rect.left) / rect.width)),
    y: Math.max(0, Math.min(1, (y - rect.top) / rect.height)),
  };
}
