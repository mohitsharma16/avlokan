import { useEffect, useRef, useState } from "react";
import {
  Box3, DirectionalLight, Group, HemisphereLight, Line, LoadingManager, Mesh, PerspectiveCamera, Points,
  Scene, Sphere, Spherical, Texture, Vector3, WebGLRenderer,
} from "three";
import type { BufferGeometry, Material, Object3D } from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import type { ModelViewportProps, ViewpointControls } from "./ModelPreview";
import { modelDataUri, modelLoadError, validateGlbBytes } from "../../utils/glbFile";

interface CameraActions extends ViewpointControls {
  orbit: (horizontal: number, vertical: number) => void;
  zoom: (scale: number) => void;
  reset: () => void;
}

function disposeModel(root: Object3D) {
  const materials = new Set<Material>();
  const geometries = new Set<BufferGeometry>();
  const textures = new Set<Texture>();
  const bitmaps = new Set<ImageBitmap>();
  root.traverse(object => {
    if (!(object instanceof Mesh || object instanceof Line || object instanceof Points)) return;
    geometries.add(object.geometry);
    const list = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of list) materials.add(material);
  });
  for (const material of materials) {
    for (const value of Object.values(material)) if (value instanceof Texture) textures.add(value);
    material.dispose();
  }
  for (const texture of textures) {
    if (typeof ImageBitmap !== "undefined" && texture.image instanceof ImageBitmap) bitmaps.add(texture.image);
    texture.dispose();
  }
  for (const bitmap of bitmaps) bitmap.close();
  for (const geometry of geometries) geometry.dispose();
}

export default function ModelViewport({ src, title, onReady }: ModelViewportProps) {
  const container = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [actions, setActions] = useState<CameraActions | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const element = container.current;
    const surface = canvas.current;
    if (!element || !surface || !src) return;
    const controller = new AbortController();

    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ canvas: surface, antialias: true, powerPreference: "low-power" });
    } catch {
      setError("This browser couldn’t start the 3D preview. Try a browser or device with WebGL 2 enabled.");
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x18181d);

    const scene = new Scene();
    const camera = new PerspectiveCamera(42, 1, 0.005, 300);
    const controls = new OrbitControls(camera, surface);
    controls.minDistance = 0.08;
    controls.maxDistance = 90;
    controls.enabled = false;

    const frame = new Group();
    scene.add(frame, new HemisphereLight(0xf5f8ff, 0x8c8795, 2.3));
    const keyLight = new DirectionalLight(0xffffff, 3);
    keyLight.position.set(3, 4, 5);
    const fillLight = new DirectionalLight(0xd0e0ff, 1.2);
    fillLight.position.set(-4, 1, -3);
    scene.add(keyLight, fillLight);

    const render = () => renderer.render(scene, camera);
    const resize = () => {
      const { clientWidth, clientHeight } = element;
      if (!clientWidth || !clientHeight) return;
      camera.aspect = clientWidth / clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(clientWidth, clientHeight, false);
      render();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    controls.addEventListener("change", render);

    const reset = () => {
      const halfFov = camera.fov * Math.PI / 360;
      const horizontal = Math.atan(Math.tan(halfFov) * camera.aspect);
      const distance = 1.2 / Math.sin(Math.min(halfFov, horizontal));
      controls.target.set(0, 0, 0);
      camera.position.set(1, 0.65, 1.1).setLength(distance);
      controls.update();
      render();
    };
    const contextLost = () => {
      controller.abort();
      setActions(null);
      onReady?.(null);
      setError("The 3D preview lost its graphics connection. Reopen the review to try again.");
    };
    surface.addEventListener("webglcontextlost", contextLost);

    async function load() {
      let bytes: ArrayBuffer;
      try {
        const response = await fetch(src, { signal: controller.signal });
        if (!response.ok) throw new Error();
        bytes = await response.arrayBuffer();
      } catch {
        throw new Error("Couldn’t load this GLB. Check your connection and reopen the review.");
      }
      if (controller.signal.aborted) return;
      validateGlbBytes(bytes);

      const manager = new LoadingManager();
      manager.setURLModifier(url => {
        if (url.startsWith("blob:") || modelDataUri(url)) return url;
        throw new Error("External model resources are unsupported.");
      });
      let resourceFailed = false;
      manager.onError = () => { resourceFailed = true; };
      const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
      const model = await loader.parseAsync(bytes, "").catch(() => { throw new Error(modelLoadError); });
      if (controller.signal.aborted || resourceFailed) {
        disposeModel(model.scene);
        if (resourceFailed) throw new Error(modelLoadError);
        return;
      }
      const bounds = new Box3().setFromObject(model.scene).getBoundingSphere(new Sphere());
      if (!(bounds.radius > 0 && Number.isFinite(1 / bounds.radius))) {
        disposeModel(model.scene);
        throw new Error("This GLB has no visible geometry. Export a scene that contains a model.");
      }
      const scale = 1 / bounds.radius;
      frame.scale.setScalar(scale);
      frame.position.copy(bounds.center).multiplyScalar(-scale);
      frame.add(model.scene);
      controls.enabled = true;
      reset();

      const cameraActions: CameraActions = {
        reset,
        capture: () => ({
          position: camera.position.toArray(),
          target: controls.target.toArray(),
          orientation: camera.quaternion.toArray(),
        }),
        restore: viewpoint => {
          controls.target.fromArray(viewpoint.target);
          camera.position.fromArray(viewpoint.position);
          controls.update();
          camera.quaternion.fromArray(viewpoint.orientation);
          render();
        },
        orbit: (horizontal, vertical) => {
          const polar = new Spherical().setFromVector3(camera.position.clone().sub(controls.target));
          polar.theta += horizontal;
          polar.phi += vertical;
          polar.makeSafe();
          camera.position.copy(new Vector3().setFromSpherical(polar)).add(controls.target);
          controls.update();
        },
        zoom: factor => {
          const offset = camera.position.clone().sub(controls.target);
          const next = Math.min(controls.maxDistance, Math.max(controls.minDistance, offset.length() * factor));
          camera.position.copy(offset.setLength(next)).add(controls.target);
          controls.update();
        },
      };
      setActions(cameraActions);
      onReady?.(cameraActions);
    }

    load().catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : modelLoadError);
    });

    return () => {
      controller.abort();
      onReady?.(null);
      observer.disconnect();
      surface.removeEventListener("webglcontextlost", contextLost);
      controls.removeEventListener("change", render);
      controls.dispose();
      disposeModel(frame);
      renderer.dispose();
    };
  }, [onReady, src]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div ref={container} className="relative min-h-72 flex-1 overflow-hidden rounded-md border border-(--color-border) bg-(--color-bg-tertiary)">
        <canvas ref={canvas} aria-label={`${title} 3D preview`} className="absolute inset-0 block h-full w-full" />
        {(error || !src) ? (
          <p role="alert" className="absolute inset-0 m-0 grid place-items-center bg-(--color-bg-secondary) p-4 text-center text-sm">
            {error || "This revision has no GLB file."}
          </p>
        ) : !actions && (
          <p role="status" className="absolute inset-0 m-0 grid place-items-center bg-(--color-bg-secondary) p-4 text-sm">Loading 3D model…</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="3D camera controls">
        <button type="button" className="av-btn av-btn-secondary av-btn-sm" disabled={!actions} aria-label="Orbit left"
          onClick={() => actions?.orbit(-Math.PI / 12, 0)}>←</button>
        <button type="button" className="av-btn av-btn-secondary av-btn-sm" disabled={!actions} aria-label="Orbit right"
          onClick={() => actions?.orbit(Math.PI / 12, 0)}>→</button>
        <button type="button" className="av-btn av-btn-secondary av-btn-sm" disabled={!actions} aria-label="Orbit up"
          onClick={() => actions?.orbit(0, -Math.PI / 12)}>↑</button>
        <button type="button" className="av-btn av-btn-secondary av-btn-sm" disabled={!actions} aria-label="Orbit down"
          onClick={() => actions?.orbit(0, Math.PI / 12)}>↓</button>
        <button type="button" className="av-btn av-btn-secondary av-btn-sm" disabled={!actions} aria-label="Zoom in"
          onClick={() => actions?.zoom(0.8)}>+</button>
        <button type="button" className="av-btn av-btn-secondary av-btn-sm" disabled={!actions} aria-label="Zoom out"
          onClick={() => actions?.zoom(1.25)}>−</button>
        <button type="button" className="av-btn av-btn-secondary av-btn-sm" disabled={!actions}
          onClick={() => actions?.reset()}>Reset view</button>
      </div>
      <p className="m-0 text-xs text-(--color-text-secondary)">Drag to orbit, scroll to zoom, or right-drag to move the target.</p>
    </div>
  );
}
