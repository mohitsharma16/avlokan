import { useId, useState } from "react";
import type { FormEvent } from "react";
import type PocketBase from "pocketbase";
import { Modal } from "../design";
import { generateShareLink } from "./utils";

export function ShareInvitation({
  pb, revisionId, onClose, insideReview,
}: { pb: PocketBase; revisionId: string; onClose: () => void; insideReview: boolean }) {
  const emailId = useId();
  const linkId = useId();
  const [email, setEmail] = useState("");
  const [link, setLink] = useState("");
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");

  async function createInvitation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSending(true);
    setMessage("");
    try {
      setLink(await generateShareLink(pb, revisionId, email.trim().toLowerCase()));
    } catch {
      setMessage("Could not create the invitation. Try again.");
    } finally {
      setSending(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setMessage("Invitation link copied.");
    } catch {
      setMessage("Select and copy the invitation link.");
    }
  }

  return (
    <Modal open onClose={onClose} title="Share review" maxWidth={440} trackHistory={!insideReview}>
      <div className="space-y-4 p-6">
        <h2 className="m-0 text-lg font-semibold">Share review</h2>
        {link ? (
          <div className="space-y-3">
            <p className="m-0 text-sm">Send this link to {email}. The invitation expires in one hour.</p>
            <label className="av-label" htmlFor={linkId}>Invitation link</label>
            <input id={linkId} className="av-input" value={link} readOnly onFocus={event => event.currentTarget.select()} />
            <button type="button" className="av-btn av-btn-primary" onClick={copyLink}>Copy link</button>
          </div>
        ) : (
          <form className="space-y-3" onSubmit={createInvitation}>
            <label className="av-label" htmlFor={emailId}>Reviewer email</label>
            <input id={emailId} className="av-input" type="email" autoComplete="email" value={email}
              onChange={event => setEmail(event.target.value)} maxLength={254} required />
            <p className="m-0 text-sm text-(--color-text-secondary)">The reviewer will verify this address before opening the review.</p>
            <button type="submit" className="av-btn av-btn-primary" disabled={sending}>
              {sending ? "Creating invitation…" : "Create invitation"}
            </button>
          </form>
        )}
        {message && <p className="mt-3 text-sm" role="status">{message}</p>}
        <button type="button" className="av-btn av-btn-ghost" onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}
