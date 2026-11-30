import { subscribeToRecords } from "../../utils/subscribeToRecords";
import { useState, useRef, useCallback, useEffect } from "react";
import { Canvas, FabricObject, Circle, Rect, Textbox, PencilBrush, Line, Triangle, Group } from "fabric";
import { annotationAtTime, frameKey } from "../../utils/frameAnnotation";
import type { Annotation } from "../../types";

export type AnnotationTool = 'pen' | 'rectangle' | 'circle' | 'text' | 'arrow' | 'highlight';

interface UseAnnotationsProps {
    pb: any;
    revision: any;
    user: any;
    videoRef: React.RefObject<HTMLVideoElement | null>;
    canvasRef: React.RefObject<HTMLCanvasElement | null>;
    containerRef: React.RefObject<HTMLDivElement | null>;
    showModal: boolean;
    selectedAnnotationId?: string;
}

export function useAnnotations({
    pb,
    revision,
    user,
    videoRef,
    canvasRef,
    containerRef,
    showModal,
    selectedAnnotationId,
}: UseAnnotationsProps) {
    const fabricCanvasRef = useRef<Canvas | null>(null);
    const displayedKey = useRef<string | null>(null);
    const presentedTime = useRef<number | null>(null);
    const pendingLoad = useRef<AbortController | null>(null);
    const writing = useRef(false);
    const drawingShapeRef = useRef<FabricObject | null>(null);
    const drawingOriginRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
    const isDrawingRef = useRef(false);

    // Undo / Redo stacks (canvas JSON snapshots)
    const undoStackRef = useRef<string[]>([]);
    const redoStackRef = useRef<string[]>([]);
    const isUndoRedoActionRef = useRef(false);

    const [isAnnotating, setIsAnnotating] = useState(false);
    const [annotationTool, setAnnotationTool] = useState<AnnotationTool>('pen');
    const [annotations, setAnnotations] = useState<Annotation[]>([]);
    const [currentAnnotation, setCurrentAnnotation] = useState<Annotation | null>(null);
    const [brushColor, setBrushColor] = useState('#ff0000');
    const [brushSize, setBrushSize] = useState(3);
    const [annotationDuration, setAnnotationDuration] = useState(5);
    const [annotationsLoading, setAnnotationsLoading] = useState(false);
    const [canUndo, setCanUndo] = useState(false);
    const [canRedo, setCanRedo] = useState(false);

    // Helper: sync canUndo/canRedo state
    const syncUndoRedoState = useCallback(() => {
        setCanUndo(undoStackRef.current.length > 0);
        setCanRedo(redoStackRef.current.length > 0);
    }, []);

    // Helper: push current canvas state to undo stack
    const pushUndoState = useCallback(() => {
        if (!fabricCanvasRef.current || isUndoRedoActionRef.current) return;
        const json = JSON.stringify(fabricCanvasRef.current.toJSON());
        undoStackRef.current.push(json);
        // Clear redo stack on new action
        redoStackRef.current = [];
        syncUndoRedoState();
    }, [syncUndoRedoState]);

    // Undo
    const undo = useCallback(() => {
        if (!fabricCanvasRef.current || undoStackRef.current.length === 0) return;

        isUndoRedoActionRef.current = true;
        const canvas = fabricCanvasRef.current;

        // Save current state to redo stack
        redoStackRef.current.push(JSON.stringify(canvas.toJSON()));

        // Pop from undo stack and load
        const prevState = undoStackRef.current.pop()!;
        canvas.loadFromJSON(JSON.parse(prevState)).then(() => {
            canvas.renderAll();
            isUndoRedoActionRef.current = false;
            syncUndoRedoState();
        });
    }, [syncUndoRedoState]);

    // Redo
    const redo = useCallback(() => {
        if (!fabricCanvasRef.current || redoStackRef.current.length === 0) return;

        isUndoRedoActionRef.current = true;
        const canvas = fabricCanvasRef.current;

        // Save current state to undo stack
        undoStackRef.current.push(JSON.stringify(canvas.toJSON()));

        // Pop from redo stack and load
        const nextState = redoStackRef.current.pop()!;
        canvas.loadFromJSON(JSON.parse(nextState)).then(() => {
            canvas.renderAll();
            isUndoRedoActionRef.current = false;
            syncUndoRedoState();
        });
    }, [syncUndoRedoState]);

    // Initialize Fabric.js canvas
    useEffect(() => {
        if (!showModal || !canvasRef.current || !videoRef.current) return;

        const video = videoRef.current;
        const canvas = new Canvas(canvasRef.current, {
            isDrawingMode: false,
            selection: true,
            preserveObjectStacking: true,
        });

        const updateCanvasSize = () => {
            const containerEl = containerRef.current;
            if (!containerEl) return;
            const containerRect = containerEl.getBoundingClientRect();
            if (containerRect.width && containerRect.height) {
                canvas.setDimensions({
                    width: containerRect.width,
                    height: containerRect.height,
                });
                // Style the Fabric.js generated wrapper
                const wrapperEl = canvasRef.current?.parentElement?.querySelector('.canvas-container') as HTMLElement
                    || canvasRef.current?.parentElement as HTMLElement;
                if (wrapperEl && wrapperEl.classList.contains('canvas-container')) {
                    wrapperEl.style.width = '100%';
                    wrapperEl.style.height = '100%';
                }
                canvas.renderAll();
            }
        };

        video.addEventListener('loadedmetadata', updateCanvasSize);
        video.addEventListener('play', updateCanvasSize);
        window.addEventListener('resize', updateCanvasSize);
        const resizeObserver = new ResizeObserver(updateCanvasSize);
        if (containerRef.current) resizeObserver.observe(containerRef.current);
        updateCanvasSize();

        fabricCanvasRef.current = canvas;

        canvas.freeDrawingBrush = new PencilBrush(canvas);

        // Push undo state after freehand path is created
        canvas.on('path:created', () => {
            pushUndoState();
        });

        return () => {
            video.removeEventListener('loadedmetadata', updateCanvasSize);
            video.removeEventListener('play', updateCanvasSize);
            window.removeEventListener('resize', updateCanvasSize);
            resizeObserver.disconnect();
            pendingLoad.current?.abort();
            pendingLoad.current = null;
            displayedKey.current = null;
            presentedTime.current = null;
            canvas.dispose();
            fabricCanvasRef.current = null;
            setCurrentAnnotation(null);
        };
    }, [showModal, canvasRef, videoRef, containerRef, pushUndoState]);

    // Older drawings store the playhead time. Keep those exact positions editable.
    const editTime = useCallback((time: number) => {
        return annotationAtTime(annotations, time, true)?.timestamp ?? presentedTime.current ?? time;
    }, [annotations]);

    // Save current annotation to PocketBase
    const saveAnnotation = useCallback(async () => {
        if (!fabricCanvasRef.current || !videoRef.current) return;

        const canvas = fabricCanvasRef.current;
        const video = videoRef.current;
        if (video.seeking) return;
        const timestamp = editTime(video.currentTime);
        const canvasData = canvas.toJSON();

        const existing = annotationAtTime(annotations, timestamp, true, selectedAnnotationId);
        const key = existing?.id ?? `draft-${frameKey(timestamp)}`;
        if (writing.current || pendingLoad.current || displayedKey.current !== key) return;
        writing.current = true;
        try {
            const changes = { canvasData, duration: annotationDuration };
            const collection = pb.collection("annotations");
            const saved: Annotation = existing
                ? await collection.update(existing.id, changes)
                : await collection.create({
                    ...changes, revisionId: revision.id, timestamp,
                    createdBy: user?.email || user?.name || "unknown",
                });
            setAnnotations(prev => [...prev.filter(ann => ann.id !== saved.id), saved]);
            if (fabricCanvasRef.current === canvas && displayedKey.current === key) {
                displayedKey.current = saved.id;
                setCurrentAnnotation(saved);
            }
        } catch (error) {
            console.error("Error saving annotation:", error);
            alert("Failed to save annotation. Please try again.");
        } finally {
            writing.current = false;
        }
    }, [annotations, pb, revision.id, user, annotationDuration, videoRef, editTime, selectedAnnotationId]);

    const loadAnnotationForTime = useCallback((time: number) => {
        const canvas = fabricCanvasRef.current;
        if (!canvas) return;
        if (isAnnotating) time = editTime(time);
        const annotation = annotationAtTime(annotations, time, isAnnotating, selectedAnnotationId);
        const key = annotation?.id ?? (isAnnotating ? `draft-${frameKey(time)}` : "playback");
        if (displayedKey.current === key) return;

        pendingLoad.current?.abort();
        pendingLoad.current = null;
        displayedKey.current = key;
        undoStackRef.current = [];
        redoStackRef.current = [];
        syncUndoRedoState();
        canvas.clear();
        setCurrentAnnotation(null);
        if (!annotation) return;

        const controller = new AbortController();
        pendingLoad.current = controller;
        canvas.loadFromJSON(annotation.canvasData, undefined, { signal: controller.signal }).then(() => {
            if (controller.signal.aborted) return;
            canvas.renderAll();
            setCurrentAnnotation(annotation);
        }).catch(error => {
            if (!controller.signal.aborted) {
                displayedKey.current = null;
                console.error("Error loading annotation:", error);
            }
        }).finally(() => {
            if (pendingLoad.current === controller) pendingLoad.current = null;
        });
    }, [annotations, isAnnotating, syncUndoRedoState, editTime, selectedAnnotationId]);

    // Set up annotation tools
    const setupAnnotationTool = useCallback((tool: string) => {
        if (!fabricCanvasRef.current) return;

        const canvas = fabricCanvasRef.current;

        canvas.isDrawingMode = false;
        canvas.selection = false;

        switch (tool) {
            case 'pen':
                canvas.isDrawingMode = true;
                canvas.selection = false;
                if (canvas.freeDrawingBrush) {
                    canvas.freeDrawingBrush.color = brushColor;
                    canvas.freeDrawingBrush.width = brushSize;
                }
                break;
            case 'rectangle':
                canvas.defaultCursor = 'crosshair';
                canvas.hoverCursor = 'crosshair';
                break;
            case 'circle':
                canvas.defaultCursor = 'crosshair';
                canvas.hoverCursor = 'crosshair';
                break;
            case 'text':
                canvas.defaultCursor = 'text';
                canvas.hoverCursor = 'text';
                break;
            case 'arrow':
                canvas.defaultCursor = 'crosshair';
                canvas.hoverCursor = 'crosshair';
                break;
            case 'highlight':
                canvas.defaultCursor = 'crosshair';
                canvas.hoverCursor = 'crosshair';
                break;
        }
    }, [brushColor, brushSize]);

    // Helper: convert hex color to rgba with opacity
    const hexToRgba = (hex: string, opacity: number): string => {
        const r = parseInt(hex.slice(1, 3), 16);
        const g = parseInt(hex.slice(3, 5), 16);
        const b = parseInt(hex.slice(5, 7), 16);
        return `rgba(${r}, ${g}, ${b}, ${opacity})`;
    };

    // Handle mouse events for shape drawing — drag-to-draw
    const handleMouseDown = useCallback((e: any) => {
        if (!fabricCanvasRef.current || annotationTool === 'pen') return;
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

        canvas.selection = true;
        canvas.requestRenderAll();
        drawingShapeRef.current = null;
        isDrawingRef.current = false;
    }, [annotationTool, brushColor, brushSize]);

    // Delete selected objects
    const deleteSelected = useCallback(() => {
        if (!fabricCanvasRef.current) return;
        const canvas = fabricCanvasRef.current;
        const activeObjects = canvas.getActiveObjects();
        if (activeObjects.length === 0) return;

        pushUndoState();
        activeObjects.forEach(obj => canvas.remove(obj));
        canvas.discardActiveObject();
        canvas.requestRenderAll();
    }, [pushUndoState]);

    const clearCurrentAnnotations = useCallback(async () => {
        const canvas = fabricCanvasRef.current;
        const video = videoRef.current;
        if (!canvas || !video || video.seeking || writing.current || pendingLoad.current) return;
        const time = editTime(video.currentTime);
        const frame = frameKey(time);
        const existing = annotationAtTime(annotations, time, true, selectedAnnotationId);
        const key = existing?.id ?? `draft-${frame}`;
        if (displayedKey.current !== key) return;
        writing.current = true;
        try {
            if (existing) {
                await pb.collection("annotations").delete(existing.id);
                setAnnotations(prev => prev.filter(ann => ann.id !== existing.id));
            }
            if (fabricCanvasRef.current === canvas && displayedKey.current === key) {
                canvas.clear();
                displayedKey.current = `draft-${frame}`;
                setCurrentAnnotation(null);
                undoStackRef.current = [];
                redoStackRef.current = [];
                syncUndoRedoState();
            }
        } catch (error) {
            console.error("Error deleting annotation:", error);
            alert("Failed to clear annotation. Please try again.");
        } finally {
            writing.current = false;
        }
    }, [annotations, pb, videoRef, syncUndoRedoState, editTime, selectedAnnotationId]);

    // Set up annotation tool when it changes
    useEffect(() => {
        if (fabricCanvasRef.current) {
            setupAnnotationTool(annotationTool);
        }
    }, [showModal, annotationTool, setupAnnotationTool]);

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
    }, [showModal, handleMouseDown, handleMouseMove, handleMouseUp]);

    useEffect(() => {
        const video = videoRef.current;
        if (!showModal || !video || !video.requestVideoFrameCallback) return;
        const onSeeking = () => { presentedTime.current = null; };
        let callback: number;
        const onFrame: VideoFrameRequestCallback = (_, frame) => {
            if (!video.seeking) {
                presentedTime.current = frame.mediaTime;
                if (video.paused) loadAnnotationForTime(video.currentTime);
            }
            callback = video.requestVideoFrameCallback(onFrame);
        };
        callback = video.requestVideoFrameCallback(onFrame);
        video.addEventListener("seeking", onSeeking);
        return () => {
            video.cancelVideoFrameCallback(callback);
            video.removeEventListener("seeking", onSeeking);
        };
    }, [showModal, videoRef, loadAnnotationForTime]);

    // Load annotations when video time changes
    useEffect(() => {
        if (!videoRef.current || !showModal) return;

        const video = videoRef.current;
        const handleTimeUpdate = () => {
            loadAnnotationForTime(video.currentTime);
        };

        handleTimeUpdate();
        video.addEventListener('timeupdate', handleTimeUpdate);
        video.addEventListener('seeked', handleTimeUpdate);
        return () => {
            video.removeEventListener('timeupdate', handleTimeUpdate);
            video.removeEventListener('seeked', handleTimeUpdate);
        };
    }, [showModal, videoRef, loadAnnotationForTime]);

    // Fetch annotations from PocketBase when modal opens
    const fetchAnnotations = useCallback(async () => {
        if (!revision.id) return;
        setAnnotationsLoading(true);
        try {
            const res = await pb.collection("annotations").getFullList({
                filter: `revisionId = "${revision.id}"`,
                sort: "timestamp",
            });
            setAnnotations(res);
        } catch (error) {
            console.error("Error fetching annotations:", error);
        } finally {
            setAnnotationsLoading(false);
        }
    }, [revision.id, pb]);

    // Realtime subscription for annotations
    useEffect(() => {
        if (!revision.id || !showModal) return;

        return subscribeToRecords(pb, "annotations", (data) => {
            const record = data.record;
            // Only process events for this revision
            if (record.revisionId !== revision.id) return;

            switch (data.action) {
                case "create":
                    setAnnotations((prev: any[]) => {
                        if (prev.some((a: any) => a.id === record.id)) return prev;
                        return [...prev, record];
                    });
                    break;
                case "update":
                    setAnnotations((prev: any[]) =>
                        prev.map((a: any) => (a.id === record.id ? record : a))
                    );
                    break;
                case "delete":
                    setAnnotations((prev: any[]) => prev.filter((a: any) => a.id !== record.id));
                    break;
            }
        });
    }, [revision.id, showModal, pb]);

    // Toggle annotation mode
    const toggleAnnotating = useCallback(() => {
        const entering = !isAnnotating;
        setIsAnnotating(entering);
        if (fabricCanvasRef.current) {
            fabricCanvasRef.current.selection = entering;
        }
        if (videoRef.current) {
            if (entering) {
                videoRef.current.pause();
            }
        }
        if (!entering) {
            // Reset undo/redo when exiting annotation mode
            undoStackRef.current = [];
            redoStackRef.current = [];
            syncUndoRedoState();
        }
    }, [isAnnotating, videoRef, syncUndoRedoState]);

    const selectedDrawingObjects = !isAnnotating && selectedAnnotationId && currentAnnotation?.id === selectedAnnotationId
        ? fabricCanvasRef.current?.getObjects()
        : undefined;
    const selectedDrawingBounds = selectedDrawingObjects?.length
        ? selectedDrawingObjects.map(object => object.getBoundingRect())
        : [];

    return {
        isAnnotating,
        setIsAnnotating,
        annotationTool,
        setAnnotationTool,
        annotations,
        currentAnnotation,
        selectedDrawingBounds,
        brushColor,
        setBrushColor,
        brushSize,
        setBrushSize,
        annotationDuration,
        setAnnotationDuration,
        annotationsLoading,
        saveAnnotation,
        clearCurrentAnnotations,
        fetchAnnotations,
        toggleAnnotating,
        fabricCanvasRef,
        // New: undo/redo
        undo,
        redo,
        canUndo,
        canRedo,
        // New: delete selected
        deleteSelected,
    };
}
