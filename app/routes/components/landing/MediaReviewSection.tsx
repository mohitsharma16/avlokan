import { useRef } from "react";
import { motion, useScroll, useTransform } from "framer-motion";
import { revisionFormatsFor } from "../../utils/revisionMedia";
import { useReducedMotion } from "../motion/useReducedMotion";
import { landingPreviews } from "./LandingMediaPreviews";

const chapters = [
  { kind: "video", label: "Video", formats: revisionFormatsFor("video"),
    title: "Find the exact frame.", description: "Draw on a frame, leave timecoded feedback, and compare cuts." },
  { kind: "images", label: "Images", formats: revisionFormatsFor("image", "svg"),
    title: "Point to the detail.", description: "Pin feedback to an image or sketch directly on the artwork." },
  { kind: "audio", label: "Audio", formats: revisionFormatsFor("audio"),
    title: "Hear the moment.", description: "Scrub the waveform and mark the moment that needs attention." },
  { kind: "models", label: "3D models", formats: revisionFormatsFor("model"),
    title: "Inspect every angle.", description: "Orbit the model, pin feedback to its surface, and return to a saved view." },
] as const;

function MediaChapter({ chapter }: { chapter: typeof chapters[number] }) {
  const scene = useRef<HTMLElement>(null);
  const reducedMotion = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: scene, offset: ["start end", "end start"] });
  const scale = useTransform(scrollYProgress, [0, 0.42, 0.82], [1.08, 1, 1.025]);
  const mediaOpacity = useTransform(scrollYProgress, [0.06, 0.42], [0.7, 1]);
  const opacity = useTransform(scrollYProgress, [0.22, 0.45], [0.35, 1]);
  const y = useTransform(scrollYProgress, [0.22, 0.45], [24, 0]);
  const heading = `media-${chapter.kind}-heading`;
  const Preview = landingPreviews[chapter.kind];
  return (
    <article id={`media-${chapter.kind}`} ref={scene} aria-labelledby={heading}
      className={`av-media-chapter av-media-chapter--${chapter.kind}${Preview ? " av-media-chapter--preview" : ""}`}>
      <div className="av-media-screen">
        {Preview && (
          <div className="av-media-visual">
            <motion.div className="av-media-art" style={reducedMotion ? undefined : { scale, opacity: mediaOpacity }}>
              <Preview />
            </motion.div>
          </div>
        )}
        <motion.div className="av-media-copy" style={Preview && !reducedMotion ? { opacity, y } : undefined}>
          <p className="av-media-extensions av-mono">{chapter.label} <span aria-hidden="true">/</span> {chapter.formats}</p>
          <h3 id={heading}>{chapter.title}</h3>
          <p className="av-lede">{chapter.description}</p>
        </motion.div>
      </div>
    </article>
  );
}

export function MediaReviewSection() {
  return (
    <section id="media-formats" className="av-media-formats" aria-labelledby="media-formats-title">
      <div className="av-media-intro">
        <h2 id="media-formats-title" className="av-h2">What you can review</h2>
        <nav className="av-media-links" aria-label="Media review chapters">
          {chapters.map(chapter => (
            <a key={chapter.kind} className="av-nav-link" href={`#media-${chapter.kind}`}>{chapter.label}</a>
          ))}
        </nav>
      </div>
      {chapters.map(chapter => <MediaChapter key={chapter.kind} chapter={chapter} />)}
    </section>
  );
}
