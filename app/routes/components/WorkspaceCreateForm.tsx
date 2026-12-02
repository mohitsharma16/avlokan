import { useId, useRef, useState, type FormEvent } from "react";
import { ClientResponseError, type RecordModel } from "pocketbase";
import { useAuth } from "../contexts/AuthContext";
import { createWorkspaceRecord, type WorkspaceCreationTarget } from "../services/createWorkspaceRecord";
import { Modal } from "./design";

interface WorkspaceCreateFormProps {
  target: WorkspaceCreationTarget;
  onClose: () => void;
  onCreated: (record: RecordModel) => void;
}

export default function WorkspaceCreateForm({ target, onClose, onCreated }: WorkspaceCreateFormProps) {
  const { pb } = useAuth();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const nameId = useId();
  const descriptionId = useId();
  const { kind } = target;
  const title = `New ${kind}`;

  function close() {
    if (!submitting.current) onClose();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Enter a name.");
      return;
    }

    submitting.current = true;
    setSaving(true);
    setError("");
    try {
      const record = await createWorkspaceRecord(pb, target, trimmedName, description.trim());
      onCreated(record);
    } catch (failure) {
      let message = `Couldn’t create the ${kind}. Try again.`;
      if (failure instanceof ClientResponseError) {
        if (failure.status === 401) message = "Sign in again to create this record.";
        if (failure.status === 403) message = failure.response.message || "You don’t have permission to create this record.";
        if (failure.status === 404) message = "Workspace creation is currently unavailable.";
      }
      setError(message);
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={close} title={title} maxWidth={480}>
      <form onSubmit={submit} style={{ display: "grid", gap: 18, padding: 24 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 650 }}>{title}</h2>
          {kind !== "client" && (
            <p style={{ margin: "4px 0 0", color: "var(--color-text-secondary)", overflowWrap: "anywhere" }}>
              {kind === "project" ? "Client" : "Project"} · {target.parent.name}
            </p>
          )}
        </div>
        <div>
          <label className="av-label" htmlFor={nameId}>Name</label>
          <input id={nameId} className="av-input" required value={name} onChange={event => setName(event.target.value)} disabled={saving} />
        </div>
        {kind !== "asset" && (
          <div>
            <label className="av-label" htmlFor={descriptionId}>Description (optional)</label>
            <textarea id={descriptionId} className="av-input" rows={3} value={description} onChange={event => setDescription(event.target.value)} disabled={saving} />
          </div>
        )}
        {error && <p role="alert" style={{ margin: 0, color: "var(--color-danger)" }}>{error}</p>}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="av-btn av-btn-secondary" onClick={close} disabled={saving}>Cancel</button>
          <button type="submit" className="av-btn av-btn-primary" disabled={saving}>
            {saving ? "Creating…" : `Create ${kind}`}
          </button>
        </div>
      </form>
    </Modal>
  );
}
