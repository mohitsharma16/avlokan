migrate((app) => {
  const revisions = app.findCollectionByNameOrId("assets_revision");
  const type = revisions.fields.getByName("mediaType");
  type.values = [...type.values, "model"];
  const source = revisions.fields.getByName("video");
  source.mimeTypes = [...source.mimeTypes, "model/gltf-binary"];
  app.save(revisions);

  const comments = app.findCollectionByNameOrId("comments");
  comments.fields.add(new JSONField({ name: "modelViewpoint", maxSize: 2048 }));
  app.save(comments);
}, (app) => {
  const revisions = app.findCollectionByNameOrId("assets_revision");
  if (app.findRecordsByFilter(revisions, "mediaType = 'model'", "", 1, 0).length) {
    throw new Error("Export the 3D revisions before rolling back GLB support.");
  }
  const type = revisions.fields.getByName("mediaType");
  type.values = type.values.filter(value => value !== "model");
  const source = revisions.fields.getByName("video");
  source.mimeTypes = source.mimeTypes.filter(value => value !== "model/gltf-binary");
  app.save(revisions);

  const comments = app.findCollectionByNameOrId("comments");
  comments.fields.removeByName("modelViewpoint");
  app.save(comments);
});
