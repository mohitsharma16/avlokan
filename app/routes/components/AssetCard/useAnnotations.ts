import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import type PocketBase from "pocketbase";
import { Canvas, Circle, Rect, Textbox, PencilBrush, Line, Triangle, Group } from "fabric";
import type { FabricObject } from "fabric";
import { drawingForAttachment, frameKey, videoDrawingViewport, visibleDrawings } from "../../utils/frameAnnotation";
import { drawingId } from "../../utils/videoDrawings";
import type { DrawingWrite } from "../../utils/videoDrawings";
import type { Annotation } from "../../types";
import { useDrawingRecords } from "./useDrawingRecords";
import { drawingInVideoSpace, useSavedDrawings } from "./useSavedDrawings";

export type AnnotationTool = 'select' | 'pen' | 'rectangle' | 'circle' | 'text' | 'arrow' | 'highlight';

interface UseAnnotationsProps {
    pb: PocketBase;
    revision: { id: string };
    videoRef: React.RefObject<HTMLVideoElement | null>;
    canvasRef: React.RefObject<HTMLCanvasElement | null>;
    savedCanvasRef: React.RefObject<HTMLCanvasElement | null>;
    containerRef: React.RefObject<HTMLDivElement | null>;
    showModal: boolean;
    selectedAnnotationId?: string;
    selectionVersion: number;
    guestUrl?: string;
}

type Draft = { base: Annotation | null; id: string; timestamp: number; videoSpace: boolean };

export function useAnnotations({
    pb, revision, videoRef, canvasRef, savedCanvasRef, containerRef, showModal, selectedAnnotationId, selectionVersion, guestUrl,
}: UseAnnotationsProps) {
    const fabricCanvasRef = useRef<Canvas | null>(null);
    const pendingLoad = useRef<AbortController | null>(null);
    const writing = useRef(false);
    const attempt = useRef<DrawingWrite | null>(null);
    const draft = useRef<Draft | null>(null);
    const context = useRef("");
    const drawingShapeRef = useRef<FabricObject | null>(null);
    const drawingOriginRef = useRef({ x: 0, y: 0 });
    const isDrawingRef = useRef(false);
    const undoStackRef = useRef<string[]>([]);
    const redoStackRef = useRef<string[]>([]);

    const [isAnnotating, setIsAnnotating] = useState(false);
    const [annotationTool, setAnnotationTool] = useState<AnnotationTool>('pen');
    const [brushColor, setBrushColor] = useState('#ff0000');
    const [brushSize, setBrushSize] = useState(3);
    const [annotationDuration, setAnnotationDuration] = useState(5);
    const [canUndo, setCanUndo] = useState(false);
    const [canRedo, setCanRedo] = useState(false);
    const [editor, setEditor] = useState<Draft | null>(null);
    const [loadingDraft, setLoadingDraft] = useState(false);
    const [saving, setSaving] = useState(false);
    const [needsRetry, setNeedsRetry] = useState(false);
    const [error, setError] = useState("");
    const [conflict, setConflict] = useState(false);
    const [lastSavedId, setLastSavedId] = useState<string>();
    const [clock, setClock] = useState({ playhead: 0, mediaTime: 0 });
    const { annotations, merge, write, loadError } = useDrawingRecords(pb, revision.id, showModal, guestUrl);

    const syncUndoRedoState = useCallback(() => {
        setCanUndo(undoStackRef.current.length > 0);
        setCanRedo(redoStackRef.current.length > 0);
    }, []);

    const pushUndoState = useCallback(() => {
        const canvas = fabricCanvasRef.current;
        if (!canvas || pendingLoad.current || attempt.current || writing.current) return;
        undoStackRef.current.push(JSON.stringify(canvas.toJSON()));
        redoStackRef.current = [];
        syncUndoRedoState();
    }, [syncUndoRedoState]);

    const loadCanvas = useCallback((data: string | object, onError: () => void) => {
        const canvas = fabricCanvasRef.current;
        if (!canvas) return;
        pendingLoad.current?.abort();
        const controller = new AbortController();
        pendingLoad.current = controller;
        setLoadingDraft(true);
        void canvas.loadFromJSON(data, undefined, { signal: controller.signal }).then(() => {
            if (!controller.signal.aborted) canvas.requestRenderAll();
        }).catch(() => {
            if (!controller.signal.aborted) onError();
        }).finally(() => {
            if (pendingLoad.current !== controller) return;
            pendingLoad.current = null;
            setLoadingDraft(false);
        });
    }, []);

    const restoreHistory = useCallback((from: string[], to: string[]) => {
        const canvas = fabricCanvasRef.current;
        if (!canvas || pendingLoad.current || attempt.current || writing.current || !from.length) return;
        const previous = from.pop()!;
        to.push(JSON.stringify(canvas.toJSON()));
        loadCanvas(previous, () => setError("Could not restore this drawing action."));
        syncUndoRedoState();
    }, [loadCanvas, syncUndoRedoState]);
    const undo = useCallback(() => restoreHistory(undoStackRef.current, redoStackRef.current), [restoreHistory]);
    const redo = useCallback(() => restoreHistory(redoStackRef.current, undoStackRef.current), [restoreHistory]);

    useEffect(() => {
        if (!showModal || !canvasRef.current) return;
        const canvas = new Canvas(canvasRef.current, { selection: false, preserveObjectStacking: true });
        fabricCanvasRef.current = canvas;
        canvas.freeDrawingBrush = new PencilBrush(canvas);
        canvas.on("before:path:created", pushUndoState);
        canvas.on("before:transform", pushUndoState);
        return () => {
            pendingLoad.current?.abort();
            pendingLoad.current = null;
            fabricCanvasRef.current = null;
            draft.current = null;
            attempt.current = null;
            context.current = "";
            drawingShapeRef.current = null;
            isDrawingRef.current = false;
            writing.current = false;
            setLastSavedId(undefined);
            setEditor(null);
            setIsAnnotating(false);
            setLoadingDraft(false);
            setSaving(false);
            setNeedsRetry(false);
            setConflict(false);
            setError("");
            void canvas.dispose();
        };
    }, [showModal, revision.id, canvasRef, pushUndoState]);

    useEffect(() => {
        const video = videoRef.current;
        if (!showModal || !video) return;
        let presentedTime: number | undefined;
        let callback: number | undefined;
        const update = () => {
            const playhead = video.currentTime;
            const mediaTime = presentedTime ?? playhead;
            setClock(previous => previous.playhead === playhead && previous.mediaTime === mediaTime
                ? previous : { playhead, mediaTime });
        };
        const onSeeking = () => { presentedTime = undefined; };
        const onFrame: VideoFrameRequestCallback = (_, frame) => {
            if (!video.seeking) {
                presentedTime = frame.mediaTime;
                if (video.paused) update();
            }
            callback = video.requestVideoFrameCallback(onFrame);
        };
        if (video.requestVideoFrameCallback) callback = video.requestVideoFrameCallback(onFrame);
        video.addEventListener("seeking", onSeeking);
        video.addEventListener("seeked", update);
        video.addEventListener("timeupdate", update);
        video.addEventListener("loadedmetadata", update);
        update();
        return () => {
            if (callback !== undefined) video.cancelVideoFrameCallback(callback);
            video.removeEventListener("seeking", onSeeking);
            video.removeEventListener("seeked", update);
            video.removeEventListener("timeupdate", update);
            video.removeEventListener("loadedmetadata", update);
        };
    }, [showModal, revision.id, videoRef]);

    const openDraft = useCallback((base: Annotation | null, timestamp: number) => {
        const canvas = fabricCanvasRef.current;
        if (!canvas) return;
        pendingLoad.current?.abort();
        pendingLoad.current = null;
        setLoadingDraft(false);
        attempt.current = null;
        drawingShapeRef.current = null;
        isDrawingRef.current = false;
        canvas.discardActiveObject();
        canvas.clear();
        undoStackRef.current = [];
        redoStackRef.current = [];
        syncUndoRedoState();
        const next = { base, timestamp, id: base?.id ?? drawingId(), videoSpace: drawingInVideoSpace(base) };
        draft.current = next;
        setEditor(next);
        setAnnotationTool(tool => base ? "select" : (tool === "select" ? "pen" : tool));
        setAnnotationDuration(base?.duration || 5);
        setError("");
        setConflict(false);
        setNeedsRetry(false);
        if (base) loadCanvas(base.canvasData, () => {
            draft.current = null;
            setEditor(null);
            setError("Could not open the saved drawing for editing.");
        });
    }, [loadCanvas, syncUndoRedoState]);

    const visible = useMemo(() => visibleDrawings(annotations, Math.max(clock.playhead, clock.mediaTime)), [annotations, clock]);
    const selected = visible.find(drawing => drawing.id === selectedAnnotationId);
    const selectedOnFrame = selected && (frameKey(selected.timestamp) === frameKey(clock.playhead) ||
        frameKey(selected.timestamp) === frameKey(clock.mediaTime));
    const editTarget = selectedOnFrame ? selected : null;
    const nextContext = editTarget ? `${editTarget.id}:${selectionVersion}` : String(frameKey(clock.mediaTime));
    useEffect(() => {
        if (!isAnnotating || writing.current || attempt.current || conflict || context.current === nextContext) return;
        context.current = nextContext;
        openDraft(editTarget, editTarget?.timestamp ?? clock.mediaTime);
    }, [isAnnotating, nextContext, conflict, editTarget, clock.mediaTime, openDraft]);

    const visibleOnSavedLayer = isAnnotating && editor?.base
        ? visible.filter(drawing => drawing.id !== editor.id) : visible;
    const selectedDrawingBounds = useSavedDrawings({
        enabled: showModal, revisionId: revision.id, videoRef, containerRef, savedCanvasRef,
        draftCanvas: fabricCanvasRef, videoSpace: editor?.videoSpace ?? true, visible: visibleOnSavedLayer,
        selectedId: isAnnotating ? undefined : selectedAnnotationId,
    });

    const sendDrawing = useCallback(async (deleted: boolean, asCopy = false) => {
        const canvas = fabricCanvasRef.current;
        const currentDraft = draft.current;
        if (!canvas || !currentDraft || writing.current || pendingLoad.current || isDrawingRef.current) return;
        if (videoRef.current?.seeking || !videoRef.current?.videoWidth) return;
        const base = asCopy ? null : currentDraft.base;
        if (deleted && !base) {
            openDraft(null, clock.mediaTime);
            return;
        }
        if (!deleted && !canvas.getObjects().length && !attempt.current) return;
        canvas.discardActiveObject();
        const serialized = canvas.toObject();
        if (asCopy && !currentDraft.videoSpace && !attempt.current) {
            const video = videoRef.current;
            const { left, top, scale } = videoDrawingViewport(canvas.width, canvas.height, video.videoWidth, video.videoHeight);
            serialized.objects = serialized.objects.map((object: { left: number; top: number; scaleX: number; scaleY: number }) => ({
                ...object, left: (object.left - left) / scale, top: (object.top - top) / scale,
                scaleX: object.scaleX / scale, scaleY: object.scaleY / scale,
            }));
        }
        const request = attempt.current ?? {
            id: asCopy ? drawingId() : currentDraft.id,
            operation: base ? "update" : "create",
            mutationId: drawingId(),
            expectedVersion: base?.editVersion ?? 0,
            timestamp: currentDraft.timestamp,
            duration: annotationDuration,
            canvasData: deleted ? { objects: [] } : {
                ...serialized, ...((currentDraft.videoSpace || asCopy) ? { space: "video" } : {}),
            },
            deleted,
        };
        attempt.current = request;
        writing.current = true;
        setSaving(true);
        setError("");
        try {
            const result = await write(request);
            if (fabricCanvasRef.current !== canvas) return;
            if ("conflict" in result) {
                if (result.conflict) merge([result.conflict]);
                else if (base) merge([{ ...base, deleted: true }]);
                attempt.current = null;
                setNeedsRetry(false);
                setConflict(true);
                return;
            }
            merge([result.saved]);
            setLastSavedId(result.saved.deleted ? undefined : result.saved.id);
            openDraft(null, clock.mediaTime);
        } catch {
            if (fabricCanvasRef.current !== canvas) return;
            setNeedsRetry(true);
            setError("The save could not be confirmed. Retry to keep this drawing.");
        } finally {
            if (fabricCanvasRef.current === canvas) {
                writing.current = false;
                setSaving(false);
            }
        }
    }, [annotationDuration, clock.mediaTime, merge, openDraft, videoRef, write]);

    const reloadSaved = () => {
        const latest = annotations.find(drawing => drawing.id === draft.current?.base?.id);
        openDraft(latest ?? null, latest?.timestamp ?? clock.mediaTime);
    };
    const startNewDrawing = () => openDraft(null, clock.mediaTime);
    const toggleAnnotating = useCallback(() => {
        if (writing.current || attempt.current || conflict) return;
        if (!isAnnotating) videoRef.current?.pause();
        else context.current = "";
        setIsAnnotating(!isAnnotating);
    }, [conflict, isAnnotating, videoRef]);

    useEffect(() => {
        const canvas = fabricCanvasRef.current;
        if (!canvas) return;
        canvas.skipTargetFind = loadingDraft || needsRetry || saving;
        canvas.isDrawingMode = isAnnotating && annotationTool === "pen" && !canvas.skipTargetFind;
        canvas.defaultCursor = annotationTool === "select" ? "default" : annotationTool === "text" ? "text" : "crosshair";
        if (canvas.freeDrawingBrush) {
            canvas.freeDrawingBrush.color = brushColor;
            canvas.freeDrawingBrush.width = brushSize;
        }
    }, [showModal, revision.id, isAnnotating, annotationTool, brushColor, brushSize, loadingDraft, needsRetry, saving]);

    // Helper: convert hex color to rgba with opacity
    const hexToRgba = (hex: string, opacity: number): string => {
        const r = parseInt(hex.slice(1, 3), 16);
        const g = parseInt(hex.slice(3, 5), 16);
        const b = parseInt(hex.slice(5, 7), 16);
        return `rgba(${r}, ${g}, ${b}, ${opacity})`;
    };

    // Handle mouse events for shape drawing — drag-to-draw
    const handleMouseDown = useCallback((e: any) => {
        if (!fabricCanvasRef.current || annotationTool === 'pen' || annotationTool === 'select' ||
            pendingLoad.current || attempt.current || writing.current) return;
        if (isDrawingRef.current) return;

        // If user clicked on an existing object, let Fabric.js handle move/resize
        if (e.target) return;

        const canvas = fabricCanvasRef.current;
        const pointer = canvas.getScenePoint(e.e);

        // Push undo state before drawing a new shape
        pushUndoState();

        switch (annotationTool) {
            case 'rectangle': {
                const rect = new Rect({
                    left: pointer.x,
                    top: pointer.y,
                    width: 1,
                    height: 1,
                    fill: 'transparent',
                    stroke: brushColor,
                    strokeWidth: brushSize,
                    selectable: false,
                    evented: false,
                    objectCaching: false,
                });
                canvas.add(rect);
                drawingShapeRef.current = rect;
                drawingOriginRef.current = { x: pointer.x, y: pointer.y };
                isDrawingRef.current = true;
                canvas.selection = false;
                canvas.renderAll();
                break;
            }
            case 'circle': {
                const circle = new Circle({
                    left: pointer.x,
                    top: pointer.y,
                    radius: 1,
                    fill: 'transparent',
                    stroke: brushColor,
                    strokeWidth: brushSize,
                    selectable: false,
                    evented: false,
                    objectCaching: false,
                });
                canvas.add(circle);
                drawingShapeRef.current = circle;
                drawingOriginRef.current = { x: pointer.x, y: pointer.y };
                isDrawingRef.current = true;
                canvas.selection = false;
                canvas.renderAll();
                break;
            }
            case 'arrow': {
                // Create a line as the shaft
                const line = new Line([pointer.x, pointer.y, pointer.x, pointer.y], {
                    stroke: brushColor,
                    strokeWidth: brushSize,
                    selectable: false,
                    evented: false,
                    objectCaching: false,
                });
                canvas.add(line);
                drawingShapeRef.current = line;
                drawingOriginRef.current = { x: pointer.x, y: pointer.y };
                isDrawingRef.current = true;
                canvas.selection = false;
                canvas.renderAll();
                break;
            }
            case 'highlight': {
                const highlight = new Rect({
                    left: pointer.x,
                    top: pointer.y,
                    width: 1,
                    height: 1,
                    fill: hexToRgba(brushColor, 0.3),
                    stroke: 'transparent',
                    strokeWidth: 0,
                    selectable: false,
                    evented: false,
                    objectCaching: false,
                    rx: 4,
                    ry: 4,
                });
                canvas.add(highlight);
                drawingShapeRef.current = highlight;
                drawingOriginRef.current = { x: pointer.x, y: pointer.y };
                isDrawingRef.current = true;
                canvas.selection = false;
                canvas.renderAll();
                break;
            }
            case 'text': {
                const textbox = new Textbox('Type here', {
                    left: pointer.x,
                    top: pointer.y,
                    fill: brushColor,
                    fontSize: Math.max(16, brushSize * 6),
                    width: 200,
                    editable: true,
                    backgroundColor: hexToRgba('#000000', 0.5),
                    padding: 8,
                });
                canvas.add(textbox);
                canvas.setActiveObject(textbox);
                textbox.enterEditing();
                canvas.renderAll();
                break;
            }
        }
    }, [annotationTool, brushColor, brushSize, pushUndoState]);

    // Handle mouse move for drag-to-draw shapes
    const handleMouseMove = useCallback((e: any) => {
        if (!fabricCanvasRef.current || !drawingShapeRef.current || !isDrawingRef.current) return;

        const canvas = fabricCanvasRef.current;
        const pointer = canvas.getScenePoint(e.e);
        const origin = drawingOriginRef.current;
        const shape = drawingShapeRef.current;

        if (shape instanceof Rect) {
            const left = Math.min(origin.x, pointer.x);
            const top = Math.min(origin.y, pointer.y);
            shape.set({
                left,
                top,
                width: Math.abs(pointer.x - origin.x),
                height: Math.abs(pointer.y - origin.y),
            });
            shape.setCoords();
        } else if (shape instanceof Circle) {
            const radius = Math.sqrt(
                Math.pow(pointer.x - origin.x, 2) + Math.pow(pointer.y - origin.y, 2)
            ) / 2;
            const cx = (origin.x + pointer.x) / 2;
            const cy = (origin.y + pointer.y) / 2;
            shape.set({
                radius,
                left: cx - radius,
                top: cy - radius,
            });
            shape.setCoords();
        } else if (shape instanceof Line && annotationTool === 'arrow') {
            // Update line endpoint
            shape.set({
                x2: pointer.x,
                y2: pointer.y,
            });
            shape.setCoords();
        }

        canvas.requestRenderAll();
    }, [annotationTool]);

    // Handle mouse up — finish drawing shape
    const handleMouseUp = useCallback(() => {
        if (!fabricCanvasRef.current || !drawingShapeRef.current || !isDrawingRef.current) return;

        const canvas = fabricCanvasRef.current;
        const shape = drawingShapeRef.current;

        if (shape instanceof Line && annotationTool === 'arrow') {
            // Finalize arrow: replace the line with a Group containing line + arrowhead
            const x1 = shape.x1!;
            const y1 = shape.y1!;
            const x2 = shape.x2!;
            const y2 = shape.y2!;

            const angle = Math.atan2(y2 - y1, x2 - x1);
            const headLen = Math.max(12, brushSize * 4);

            // Remove the temporary line
            canvas.remove(shape);

            // Create the final line
            const finalLine = new Line([x1, y1, x2, y2], {
                stroke: brushColor,
                strokeWidth: brushSize,
                selectable: false,
                evented: false,
            });

            // Create the arrowhead triangle
            const arrowHead = new Triangle({
                left: x2,
                top: y2,
                width: headLen,
                height: headLen,
                fill: brushColor,
                angle: (angle * 180) / Math.PI + 90,
                originX: 'center',
                originY: 'center',
                selectable: false,
                evented: false,
            });

            // Group them together
            const arrowGroup = new Group([finalLine, arrowHead], {
                selectable: true,
                evented: true,
            });

            canvas.add(arrowGroup);
            canvas.setActiveObject(arrowGroup);
        } else {
            shape.set({ selectable: true, evented: true });
            shape.setCoords();
            canvas.setActiveObject(shape);
        }

        canvas.selection = false;
        canvas.requestRenderAll();
        drawingShapeRef.current = null;
        isDrawingRef.current = false;
    }, [annotationTool, brushColor, brushSize]);

    // Delete selected objects
    const deleteSelected = useCallback(() => {
        if (!fabricCanvasRef.current || pendingLoad.current || attempt.current || writing.current) return;
        const canvas = fabricCanvasRef.current;
        const activeObjects = canvas.getActiveObjects();
        if (activeObjects.length === 0) return;

        pushUndoState();
        activeObjects.forEach(obj => canvas.remove(obj));
        canvas.discardActiveObject();
        canvas.requestRenderAll();
    }, [pushUndoState]);

    // Add mouse event listeners for shape drawing
    useEffect(() => {
        if (!fabricCanvasRef.current) return;

        const canvas = fabricCanvasRef.current;

        canvas.on('mouse:down', handleMouseDown);
        canvas.on('mouse:move', handleMouseMove);
        canvas.on('mouse:up', handleMouseUp);

        return () => {
            canvas.off('mouse:down', handleMouseDown);
            canvas.off('mouse:move', handleMouseMove);
            canvas.off('mouse:up', handleMouseUp);
        };
    }, [showModal, revision.id, handleMouseDown, handleMouseMove, handleMouseUp]);

    const currentAnnotation = drawingForAttachment(visible, {
        selectedId: isAnnotating ? editor?.base?.id : selectedAnnotationId,
        lastSavedId,
        draftTime: isAnnotating ? editor?.timestamp : undefined,
    });

    return {
        isAnnotating, annotationTool, setAnnotationTool, annotations, currentAnnotation, selectedDrawingBounds,
        brushColor, setBrushColor, brushSize, setBrushSize, annotationDuration, setAnnotationDuration,
        saveAnnotation: () => sendDrawing(false),
        clearCurrentAnnotations: () => sendDrawing(true),
        saveAsNewDrawing: () => sendDrawing(false, true),
        reloadSaved, startNewDrawing, toggleAnnotating, fabricCanvasRef,
        undo, redo, canUndo, canRedo, deleteSelected,
        editingDrawing: Boolean(editor?.base),
        canDraw: isAnnotating && Boolean(editor) && !loadingDraft && !saving && !needsRetry,
        saving, needsRetry, conflict, error: error || loadError,
    };
}
