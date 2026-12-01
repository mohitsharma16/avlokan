migrate((app) => {
  const annotations = app.findCollectionByNameOrId("annotations");
  annotations.fields.add(new NumberField({ name: "editVersion", min: 0, onlyInt: true }));
  annotations.fields.add(new TextField({ name: "mutationId", max: 15 }));
  annotations.fields.add(new TextField({ name: "authorId", max: 100 }));
  annotations.fields.add(new BoolField({ name: "deleted" }));
  const readAccess = "(@request.auth.id != '' || editVersion = 0)";
  for (const key of ["listRule", "viewRule"]) {
    if (annotations[key] != null) {
      const rule = String(annotations[key]);
      annotations[key] = rule ? "(" + rule + ") && " + readAccess : readAccess;
    }
  }
  app.save(annotations);
}, (app) => {
  const annotations = app.findCollectionByNameOrId("annotations");
  const readAccess = "(@request.auth.id != '' || editVersion = 0)";
  for (const key of ["listRule", "viewRule"]) {
    const rule = String(annotations[key]);
    if (rule === readAccess) annotations[key] = "";
    else if (rule.endsWith(") && " + readAccess)) {
      annotations[key] = rule.slice(1, -(") && " + readAccess).length);
    }
  }
  for (const field of ["editVersion", "mutationId", "authorId", "deleted"]) {
    annotations.fields.removeByName(field);
  }
  app.save(annotations);
});
