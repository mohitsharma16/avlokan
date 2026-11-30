import type { ModelViewpoint } from "../types";

function coordinates(value: unknown, length: number): value is number[] {
  return Array.isArray(value) && value.length === length &&
    value.every(number => typeof number === "number" && Number.isFinite(number) && Math.abs(number) < 10000);
}

export function isModelViewpoint(value: unknown): value is ModelViewpoint {
  if (!value || typeof value !== "object") return false;
  const { position, target, orientation } = value as Partial<ModelViewpoint>;
  return coordinates(position, 3) && coordinates(target, 3) && coordinates(orientation, 4) &&
    Math.hypot(position[0] - target[0], position[1] - target[1], position[2] - target[2]) > 0.001 &&
    Math.abs(Math.hypot(...orientation) - 1) < 0.001;
}
