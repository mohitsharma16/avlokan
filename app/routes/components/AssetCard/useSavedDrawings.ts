import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { Group, Rect, StaticCanvas, util } from "fabric";
import type { Canvas, FabricObject } from "fabric";
import type { Annotation } from "../../types";
import { videoDrawingViewport } from "../../utils/frameAnnotation";

export function drawingInVideoSpace(drawing: Annotation | null) {
    return !drawing || drawing.canvasData?.space === "video";
}

export function useSavedDrawings({
    enabled, revisionId, videoRef, containerRef, savedCanvasRef, draftCanvas, videoSpace, visible, selectedId,
}: {
    enabled: boolean;
    revisionId: string;
    videoRef: RefObject<HTMLVideoElement | null>;
    containerRef: RefObject<HTMLDivElement | null>;
    savedCanvasRef: RefObject<HTMLCanvasElement | null>;
    draftCanvas: RefObject<Canvas | null>;
    videoSpace: boolean;
    visible: Annotation[];
    selectedId?: string;
}) {
    const canvas = useRef<StaticCanvas | null>(null);
    const groups = useRef<{ drawing: Annotation; group: Group; left: number; top: number }[]>([]);
    const [bounds, setBounds] = useState<ReturnType<Group["getBoundingRect"]>[]>([]);
    const [layout, setLayout] = useState({ width: 0, height: 0, videoWidth: 0, videoHeight: 0 });
    const { width, height, videoWidth, videoHeight } = layout;

    useEffect(() => {
        const video = videoRef.current;
        const container = containerRef.current;
        const element = savedCanvasRef.current;
        if (!enabled || !element || !video || !container) return;
        const layer = new StaticCanvas(element);
        canvas.current = layer;
        const measure = () => {
            const next = {
                width: container.clientWidth, height: container.clientHeight,
                videoWidth: video.videoWidth, videoHeight: video.videoHeight,
            };
            setLayout(previous => previous.width === next.width && previous.height === next.height &&
                previous.videoWidth === next.videoWidth && previous.videoHeight === next.videoHeight ? previous : next);
        };
        const observer = new ResizeObserver(measure);
        observer.observe(container);
        video.addEventListener("loadedmetadata", measure);
        measure();
        return () => {
            observer.disconnect();
            video.removeEventListener("loadedmetadata", measure);
            canvas.current = null;
            groups.current = [];
            void layer.dispose();
        };
    }, [enabled, revisionId, videoRef, containerRef, savedCanvasRef]);

    const visibleRef = useRef(visible);
    visibleRef.current = visible;
    const key = JSON.stringify(visible.map(drawing => [drawing.id, drawing.editVersion]));
    const [rendered, setRendered] = useState(0);
    useEffect(() => {
        const layer = canvas.current;
        if (!layer) return;
        const controller = new AbortController();
        const options = { signal: controller.signal };
        void Promise.all(visibleRef.current.map(async drawing => {
            try {
                const objects = await util.enlivenObjects<FabricObject>(drawing.canvasData?.objects ?? [], options);
                if (!objects.length) return [];
                const group = new Group(objects);
                return [{ drawing, group, left: group.left, top: group.top }];
            } catch (error) {
                if (!options.signal.aborted) console.error("Could not render drawing", drawing.id, error);
                return [];
            }
        })).then(results => {
            if (options.signal.aborted) return;
            layer.remove(...layer.getObjects());
            groups.current = results.flat();
            layer.add(...groups.current.map(item => item.group));
            setRendered(count => count + 1);
        });
        return () => controller.abort();
    }, [enabled, revisionId, key]);

    useEffect(() => {
        const layer = canvas.current;
        const draft = draftCanvas.current;
        if (!layer || !draft || !width || !height) return;
        const size = { width, height };
        const viewport = videoWidth && videoHeight
            ? videoDrawingViewport(width, height, videoWidth, videoHeight)
            : { left: 0, top: 0, scale: 1 };
        if (layer.width !== width || layer.height !== height) layer.setDimensions(size);
        if (draft.width !== width || draft.height !== height) draft.setDimensions(size);
        const transform: Canvas["viewportTransform"] = videoSpace
            ? [viewport.scale, 0, 0, viewport.scale, viewport.left, viewport.top]
            : [1, 0, 0, 1, 0, 0];
        if (transform.some((value, index) => value !== draft.viewportTransform[index])) {
            draft.setViewportTransform(transform);
        }
        draft.wrapperEl.style.clipPath = videoSpace
            ? `inset(${viewport.top}px ${viewport.left}px)` : "";
        for (const { drawing, group, left, top } of groups.current) {
            if (drawingInVideoSpace(drawing)) {
                group.set({
                    left: viewport.left + left * viewport.scale,
                    top: viewport.top + top * viewport.scale,
                    scaleX: viewport.scale,
                    scaleY: viewport.scale,
                    visible: Boolean(videoWidth),
                    clipPath: new Rect({
                        left: viewport.left, top: viewport.top, width: width - viewport.left * 2,
                        height: height - viewport.top * 2, strokeWidth: 0, absolutePositioned: true,
                    }),
                });
                group.setCoords();
            }
        }
        layer.requestRenderAll();
        const selected = groups.current.find(item => item.drawing.id === selectedId)?.group;
        if (selected) setBounds([selected.getBoundingRect()]);
        else setBounds([]);
    }, [enabled, revisionId, draftCanvas, videoSpace, selectedId, width, height, videoWidth, videoHeight, rendered]);

    return bounds;
}
