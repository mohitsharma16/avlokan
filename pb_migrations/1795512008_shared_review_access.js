migrate((app) => {
  const authenticated = "@request.auth.id != ''";
  app.db().newQuery("CREATE TABLE avlokan_review_rule_backup (collection TEXT PRIMARY KEY, changes TEXT NOT NULL)").execute();
  const names = ["assets_revision", "comments", "tasks", "annotations", "notifications", "share_links",
    "users", "clients", "projects", "assets", "comment_users"];
  for (const collection of app.findAllCollections("base", "auth")) {
    if (!names.includes(collection.name)) continue;
    const changes = { rules: {}, files: [] };
    for (const key of ["listRule", "viewRule", "createRule", "updateRule", "deleteRule"]) {
      const rule = collection[key];
      if (rule == null || String(rule) === authenticated) continue;
      const next = String(rule) ? "(" + String(rule) + ") && " + authenticated : authenticated;
      changes.rules[key] = [String(rule), next];
      collection[key] = next;
    }
    if (collection.name === "assets_revision") {
      for (const field of collection.fields) {
        if (field.type() === "file" && !field.protected) {
          changes.files.push(field.name);
          field.protected = true;
        }
      }
    }
    app.save(collection);
    app.db().newQuery("INSERT INTO avlokan_review_rule_backup VALUES ({:id}, {:changes})")
      .bind({ id: collection.id, changes: JSON.stringify(changes) }).execute();
  }
}, (app) => {
  const rows = arrayOf(new DynamicModel({ collection: "", changes: "" }));
  app.db().newQuery("SELECT collection, changes FROM avlokan_review_rule_backup").all(rows);
  for (const row of rows) {
    const collection = app.findCollectionByNameOrId(row.collection);
    const changes = JSON.parse(row.changes);
    for (const [key, [original, applied]] of Object.entries(changes.rules)) {
      if (String(collection[key]) === applied) collection[key] = original;
    }
    for (const name of changes.files) {
      const field = collection.fields.getByName(name);
      if (field?.type() === "file") field.protected = false;
    }
    app.save(collection);
  }
  app.db().newQuery("DROP TABLE avlokan_review_rule_backup").execute();
});
