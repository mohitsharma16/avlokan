import { Mesh, Raycaster, Vector2, Vector3 } from "three";
import type { Intersection, Object3D, PerspectiveCamera } from "three";
import type { ModelSurfacePoint } from "../../types";
import type { ModelSurfacePin } from "./ModelPreview";

const SURFACE_EPSILON = 0.001;

export function createSurfacePicker(modelFrame: Object3D, camera: PerspectiveCamera) {
  const meshes: Mesh[] = [];
  modelFrame.traverseVisible(object => {
    if (object instanceof Mesh) meshes.push(object);
  });
  const ray = new Raycaster();
  const screen = new Vector2();
  const localPoint = new Vector3();
  const projected = new Vector3();
  const intersections: Intersection[] = [];

  function hitFromScreen(x: number, y: number, maxDistance = camera.far) {
    ray.near = camera.near;
    ray.far = Math.min(camera.far, maxDistance);
    if (ray.far <= ray.near) return undefined;

    ray.setFromCamera(screen.set(x, y), camera);
    intersections.length = 0;
    ray.intersectObjects(meshes, false, intersections);
    return intersections[0];
  }

  function pick(x: number, y: number): ModelSurfacePoint | null {
    const visibleSurface = hitFromScreen(x, y);
    if (!visibleSurface) return null;
    return modelFrame.worldToLocal(localPoint.copy(visibleSurface.point)).toArray();
  }

  function project(pins: readonly ModelSurfacePin[]) {
    return pins.flatMap(pin => {
      const world = modelFrame.localToWorld(localPoint.fromArray(pin.point));
      const { x, y, z } = projected.copy(world).project(camera);
      if (![x, y, z].every(value => Number.isFinite(value) && Math.abs(value) <= 1)) return [];

      const distance = camera.position.distanceTo(world);
      // Stop before the pinned surface itself so only intervening geometry hides the marker.
      if (hitFromScreen(x, y, distance - SURFACE_EPSILON)) return [];
      return [{ ...pin, left: (x + 1) * 50, top: (1 - y) * 50 }];
    });
  }

  return { pick, project };
}
