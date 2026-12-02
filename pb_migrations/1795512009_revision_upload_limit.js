migrate((app) => {
  const revisions = app.findCollectionByNameOrId("assets_revision");
  const file = revisions.fields.getByName("video");
  if (file.maxSize !== 50 * 1024 * 1024) return;

  file.maxSize = 256 * 1024 * 1024;
  app.save(revisions);
});
