onRecordCreateRequest((event) => {
  if (!event.auth) throw new UnauthorizedError("Sign in to create an invitation.");
  const record = event.record;
  const recipient = record.getString("recipientEmail").trim().toLowerCase();
  if (!recipient) throw new BadRequestError("Enter the intended reviewer's email address.");

  record.set("recipientEmail", recipient);
  record.set("createdBy", event.auth.id);
  record.set("token", $security.randomString(48));
  record.set("expires", Date.now() + 60 * 60 * 1000);
  record.set("revoked", false);
  record.set("verificationHash", "");
  record.set("verificationSentAt", 0);
  record.set("verificationExpires", 0);
  record.set("verificationAttempts", 0);
  return event.next();
}, "share_links");

routerAdd("POST", "/api/avlokan/share-links/{id}/verification", (event) => {
  const body = event.requestInfo().body;
  const linkId = event.request.pathValue("id");
  const sending = body.action === "send";
  if ((!sending && body.action !== "verify") || !/^[A-Za-z0-9_-]{43}$/.test(body.hash || "") ||
    (sending && !/^\d{8}$/.test(body.code || ""))) {
    throw new BadRequestError("Invalid verification request.");
  }

  let status = 403;
  event.app.runInTransaction((tx) => {
    const link = tx.findRecordById("share_links", linkId);
    const now = Date.now();
    const expires = link.getFloat("expires");
    if (link.getBool("revoked") || expires <= now || link.getString("token") !== body.token ||
      link.getString("revisionId") !== body.revisionId || !body.email ||
      link.getString("recipientEmail") !== body.email) return;

    if (sending) {
      if (now - link.getFloat("verificationSentAt") < 60_000) {
        status = 429;
        return;
      }
      link.set("verificationHash", body.hash);
      link.set("verificationSentAt", now);
      link.set("verificationExpires", Math.min(now + 10 * 60 * 1000, expires));
      link.set("verificationAttempts", 0);
      tx.save(link);
      status = 200;
      return;
    }

    const hash = link.getString("verificationHash");
    const attempts = link.getInt("verificationAttempts");
    if (!hash || now >= link.getFloat("verificationExpires") || attempts >= 5) return;
    if ($security.equal(hash, body.hash)) {
      link.set("verificationHash", "");
      link.set("verificationExpires", 0);
      status = 200;
    } else {
      link.set("verificationAttempts", attempts + 1);
    }
    tx.save(link);
  });

  if (sending && status === 200) {
    const { senderAddress, senderName } = event.app.settings().meta;
    try {
      event.app.newMailClient().send(new MailerMessage({
        from: { address: senderAddress, name: senderName },
        to: [{ address: body.email }],
        subject: "Your Avlokan review verification code",
        text: "Your verification code is " + body.code + ". Enter it on the Avlokan review page within 10 minutes.",
      }));
    } catch {
      // Clear the reservation on delivery failure so the reviewer can retry.
      event.app.runInTransaction((tx) => {
        const link = tx.findRecordById("share_links", linkId);
        if (link.getString("verificationHash") !== body.hash) return;
        link.set("verificationHash", "");
        link.set("verificationSentAt", 0);
        link.set("verificationExpires", 0);
        tx.save(link);
      });
      throw new ApiError(503, "Could not send the verification email.");
    }
  }
  return event.json(status, { verified: !sending && status === 200 });
}, $apis.requireSuperuserAuth());
