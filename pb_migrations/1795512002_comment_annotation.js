migrate((app) => {
  const comments = app.findCollectionByNameOrId("comments");
  const annotations = app.findCollectionByNameOrId("annotations");
  comments.fields.add(new RelationField({
    name: "annotationId",
    collectionId: annotations.id,
    maxSelect: 1,
    required: false,
  }));
  app.save(comments);
}, (app) => {
  const comments = app.findCollectionByNameOrId("comments");
  comments.fields.removeByName("annotationId");
  app.save(comments);
});
