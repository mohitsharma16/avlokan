import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent, ReactNode } from "react";
import type { ImagePoint } from "../../types";
import { pointOnImage } from "../../utils/imageFeedback";
import { svgViewBoxRatio } from "../../utils/imagePreview";

const CENTER = { x: 0, y: 0 };
type Mode = "pan" | "pin" | "draw";
type Focus = { point: ImagePoint };
type Gesture = { id: number; x: number; y: number; pan: ImagePoint; mode: Mode; path: ImagePoint[] };

interface ImageSurfaceProps {
  src: string;
  svg: boolean;
  title: string;
  mode?: Mode;
  focus?: Focus | null;
  onPin?: (point: ImagePoint) => void;
  onStroke?: (path: ImagePoint[]) => void;
  children?: (zoom: number) => ReactNode;
}

export function ImagePaths({ paths, selected = false }: { paths: ImagePoint[][]; selected?: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 1 1" preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" fill="none">
      {paths.map((path, index) => {
        const points = path.map(({ x, y }) => `${x},${y}`).join(" ");
        return (
          <g key={index} strokeLinecap="round" strokeLinejoin="round">
            <polyline points={points} stroke="#171717" strokeWidth={selected ? 8 : 5} vectorEffect="non-scaling-stroke" />
            <polyline points={points} stroke={selected ? "white" : "#ff6b4a"} strokeWidth={selected ? 4 : 3}
              strokeDasharray={selected ? "5 3" : undefined} vectorEffect="non-scaling-stroke" />
          </g>
        );
      })}
    </svg>
  );
}

export function ImageSurface({ src, svg, title, mode = "pan", focus, onPin, onStroke, children }: ImageSurfaceProps) {
  const viewport = useRef<HTMLDivElement>(null);
  const imageBounds = useRef<HTMLDivElement>(null);
  const imageElement = useRef<HTMLImageElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [naturalRatio, setNaturalRatio] = useState<number>();
  const [svgRatio, setSvgRatio] = useState<number>();
  const [loadedSvg, setLoadedSvg] = useState(false);
  const [error, setError] = useState("");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState(CENTER);
  const [livePath, setLivePath] = useState<ImagePoint[]>([]);

  const readImageSize = useCallback((image: HTMLImageElement) => {
    if (image.naturalWidth && image.naturalHeight) {
      setNaturalRatio(image.naturalWidth / image.naturalHeight);
    } else {
      setError(svg ? "This SVG could not be rendered. Check the file and upload a new revision."
        : "This image could not be opened. Reopen the review or upload a valid image.");
    }
  }, [svg]);

  useEffect(() => {
    // A cached image can finish loading before the shared review hydrates.
    if (imageElement.current?.complete) readImageSize(imageElement.current);
  }, [src, loadedSvg, readImageSize]);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      setViewportSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!svg || !src) return;
    const controller = new AbortController();
    fetch(src, { signal: controller.signal }).then(response => {
      if (!response.ok) throw new Error("Could not load this SVG. Check your connection and reopen the review.");
      return response.text();
    }).then(source => {
      if (controller.signal.aborted) return;
      setSvgRatio(svgViewBoxRatio(source));
      setLoadedSvg(true);
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "This SVG could not be loaded.");
    });
    return () => controller.abort();
  }, [src, svg]);

  const ratio = svgRatio ?? naturalRatio;
  const width = ratio ? Math.min(viewportSize.width, viewportSize.height * ratio) : 0;
  const height = ratio ? width / ratio : 0;
  const offset = {
    x: Math.max(0, (width * zoom - viewportSize.width) / 2),
    y: Math.max(0, (height * zoom - viewportSize.height) / 2),
  };
  const visiblePan = {
    x: Math.max(-offset.x, Math.min(pan.x, offset.x)),
    y: Math.max(-offset.y, Math.min(pan.y, offset.y)),
  };

  useEffect(() => {
    if (focus) {
      setPan({ x: (0.5 - focus.point.x) * width * zoom, y: (0.5 - focus.point.y) * height * zoom });
    }
    // Recenter when the reviewer explicitly selects feedback.
  }, [focus]);

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary || (event.target as Element).closest("button")) return;
    if (mode === "pan" && zoom === 1) return;
    const bounds = imageBounds.current?.getBoundingClientRect();
    if (!bounds?.width || !bounds.height) return;
    const inImage = event.clientX >= bounds.left && event.clientX <= bounds.right &&
      event.clientY >= bounds.top && event.clientY <= bounds.bottom;
    if (mode !== "pan" && !inImage) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const path = mode === "draw" ? [pointOnImage(bounds, event.clientX, event.clientY)] : [];
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, pan: visiblePan, mode, path };
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const active = gesture.current;
    if (!active || active.id !== event.pointerId) return;
    if (active.mode === "pan") {
      setPan({ x: active.pan.x + event.clientX - active.x, y: active.pan.y + event.clientY - active.y });
    } else if (active.mode === "draw" && imageBounds.current) {
      const point = pointOnImage(imageBounds.current.getBoundingClientRect(), event.clientX, event.clientY);
      const last = active.path[active.path.length - 1];
      if (active.path.length < 4000 && Math.hypot(point.x - last.x, point.y - last.y) >= 0.001) {
        active.path.push(point);
        setLivePath([...active.path]);
      }
    }
  }

  function finish(event: PointerEvent<HTMLDivElement>, canceled = false) {
    const active = gesture.current;
    if (!active || active.id !== event.pointerId) return;
    gesture.current = null;
    setLivePath([]);
    if (canceled) return;
    if (active.mode === "draw" && imageBounds.current) {
      const end = pointOnImage(imageBounds.current.getBoundingClientRect(), event.clientX, event.clientY);
      const last = active.path[active.path.length - 1];
      if (Math.hypot(end.x - last.x, end.y - last.y) >= 0.001) active.path.push(end);
      if (active.path.length > 1) onStroke?.(active.path);
    }
    if (active.mode === "pin" && imageBounds.current &&
        Math.hypot(event.clientX - active.x, event.clientY - active.y) < 8) {
      onPin?.(pointOnImage(imageBounds.current.getBoundingClientRect(), event.clientX, event.clientY));
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col border border-(--color-border) bg-(--color-bg-secondary)">
      <div ref={viewport} className="relative min-h-52 flex-1 overflow-hidden bg-black"
        role="group" aria-label={`${title} image preview`} tabIndex={0}
        style={{ touchAction: mode === "pan" && zoom === 1 ? "auto" : "none",
          cursor: mode === "pan" ? (zoom > 1 ? "grab" : "default") : "crosshair" }}
        onPointerDown={begin} onPointerMove={move} onPointerUp={finish}
        onPointerCancel={event => finish(event, true)} onLostPointerCapture={event => finish(event, true)}
        onKeyDown={event => {
          if (event.target !== event.currentTarget) return;
          const bounds = imageBounds.current?.getBoundingClientRect();
          const view = viewport.current?.getBoundingClientRect();
          if (mode === "pin" && bounds?.width && view && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            onPin?.(pointOnImage(bounds, view.left + view.width / 2, view.top + view.height / 2));
          } else if (mode === "pan" && zoom > 1 && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
            event.preventDefault();
            const x = event.key === "ArrowLeft" ? 40 : event.key === "ArrowRight" ? -40 : 0;
            const y = event.key === "ArrowUp" ? 40 : event.key === "ArrowDown" ? -40 : 0;
            setPan({ x: visiblePan.x + x, y: visiblePan.y + y });
          }
        }}>
        {!src || error ? (
          <p role="alert" className="absolute inset-0 grid place-items-center px-6 text-center text-sm text-white">
            {error || "This revision has no image file."}
          </p>
        ) : (
          <div ref={imageBounds} className="absolute left-1/2 top-1/2"
            style={{ width, height, transform: `translate(calc(-50% + ${visiblePan.x}px), calc(-50% + ${visiblePan.y}px)) scale(${zoom})` }}>
            {(!svg || loadedSvg) && (
              <img ref={imageElement} src={src} alt={title} draggable={false} className="pointer-events-none block h-full w-full"
                onLoad={event => readImageSize(event.currentTarget)}
                onError={event => readImageSize(event.currentTarget)} />
            )}
            {width > 0 && height > 0 && (
              <>
                {children?.(zoom)}
                {livePath.length > 1 && <ImagePaths paths={[livePath]} />}
              </>
            )}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2 p-2" role="group" aria-label="Image zoom">
        <button type="button" className="av-btn av-btn-secondary av-btn-sm" aria-label="Zoom out"
          disabled={zoom <= 1 || !ratio || Boolean(error)} onClick={() => setZoom(value => Math.max(1, value / 1.5))}>−</button>
        <output className="av-mono min-w-12 text-center text-xs">{Math.round(zoom * 100)}%</output>
        <button type="button" className="av-btn av-btn-secondary av-btn-sm" aria-label="Zoom in"
          disabled={zoom >= 6 || !ratio || Boolean(error)} onClick={() => setZoom(value => Math.min(6, value * 1.5))}>+</button>
        <button type="button" className="av-btn av-btn-secondary av-btn-sm" disabled={zoom === 1}
          onClick={() => { setZoom(1); setPan(CENTER); }}>Fit image</button>
      </div>
    </div>
  );
}
