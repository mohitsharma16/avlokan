import { lazy, Suspense } from "react";
import type { ModelViewpoint } from "../../types";

export interface ViewpointControls {
  capture: () => ModelViewpoint;
  restore: (viewpoint: ModelViewpoint) => void;
}

export interface ModelViewportProps {
  src: string;
  title: string;
  onReady?: (controls: ViewpointControls | null) => void;
}

const ModelViewport = lazy(() => import("./ModelViewport"));

export function ModelPreview(props: ModelViewportProps) {
  return (
    <Suspense fallback={<p role="status" className="p-4">Loading 3D preview…</p>}>
      <ModelViewport key={props.src} {...props} />
    </Suspense>
  );
}
