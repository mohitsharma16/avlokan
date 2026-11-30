const revisionAudioMimes = ["audio/mpeg", "audio/mp3", "audio/x-mp3", "audio/wav", "audio/wave", "audio/x-wav", "audio/vnd.wave"];

migrate((app) => {
  const revisions = app.findCollectionByNameOrId("assets_revision");
  const type = revisions.fields.getByName("mediaType");
  type.values = [...type.values, "audio"];
  const source = revisions.fields.getByName("video");
  source.mimeTypes = Array.from(new Set([...source.mimeTypes, ...revisionAudioMimes]));
  app.save(revisions);
}, (app) => {
  const revisions = app.findCollectionByNameOrId("assets_revision");
  if (app.findRecordsByFilter(revisions, "mediaType = 'audio'", "", 1, 0).length) {
    throw new Error("Export the audio revisions before rolling back audio support.");
  }
  const type = revisions.fields.getByName("mediaType");
  type.values = type.values.filter(value => value !== "audio");
  const source = revisions.fields.getByName("video");
  source.mimeTypes = source.mimeTypes.filter(value => !revisionAudioMimes.includes(value));
  app.save(revisions);
});
