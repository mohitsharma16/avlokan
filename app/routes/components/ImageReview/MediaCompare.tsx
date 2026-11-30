import type { AssetRevision } from "../../types";
import type { revisionMedia } from "../../utils/revisionMedia";
import { formatRevisionLabel } from "../../utils/revisionVersion";
import { useModalHistory } from "../../hooks/useModalHistory";
import { ImageSurface } from "./ImageSurface";
import { ModelPreview } from "../ModelReview/ModelPreview";

interface ComparisonSide {
  revision: AssetRevision;
  media: ReturnType<typeof revisionMedia>;
}

export function MediaCompare({ sides, onClose }: { sides: [ComparisonSide, ComparisonSide]; onClose: () => void }) {
  useModalHistory(true, onClose, "image-compare");

  return (
    <div role="dialog" aria-modal="true" aria-label="Compare revisions"
      className="fixed inset-0 z-[200] flex min-h-0 flex-col bg-(--color-bg)">
      <header className="flex items-center justify-between gap-4 border-b border-(--color-border) p-3">
        <h2 className="m-0 text-lg">Compare revisions</h2>
        <button type="button" className="av-btn av-btn-secondary" onClick={onClose}>Close comparison</button>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-2 gap-2 p-2 sm:gap-4 sm:p-4">
        {sides.map(({ revision, media }) => (
          <section key={revision.id} aria-label={formatRevisionLabel(revision.versionNumber)} className="flex min-w-0 flex-col gap-2">
            <h3 className="m-0 text-sm">
              <span className="av-mono mr-2">{formatRevisionLabel(revision.versionNumber)}</span>{revision.title}
            </h3>
            {media.type === "video" ? (
              <video src={media.url || undefined} controls controlsList="nodownload" playsInline
                className="min-h-0 w-full flex-1 bg-black object-contain" />
            ) : media.type === "audio" ? (
              <audio src={media.url || undefined} controls controlsList="nodownload" preload="metadata"
                aria-label={revision.title || "Audio playback"} className="mt-2 w-full" />
            ) : media.type === "model" ? (
              <ModelPreview src={media.url} title={revision.title || "Revision"} />
            ) : (
              <ImageSurface src={media.url} svg={media.type === "svg"} title={revision.title || "Revision"} />
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
