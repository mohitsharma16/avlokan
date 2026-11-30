const revisionVideoMimes = ["video/mp4", "video/quicktime", "video/x-matroska", "video/matroska"];

migrate((app) => {
  const revisions = app.findCollectionByNameOrId("assets_revision");
  // Keep the existing file field and collection ID so stored files and URLs survive.
  revisions.fields.getByName("video").mimeTypes = revisionVideoMimes.concat([
    "image/png", "image/jpeg", "image/webp", "image/svg+xml",
  ]);
  revisions.fields.add(new SelectField({ name: "mediaType", values: ["video", "image", "svg"], maxSelect: 1 }));
  app.save(revisions);
  app.db().newQuery("UPDATE assets_revision SET mediaType = 'video' WHERE mediaType = ''").execute();
  revisions.fields.getByName("mediaType").required = true;
  app.save(revisions);

  const comments = app.findCollectionByNameOrId("comments");
  comments.fields.add(new JSONField({ name: "imagePosition", maxSize: 1024 }));
  app.save(comments);
}, (app) => {
  const revisions = app.findCollectionByNameOrId("assets_revision");
  if (app.findRecordsByFilter(revisions, "mediaType != 'video'", "", 1, 0).length) {
    throw new Error("Export the image and SVG revisions before rolling back typed media.");
  }
  revisions.fields.removeByName("mediaType");
  revisions.fields.getByName("video").mimeTypes = revisionVideoMimes.slice(0, 3);
  app.save(revisions);
  const comments = app.findCollectionByNameOrId("comments");
  comments.fields.removeByName("imagePosition");
  app.save(comments);
});
