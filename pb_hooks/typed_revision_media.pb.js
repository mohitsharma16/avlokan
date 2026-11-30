const enforceSingleRevisionFile = (event) => {
  const files = event.requestEvent.request.multipartForm?.file;
  if (files) {
    const count = ["video", "video+", "+video"].reduce((total, field) =>
      total + (files[field]?.length || 0), 0);
    if (count > 1) throw new BadRequestError("Choose one file per revision.");
  }
  event.next();
};
onRecordCreateRequest(enforceSingleRevisionFile, "assets_revision");
onRecordUpdateRequest(enforceSingleRevisionFile, "assets_revision");

onRecordValidate((event) => {
  const record = event.record;
  const originalType = record.isNew() ? "" : record.original().getString("mediaType");
  const uploads = record.getUnsavedFiles("video");
  if (uploads.length > 1) throw new BadRequestError("Choose one file per revision.");
  const upload = uploads[0];
  if (upload) {
    const extension = upload.originalName.toLowerCase().split(".").pop();
    const formats = {
      mp4: ["video", ["video/mp4"]],
      mov: ["video", ["video/quicktime"]],
      qt: ["video", ["video/quicktime"]],
      mkv: ["video", ["video/x-matroska", "video/matroska"]],
      png: ["image", ["image/png"]],
      jpg: ["image", ["image/jpeg"]],
      jpeg: ["image", ["image/jpeg"]],
      webp: ["image", ["image/webp"]],
      svg: ["svg", ["image/svg+xml"]],
      mp3: ["audio", ["audio/mpeg", "audio/mp3", "audio/x-mp3"]],
      wav: ["audio", ["audio/wav", "audio/wave", "audio/x-wav", "audio/vnd.wave"]],
      glb: ["model", ["model/gltf-binary"]],
    };
    const format = Object.prototype.hasOwnProperty.call(formats, extension) ? formats[extension] : null;
    if (!format || (originalType && originalType !== format[0]) ||
        (record.getString("mediaType") && record.getString("mediaType") !== format[0])) {
      throw new BadRequestError("Choose a supported file matching the revision type.");
    }
    const storedField = record.collection().fields.getByName("video");
    const uploadLimit = storedField.maxSize || 5 * 1024 * 1024;
    const maxSize = format[0] === "svg" ? Math.min(uploadLimit, 5 * 1024 * 1024) : uploadLimit;
    if (upload.size > maxSize) {
      throw new BadRequestError(format[0] === "svg" ? "Export an SVG under 5 MB and try again." : "This file exceeds the revision upload size limit.");
    }
    const field = new FileField({ name: "video", required: true, maxSelect: 1, mimeTypes: format[1], maxSize });
    try {
      field.validateValue(event.context, event.app, record);
    } catch (_) {
      throw new BadRequestError("File content does not match its extension. Export a supported file and try again.");
    }
    record.set("mediaType", format[0]);
  } else if (originalType && originalType !== record.getString("mediaType")) {
    throw new BadRequestError("The media type of a saved revision cannot change.");
  }
  event.next();
}, "assets_revision");

onFileDownloadRequest((event) => {
  if (event.record.getString("mediaType") !== "svg") return event.next();
  const headers = event.requestEvent.response.header();
  // Keep a direct file URL in a sandbox as well as using image-only embeds in Avlokan.
  headers.set("Content-Security-Policy", "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:");
  headers.set("X-Content-Type-Options", "nosniff");
  event.next();
}, "assets_revision");
