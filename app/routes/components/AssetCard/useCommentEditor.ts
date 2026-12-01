import { subscribeToRecords } from "../../utils/subscribeToRecords";
import { SharedReviewClient } from "../../utils/sharedReviewClient";
import { useState, useRef, useCallback, useEffect } from "react";
import type { OnMount } from "@monaco-editor/react";
import type { RecordModel } from "pocketbase";
import type { Annotation, Comment, ImagePoint, ModelViewpoint, PBUser } from "../../types";
import { formatTime, type Command, type TimestampPill } from "./utils";
import { formatFeedbackTime } from "../../utils/reviewFeedback";

interface UseCommentEditorProps {
    pb: any;
    revision: any;
    user: any;
    mediaRef?: React.RefObject<HTMLMediaElement | null>;
    showModal: boolean;
    timed?: boolean;
}

export function useCommentEditor({
    pb,
    revision,
    user,
    mediaRef,
    showModal,
    timed = true,
}: UseCommentEditorProps) {
    const editorRef = useRef<any>(null);

    const [comments, setComments] = useState<Comment[]>([]);
    const [commentText, setCommentText] = useState("");
    const [timestampPills, setTimestampPills] = useState<TimestampPill[]>([]);
    const [attachedDrawing, setAttachedDrawing] = useState<Pick<Annotation, "id" | "revisionId" | "timestamp"> | null>(null);
    const [imagePosition, setImagePosition] = useState<ImagePoint | null>(null);
    const [modelViewpoint, setModelViewpoint] = useState<ModelViewpoint | null>(null);
    const drawingAttachment = attachedDrawing?.revisionId === revision.id ? attachedDrawing : null;
    const [monacoInstance, setMonacoInstance] = useState<any>(null);
    const [showCommandPalette, setShowCommandPalette] = useState(false);
    const [commandStartPos, setCommandStartPos] = useState(0);
    const [filteredCommands, setFilteredCommands] = useState<Command[]>([]);
    const [selectedCommandIndex, setSelectedCommandIndex] = useState(0);
    const [timeRangeDuration, setTimeRangeDuration] = useState(30);

    // --- @Mentions state ---
    const [allUsers, setAllUsers] = useState<PBUser[]>([]);
    const [showMentionSuggestions, setShowMentionSuggestions] = useState(false);
    const [filteredUsers, setFilteredUsers] = useState<PBUser[]>([]);
    const [selectedMentionIndex, setSelectedMentionIndex] = useState(0);
    const [mentionStartPos, setMentionStartPos] = useState(0);
    const [pendingMentions, setPendingMentions] = useState<string[]>([]);

    // --- Threading state ---
    const [replyingTo, setReplyingTo] = useState<Comment | null>(null);

    // Fetch all users for @mentions
    const fetchUsers = useCallback(async () => {
        try {
            const res = await pb.collection("users").getFullList({
                requestKey: null,
            });
            setAllUsers(
                res.map((u: any) => ({
                    id: u.id,
                    // PocketBase hides `email` for users with emailVisibility = false
                    // (e.g. reviewers created from share links), so it can be undefined.
                    email: u.email ?? "",
                    name: u.name || (u.email ? u.email.split("@")[0] : "Reviewer"),
                    avatar: u.avatar,
                }))
            );
        } catch (error) {
            console.error("Error fetching users:", error);
        }
    }, [pb]);

    useEffect(() => {
        if (showModal) {
            fetchUsers();
        }
    }, [showModal, fetchUsers]);

    const cancelReply = () => {
        setReplyingTo(null);
    };

    const hideMentionSuggestions = () => {
        setShowMentionSuggestions(false);
        setFilteredUsers([]);
        setSelectedMentionIndex(0);
    };

    const selectMention = (mentionUser: PBUser) => {
        if (!editorRef.current || !monacoInstance) return;

        const editor = editorRef.current;
        const position = editor.getPosition();
        if (!position) return;

        const displayName = mentionUser.name || mentionUser.email.split("@")[0];

        // Replace @partial with @username
        const range = new monacoInstance.Range(
            position.lineNumber,
            mentionStartPos + 1,
            position.lineNumber,
            position.column
        );
        editor.executeEdits("insert-mention", [
            { range, text: `@${displayName} ` },
        ]);

        // Track this mention
        setPendingMentions((prev) => {
            if (prev.includes(mentionUser.id)) return prev;
            return [...prev, mentionUser.id];
        });

        hideMentionSuggestions();
        editor.focus();
    };

    const currentTimePill = (seconds: number): TimestampPill => {
        const timestamp = formatTime(seconds);
        return { id: crypto.randomUUID(), text: `@${timestamp}`, timestamp };
    };

    const attachDrawing = (drawing: Annotation) => {
        if (drawing.revisionId !== revision.id) return;
        setAttachedDrawing(drawing);
        editorRef.current?.focus();
    };

    const attachMediaTime = (start: number, end?: number) => {
        const timestamp = formatFeedbackTime(start) + (end === undefined ? "" : "-" + formatFeedbackTime(end));
        setAttachedDrawing(null);
        setTimestampPills([{ id: crypto.randomUUID(), text: `@${timestamp}`, timestamp }]);
        editorRef.current?.focus();
    };

    const attachViewpoint = (viewpoint: ModelViewpoint) => {
        setModelViewpoint(viewpoint);
        editorRef.current?.focus();
    };

    const commentAtCurrentTime = () => {
        if (!mediaRef?.current) return;
        mediaRef.current.pause();
        setAttachedDrawing(null);
        const pill = currentTimePill(mediaRef.current.currentTime);
        setTimestampPills(prev => [pill, ...prev.filter(item => item.timestamp !== pill.timestamp)]);
        editorRef.current?.focus();
    };

    const insertCurrentTimeFrame = () => {
        if (mediaRef?.current && editorRef.current && monacoInstance) {
            setAttachedDrawing(null);
            const editor = editorRef.current;
            const newPill = currentTimePill(mediaRef.current.currentTime);
            setTimestampPills((prev) => [...prev, newPill]);

            const position = editor.getPosition();
            if (!position) return;

            const range = new monacoInstance.Range(
                position.lineNumber,
                commandStartPos + 1,
                position.lineNumber,
                position.column
            );

            editor.executeEdits("remove-command", [{ range, text: "" }]);
            editor.focus();
        }
    };

    const insertTimeRange = () => {
        if (mediaRef?.current && editorRef.current && monacoInstance) {
            setAttachedDrawing(null);
            const currentTime = mediaRef.current.currentTime;
            const startTime = Math.max(0, currentTime);
            const endTime = Math.min(currentTime + timeRangeDuration, mediaRef.current.duration || Infinity);

            const startFormatted = formatTime(startTime);
            const endFormatted = formatTime(endTime);
            const timeRange = `@${startFormatted}-${endFormatted}`;
            const newPill: TimestampPill = {
                id: crypto.randomUUID(),
                text: timeRange,
                timestamp: `${startFormatted}-${endFormatted}`,
            };

            setTimestampPills((prev) => [...prev, newPill]);
            const editor = editorRef.current;
            const position = editor.getPosition();
            if (!position) return;

            const range = new monacoInstance.Range(
                position.lineNumber,
                commandStartPos + 1,
                position.lineNumber,
                position.column
            );

            editor.executeEdits("remove-command", [{ range, text: "" }]);
            editor.focus();
        }
    };

    const commands: Command[] = timed ? [
        {
            id: "current-time",
            label: "⏱ Current Timestamp",
            description:
                "Insert the current video time as a clickable timestamp",
            action: insertCurrentTimeFrame,
        },
        {
            id: "time-range",
            label: "🔀 Time Range",
            description: `Insert a ${timeRangeDuration}-second range starting from current time`,
            action: insertTimeRange,
        },
    ] : [];

    const hideCommandPalette = () => {
        setShowCommandPalette(false);
        setFilteredCommands([]);
        setSelectedCommandIndex(0);
    };

    const executeCommand = (command: Command) => {
        command.action();
        hideCommandPalette();
    };

    const removePill = (pillId: string) => {
        setTimestampPills((prev) => prev.filter((pill) => pill.id !== pillId));
    };

    const handleEditorChange = (value: string | undefined) => {
        setCommentText(value || "");

        if (!editorRef.current || !monacoInstance) return;

        const editor = editorRef.current;
        const position = editor.getPosition();
        if (!position) return;

        const model = editor.getModel();
        if (!model) return;

        const line = model.getLineContent(position.lineNumber);
        const beforeCursor = line.substring(0, position.column - 1);

        // Check for @mention trigger
        const atMatch = beforeCursor.match(/@([^\s@$]*)$/);
        if (atMatch) {
            const mentionQuery = atMatch[1];
            const startPos = beforeCursor.lastIndexOf("@");
            setMentionStartPos(startPos);

            // Filter out timestamp-like patterns (e.g., @00:15)
            if (/^\d{1,2}:\d{2}/.test(mentionQuery)) {
                hideMentionSuggestions();
            } else {
                const filtered =
                    mentionQuery === ""
                        ? allUsers
                        : allUsers.filter(
                            (u) =>
                                (u.name || "")
                                    .toLowerCase()
                                    .includes(mentionQuery.toLowerCase()) ||
                                u.email
                                    .toLowerCase()
                                    .includes(mentionQuery.toLowerCase())
                        );

                setFilteredUsers(filtered);
                if (filtered.length > 0) {
                    setShowMentionSuggestions(true);
                    // Hide command palette if it was showing
                    hideCommandPalette();
                } else {
                    hideMentionSuggestions();
                }
            }
            return;
        } else {
            hideMentionSuggestions();
        }

        // Check for $ command trigger
        const dollarMatch = beforeCursor.match(/\$([^$\s]*)$/);
        if (dollarMatch) {
            const commandText = dollarMatch[1];
            const startPos = beforeCursor.lastIndexOf("$");
            setCommandStartPos(startPos);

            const filtered =
                commandText === ""
                    ? commands
                    : commands.filter(
                        (cmd) =>
                            cmd.label
                                .toLowerCase()
                                .includes(commandText.toLowerCase()) ||
                            cmd.description
                                .toLowerCase()
                                .includes(commandText.toLowerCase())
                    );

            setFilteredCommands(filtered);

            if (filtered.length > 0) {
                setShowCommandPalette(true);
            } else {
                hideCommandPalette();
            }
        } else {
            hideCommandPalette();
        }
    };

    const handleEditorMount: OnMount = (editor, monaco) => {
        editorRef.current = editor;
        setMonacoInstance(monaco);
    };

    const handleSubmit = async () => {
        const commenterName = user?.name?.trim() || user?.email?.trim().split("@")[0];
        const text = editorRef.current?.getValue() ?? commentText;

        if (!commenterName || !text.trim()) {
            alert(
                "Cannot post comment: User name is missing or comment text is empty."
            );
            return;
        }

        try {
            const capturedTimestamp = !timed ? "" : drawingAttachment
                ? formatTime(drawingAttachment.timestamp)
                : timestampPills[0]?.timestamp ?? "";

            const newComment: any = {
                name: commenterName,
                timestamp: capturedTimestamp,
                text,
                revisionId: revision.id,
            };
            if (drawingAttachment) newComment.annotationId = drawingAttachment.id;
            if (!timed && imagePosition) newComment.imagePosition = imagePosition;
            if (!timed && modelViewpoint) newComment.modelViewpoint = modelViewpoint;

            // Threading: set parentId if replying
            if (replyingTo) {
                newComment.parentId = replyingTo.id;
            }

            // @Mentions: include mentioned user IDs
            if (pendingMentions.length > 0) {
                newComment.mentions = JSON.stringify(pendingMentions);
            }

            const created: RecordModel = await pb
                .collection("comments")
                .create(newComment);

            setComments((prev) => {
                // Deduplicate: the realtime subscription may have already added this
                if (prev.some((c) => c.id === (created as any).id)) return prev;
                return [...prev, created as unknown as Comment];
            });

            // Create notifications for each mentioned user
            for (const mentionedUserId of pb instanceof SharedReviewClient ? [] : pendingMentions) {
                try {
                    await pb.collection("notifications").create(
                        {
                            userId: mentionedUserId,
                            type: "mention",
                            message: `${commenterName} mentioned you in a comment on "${revision.title || "a revision"}"`,
                            revisionId: revision.id,
                            sourceUser: commenterName,
                            read: false,
                        },
                        { requestKey: null }
                    );
                } catch (notifErr) {
                    console.warn(
                        "Could not create mention notification:",
                        notifErr
                    );
                }
            }

            editorRef.current?.setValue("");
            setCommentText("");
            setTimestampPills([]);
            setAttachedDrawing(null);
            setImagePosition(null);
            setModelViewpoint(null);
            setPendingMentions([]);
            setReplyingTo(null);
        } catch (error: any) {
            console.error("Error saving comment:", error);
            alert(`Failed to post comment. Error: ${error.message}`);
        }
    };

    // Fetch comments from PocketBase when modal opens
    const fetchComments = useCallback(async () => {
        if (!revision.id) return;
        try {
            const res = await pb.collection("comments").getFullList({
                filter: `revisionId = "${revision.id}"`,
                sort: "created",
            });
            setComments(res);
        } catch (error) {
            console.error("Error fetching comments:", error);
        }
    }, [revision.id, pb]);

    // Realtime subscription for comments
    useEffect(() => {
        if (!revision.id || !showModal) return;

        return subscribeToRecords(pb, "comments", (data) => {
            const record = data.record;
            // Only process events for this revision
            if (record.revisionId !== revision.id) return;

            switch (data.action) {
                case "create":
                    setComments((prev) => {
                        // Deduplicate: skip if already in state (from local submit)
                        if (prev.some((c) => c.id === record.id))
                            return prev;
                        return [
                            ...prev,
                            record as unknown as Comment,
                        ];
                    });
                    break;
                case "update":
                    setComments((prev) =>
                        prev.map((c) =>
                            c.id === record.id
                                ? (record as unknown as Comment)
                                : c
                        )
                    );
                    break;
                case "delete":
                    setComments((prev) =>
                        prev.filter((c) => c.id !== record.id)
                    );
                    break;
            }
        }, undefined, fetchComments);
    }, [revision.id, showModal, pb, fetchComments]);

    // Reset command index when filtered commands change
    useEffect(() => {
        setSelectedCommandIndex(0);
    }, [filteredCommands]);

    // Reset mention index when filtered users change
    useEffect(() => {
        setSelectedMentionIndex(0);
    }, [filteredUsers]);

    // Keydown handler for command palette AND @mentions
    useEffect(() => {
        if (!editorRef.current || !monacoInstance) return;

        const editor = editorRef.current;

        const keydownHandler = (e: any) => {
            // Handle @mentions keyboard navigation
            if (showMentionSuggestions) {
                if (e.keyCode === monacoInstance.KeyCode.DownArrow) {
                    e.preventDefault();
                    setSelectedMentionIndex((prev) =>
                        prev < filteredUsers.length - 1 ? prev + 1 : 0
                    );
                    return;
                } else if (e.keyCode === monacoInstance.KeyCode.UpArrow) {
                    e.preventDefault();
                    setSelectedMentionIndex((prev) =>
                        prev > 0 ? prev - 1 : filteredUsers.length - 1
                    );
                    return;
                } else if (e.keyCode === monacoInstance.KeyCode.Enter) {
                    e.preventDefault();
                    if (filteredUsers[selectedMentionIndex]) {
                        selectMention(filteredUsers[selectedMentionIndex]);
                    }
                    return;
                } else if (e.keyCode === monacoInstance.KeyCode.Escape) {
                    e.preventDefault();
                    hideMentionSuggestions();
                    return;
                }
            }

            // Existing command palette handling
            if (!showCommandPalette) {
                if (e.key === "$") {
                    const position = editor.getPosition();
                    const model = editor.getModel();
                    if (!position || !model) return;

                    const line = model.getLineContent(position.lineNumber);
                    const beforeCursor = line.substring(
                        0,
                        position.column - 1
                    );
                    const dollarMatch = beforeCursor.match(/\$([^$\s]*)$/);
                    const startPos = beforeCursor.lastIndexOf("$");

                    setCommandStartPos(startPos);
                    const filtered =
                        dollarMatch && dollarMatch[1] !== ""
                            ? commands.filter(
                                (cmd) =>
                                    cmd.label
                                        .toLowerCase()
                                        .includes(
                                            dollarMatch[1].toLowerCase()
                                        ) ||
                                    cmd.description
                                        .toLowerCase()
                                        .includes(
                                            dollarMatch[1].toLowerCase()
                                        )
                            )
                            : commands;

                    setFilteredCommands(filtered);

                    if (filtered.length > 0) {
                        setShowCommandPalette(true);
                    }
                }
                return;
            }

            if (e.keyCode === monacoInstance.KeyCode.DownArrow) {
                e.preventDefault();
                setSelectedCommandIndex((prev) =>
                    prev < filteredCommands.length - 1 ? prev + 1 : 0
                );
            } else if (e.keyCode === monacoInstance.KeyCode.UpArrow) {
                e.preventDefault();
                setSelectedCommandIndex((prev) =>
                    prev > 0 ? prev - 1 : filteredCommands.length - 1
                );
            } else if (e.keyCode === monacoInstance.KeyCode.Enter) {
                e.preventDefault();
                if (filteredCommands[selectedCommandIndex]) {
                    executeCommand(filteredCommands[selectedCommandIndex]);
                }
            } else if (e.keyCode === monacoInstance.KeyCode.Escape) {
                e.preventDefault();
                hideCommandPalette();
            }
        };

        const disposable = editor.onKeyDown(keydownHandler);

        return () => {
            disposable.dispose();
        };
    }, [
        showCommandPalette,
        filteredCommands,
        selectedCommandIndex,
        showMentionSuggestions,
        filteredUsers,
        selectedMentionIndex,
        monacoInstance,
    ]);

    return {
        commentAtCurrentTime,
        attachMediaTime,
        comments,
        commentText,
        timestampPills,
        showCommandPalette,
        filteredCommands,
        selectedCommandIndex,
        timeRangeDuration,
        setTimeRangeDuration,
        handleEditorChange,
        handleEditorMount,
        handleSubmit,
        executeCommand,
        removePill,
        drawingAttachment,
        imagePosition,
        setImagePosition,
        modelViewpoint,
        attachViewpoint,
        removeViewpoint: () => setModelViewpoint(null),
        removeSurfacePin: () => setModelViewpoint(view => view && ({
            position: view.position, target: view.target, orientation: view.orientation,
        })),
        attachDrawing,
        removeDrawingAttachment: () => setAttachedDrawing(null),
        fetchComments,
        setComments,
        // @Mentions
        showMentionSuggestions,
        filteredUsers,
        selectedMentionIndex,
        selectMention,
        allUsers,
        // Threading
        replyingTo,
        setReplyingTo,
        cancelReply,
    };
}
