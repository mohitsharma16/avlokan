routerAdd("POST", "/api/avlokan/workspace/create", (event) => {
  const info = event.requestInfo();
  const { kind, id, parentId } = info.body;
  const name = typeof info.body.name === "string" ? info.body.name.trim() : "";
  const description = typeof info.body.description === "string" ? info.body.description.trim() : "";
  const collections = {
    client: { name: "clients" },
    project: { name: "projects", parent: "clients", relation: "client_projects" },
    asset: { name: "assets", parent: "projects", relation: "project_assets" },
  };
  if (typeof kind !== "string" || !Object.prototype.hasOwnProperty.call(collections, kind) ||
      typeof id !== "string" || !/^[a-z0-9]{15}$/.test(id) || !name) {
    throw new BadRequestError("Enter a name and try again.");
  }
  const target = collections[kind];
  let saved;
  event.app.runInTransaction((tx) => {
    const collection = tx.findCollectionByNameOrId(target.name);
    if (collection.createRule === null) throw new ForbiddenError("You don’t have permission to create this record.");

    let parent;
    let links = [];
    if (target.parent) {
      if (typeof parentId !== "string" || !parentId) throw new BadRequestError("Select a parent record first.");
      [parent] = tx.findRecordsByIds(target.parent, [parentId]);
      if (!parent || parent.collection().updateRule === null ||
          !tx.canAccessRecord(parent, info, parent.collection().updateRule)) {
        throw new ForbiddenError("You can’t add records to this parent.");
      }
      links = parent.getStringSlice(target.relation);
    }

    const [existing] = tx.findRecordsByIds(collection, [id]);
    const record = existing || new Record(collection);
    if (existing) {
      if (record.getString("name") !== name || (kind !== "asset" && record.getString("description") !== description) ||
          (parent && !links.includes(id))) {
        throw new ApiError(409, "This request ID is already in use.");
      }
    } else {
      record.id = id;
      record.set("name", name);
      if (kind !== "asset") record.set("description", description);
      tx.save(record);
    }

    if (!tx.canAccessRecord(record, info, collection.createRule)) {
      throw new ForbiddenError("You don’t have permission to create this record.");
    }
    if (parent && !existing) {
      parent.set(target.relation, [...links, id]);
      tx.save(parent);
    }
    saved = record.publicExport();
  });
  return event.json(200, saved);
}, $apis.requireAuth("users"));
