migrate((app) => {
  const links = app.findCollectionByNameOrId("share_links");
  links.fields.add(new EmailField({ name: "recipientEmail" }));
  links.fields.add(new BoolField({ name: "revoked" }));
  links.fields.add(new TextField({ name: "verificationHash", max: 64, hidden: true }));
  for (const name of ["verificationSentAt", "verificationExpires", "verificationAttempts"]) {
    links.fields.add(new NumberField({ name, min: 0, onlyInt: true, hidden: true }));
  }
  app.save(links);

  // An invitation exposes the revision ID before the reviewer verifies their email.
  const revisions = app.findCollectionByNameOrId("assets_revision");
  const authenticated = "@request.auth.id != ''";
  for (const key of ["listRule", "viewRule"]) {
    if (revisions[key] == null) continue;
    const rule = String(revisions[key]);
    revisions[key] = rule ? "(" + rule + ") && " + authenticated : authenticated;
  }
  app.save(revisions);
}, (app) => {
  const revisions = app.findCollectionByNameOrId("assets_revision");
  const authenticated = "@request.auth.id != ''";
  for (const key of ["listRule", "viewRule"]) {
    const rule = String(revisions[key]);
    if (rule === authenticated) revisions[key] = "";
    else if (rule.endsWith(") && " + authenticated)) {
      revisions[key] = rule.slice(1, -(") && " + authenticated).length);
    }
  }
  app.save(revisions);

  const links = app.findCollectionByNameOrId("share_links");
  for (const name of ["recipientEmail", "revoked", "verificationHash", "verificationSentAt", "verificationExpires", "verificationAttempts"]) {
    links.fields.removeByName(name);
  }
  app.save(links);
});
