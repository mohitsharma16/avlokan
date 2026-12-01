onRecordCreateRequest((event) => {
  const record = event.record;
  const canvasData = JSON.parse(record.getString("canvasData") || "{}");
  if (!record.getInt("editVersion")) {
    if (record.getBool("deleted") || record.getString("mutationId") || record.getString("authorId")) {
      throw new BadRequestError("Invalid drawing version.");
    }
    if (canvasData?.kind !== "image" && !event.auth) {
      throw new UnauthorizedError("Sign in to save this drawing.");
    }
    return event.next();
  }
  if (!event.auth) throw new UnauthorizedError("Sign in to save this drawing.");
  if (record.getInt("editVersion") !== 1 || record.getBool("deleted") ||
    canvasData?.space !== "video" || !Array.isArray(canvasData.objects) || !canvasData.objects.length ||
    !/^[a-z0-9]{15}$/.test(record.getString("mutationId"))) {
    throw new BadRequestError("Invalid drawing version.");
  }
  if (!event.hasSuperuserAuth()) {
    record.set("authorId", event.auth.id);
    record.set("createdBy", event.auth.getString("name") || event.auth.getString("email"));
  }
  if (!record.getString("authorId")) throw new BadRequestError("A drawing author is required.");
  return event.next();
}, "annotations");

onRecordUpdateRequest((event) => {
  const record = event.record;
  const original = record.original();
  const canvasData = JSON.parse(original.getString("canvasData") || "{}");
  if (canvasData?.kind !== "image" && !event.auth) {
    throw new UnauthorizedError("Sign in to edit this drawing.");
  }
  return event.next();
}, "annotations");

onRecordUpdate((event) => {
  const app = event.app;
  try {
    app.runInTransaction((tx) => {
      const record = event.record;
      const saved = tx.findRecordById("annotations", record.id);
      const canvasData = JSON.parse(saved.getString("canvasData") || "{}");
      if (canvasData?.kind === "image" && !record.getInt("editVersion") && !saved.getInt("editVersion")) {
        event.app = tx;
        event.next();
        return;
      }
      if (record.getString("revisionId") !== saved.getString("revisionId") ||
        record.getFloat("timestamp") !== saved.getFloat("timestamp")) {
        throw new BadRequestError("The drawing's revision and frame are fixed.");
      }
      if (saved.getBool("deleted") || record.getInt("editVersion") !== saved.getInt("editVersion") + 1) {
        throw new ApiError(409, "The drawing has changed.");
      }
      if (!/^[a-z0-9]{15}$/.test(record.getString("mutationId")) ||
        record.getString("mutationId") === saved.getString("mutationId")) {
        throw new BadRequestError("Invalid drawing write identifier.");
      }
      const changes = JSON.parse(record.getString("canvasData") || "{}");
      if (!Array.isArray(changes?.objects) || changes.kind === "image" ||
        (!record.getBool("deleted") && !changes.objects.length)) {
        throw new BadRequestError("Invalid drawing data.");
      }
      record.set("authorId", saved.getString("authorId"));
      record.set("createdBy", saved.getString("createdBy"));
      event.app = tx;
      event.next();
    });
  } finally {
    event.app = app;
  }
}, "annotations");

onRecordDeleteRequest((event) => {
  const canvasData = JSON.parse(event.record.getString("canvasData") || "{}");
  if (event.record.getInt("editVersion") || canvasData?.kind !== "image") {
    throw new BadRequestError("Clear this drawing using its saved version.");
  }
  return event.next();
}, "annotations");
