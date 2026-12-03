import { lazy, Suspense } from "react";
import type { ModelSurfacePoint, ModelViewpoint } from "../../types";

export interface ViewpointControls {
  capture: () => ModelViewpoint;
  restore: (viewpoint: ModelViewpoint) => void;
}

export interface ModelSurfacePin {
  id: string;
  point: ModelSurfacePoint;
  number?: number;
  label: string;
  selected?: boolean;
}

export interface ModelViewportProps {
  src: string;
  title: string;
  showcase?: boolean;
  onReady?: (controls: ViewpointControls | null) => void;
  pins?: readonly ModelSurfacePin[];
  placingPin?: boolean;
  onPlacePin?: (point: ModelSurfacePoint, viewpoint: ModelViewpoint) => void;
  onCancelPin?: () => void;
  onSelectPin?: (id: string) => void;
}

const ModelViewport = lazy(() => import("./ModelViewport"));

export function ModelPreview(props: ModelViewportProps) {
  return (
    <Suspense fallback={<p role="status" className={props.showcase ? "av-media-model-status" : "p-4"}>Loading 3D preview…</p>}>
      <ModelViewport key={props.src} {...props} />
    </Suspense>
  );
}
