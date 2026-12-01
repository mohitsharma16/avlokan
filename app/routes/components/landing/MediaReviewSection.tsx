import { ReviewMarker } from "../ReviewMarker";
import { revisionFormatsFor } from "../../utils/revisionMedia";
import { SpringSpotFrame, springSpot } from "./SpringSpotFrame";

const waveform = [
  12, 21, 32, 22, 42, 58, 46, 30, 25, 13, 33, 47, 74, 94, 64, 44,
  32, 18, 37, 62, 82, 56, 33, 47, 65, 96, 73, 51, 29, 17, 32, 54,
  66, 43, 34, 22, 41, 55, 35, 24, 16, 24, 18, 9,
];

const media = [
  {
    title: "Video",
    formats: revisionFormatsFor("video"),
    description: "Draw on a frame, leave timestamped feedback, and compare cuts.",
    preview: (
      <div className="av-format-preview av-format-video">
        <SpringSpotFrame rev={2} />
        <span className="av-format-cue av-mono">{springSpot.time}</span>
        <span className="av-format-track"><span /></span>
      </div>
    ),
  },
  {
    title: "Images",
    formats: revisionFormatsFor("image", "svg"),
    description: "Zoom in, pin comments to details, and sketch directly on the artwork.",
    preview: (
      <div className="av-format-preview av-format-image av-grid-bg">
        <div className="av-format-artwork">
          <SpringSpotFrame rev={2} />
          <span className="av-format-pin av-mono">1</span>
        </div>
      </div>
    ),
  },
  {
    title: "Audio",
    formats: revisionFormatsFor("audio"),
    description: "Scrub the waveform and leave feedback at the exact moment you hear it.",
    preview: (
      <div className="av-format-preview av-format-audio">
        <div className="av-format-waveform">
          {waveform.map((height, index) => <span key={index} style={{ height: `${height}%` }} />)}
          <span className="av-format-playhead" />
        </div>
        <span className="av-format-cue av-mono"><ReviewMarker kind="comment" /> 00:14</span>
      </div>
    ),
  },
  {
    title: "3D models",
    formats: `${revisionFormatsFor("model")} (binary glTF)`,
    description: "Orbit the model, pin feedback to its surface, and reopen the saved camera view.",
    preview: (
      <div className="av-format-preview av-format-model av-grid-bg">
        <div className="av-format-object">
          <div className="av-format-object-front"><span>NW</span><span className="av-format-pin av-mono">1</span></div>
          <div className="av-format-object-side" />
          <div className="av-format-object-top" />
        </div>
        <span className="av-format-cue av-mono">Saved view</span>
      </div>
    ),
  },
];

export function MediaReviewSection() {
  return (
    <section id="media-formats" className="av-media-formats" aria-labelledby="media-formats-title">
      <h2 id="media-formats-title" className="av-h2">What you can review</h2>
      <ul className="av-format-list">
        {media.map(({ title, formats, description, preview }) => (
          <li key={title} className="av-format-card">
            <div aria-hidden="true">{preview}</div>
            <div className="av-format-copy">
              <h3>{title}</h3>
              <p className="av-format-extensions av-mono">{formats}</p>
              <p>{description}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
