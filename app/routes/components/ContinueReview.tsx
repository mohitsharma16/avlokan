import { useEffect, useState } from "react";
import type PocketBase from "pocketbase";
import { useAuth } from "../contexts/AuthContext";
import type { AssetRevision } from "../types";
import { formatRevisionLabel } from "../utils/revisionVersion";
import AssetCard from "./AssetCard/AssetCard";
import { isStillImage, revisionMedia, workspaceMediaUrl } from "../utils/revisionMedia";

export interface ReviewLocation {
  clientId: string;
  projectId: string;
  revisionId: string;
}

export function readReviewLocation(key: string): ReviewLocation | null {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null");
    if (value && [value.clientId, value.projectId, value.revisionId].every(id => typeof id === "string" && id.length > 0)) return value;
  } catch {
    // Storage can be unavailable in private browsing.
  }
  return null;
}

async function loadReview(pb: PocketBase, location: ReviewLocation) {
  const options = { requestKey: null };
  const [client, project, revision] = await Promise.all([
    pb.collection("clients").getOne(location.clientId, { ...options, fields: "name,client_projects" }),
    pb.collection("projects").getOne(location.projectId, { ...options, fields: "name,project_assets" }),
    pb.collection("assets_revision").getOne<AssetRevision>(location.revisionId, options),
  ]);
  if (!client.client_projects?.includes(location.projectId) || !project.project_assets?.includes(revision.asset)) return null;
  const asset = await pb.collection("assets").getOne(revision.asset, { ...options, fields: "name" });
  const feedback = await pb.collection("comments").getList(1, 1, {
    ...options, filter: pb.filter("revisionId = {:id}", { id: revision.id }), sort: "-created", fields: "text",
  }).catch(() => null);
  return { revision, context: [client.name, project.name, asset.name] as string[], feedback: feedback?.items[0]?.text as string | undefined };
}

type Review = NonNullable<Awaited<ReturnType<typeof loadReview>>>;

export default function ContinueReview({ location, refresh }: { location: ReviewLocation; refresh: number }) {
  const { pb } = useAuth();
  const [review, setReview] = useState<Review | null>(null);
  const [request, setRequest] = useState<"preview" | "open">("preview");
  const [showViewer, setShowViewer] = useState(false);

  useEffect(() => {
    let active = true;
    loadReview(pb, location).then(result => {
      if (!active) return;
      setReview(result);
      setShowViewer(Boolean(result) && request === "open");
    }).catch(() => { if (active) setReview(null); });
    return () => { active = false; };
  }, [pb, location, refresh, request]);

  if (!review) return null;
  const { revision, context, feedback } = review;
  const label = formatRevisionLabel(revision.versionNumber);
  const media = revisionMedia(pb, revision);

  return (
    <section aria-label="Continue reviewing">
      <button type="button" className="av-surface av-surface-interactive flex w-full items-center gap-4 p-4 text-left"
        onClick={() => setRequest("open")}>
        <span aria-hidden="true" className="av-mono relative grid aspect-video w-24 shrink-0 place-items-center overflow-hidden rounded-md bg-black text-white">
          {label}
          {revision.thumbnail || (isStillImage(media.type) && media.url) ? (
            <img alt="" src={revision.thumbnail ? workspaceMediaUrl(revision.id, "thumbnail") : media.url} draggable={false}
              className="absolute inset-0 h-full w-full object-contain"
              onError={e => { e.currentTarget.hidden = true; }} />
          ) : media.type === "video" && media.url && (
            <video src={media.url + "#t=0.001"} muted playsInline preload="metadata"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-0"
              onLoadedData={e => { e.currentTarget.style.opacity = "1"; }}
              onError={e => { e.currentTarget.style.opacity = "0"; }} />
          )}
        </span>
        <span className="min-w-0">
          <span className="av-eyebrow block">Continue reviewing</span>
          <strong className="block truncate">{revision.title || "Untitled revision"} · {label}</strong>
          <span className="block truncate text-sm">{context.join(" / ")}</span>
          {feedback && <span className="block truncate text-sm text-(--color-text-secondary)">Latest feedback · {feedback}</span>}
        </span>
      </button>
      {showViewer && <AssetCard revision={revision} context={context} initiallyOpen onClose={() => {
        setShowViewer(false);
        setRequest("preview");
      }} />}
    </section>
  );
}
