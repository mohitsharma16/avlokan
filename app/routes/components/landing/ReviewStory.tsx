import React, { useEffect, useRef } from "react";
import { useMotionValue } from "framer-motion";
import { ProductWindow } from "./ReviewScene";
import { useCinematic } from "../motion/useScrollProgress";

const CHAPTERS = [
  { id: "annotate", label: "Annotate", title: "Say exactly what needs to change.", body: "In the first cut of Spring Spot, NORTHWIND fades into the sunrise. Maya circles the title at 00:12 and asks for a darker sky.", start: 0.20, frame: 0.32 },
  { id: "act", label: "Act", title: "Feedback shouldn't stop at comments.", body: "Maya assigns the title change to Sarah. The task keeps the original comment and frame together.", start: 0.36, frame: 0.49 },
  { id: "revise", label: "Revise", title: "Every revision. One timeline.", body: "Compare the same frame at 00:12. R01 loses the pale title in the sky. In R02, Sarah darkens the sky behind the lettering.", start: 0.62, frame: 0.68 },
  { id: "ai", label: "Check", title: "Let AI catch what humans shouldn't have to.", body: "The contrast check revisits the marked title in R02. The white lettering now stands out against the sunrise.", start: 0.77, frame: 0.88 },
  { id: "done", label: "Close", title: "Every task resolved. Every revision on the record.", body: "Maya approves R02. Her original request and the revised frame stay with the cut.", start: 0.92, frame: 0.99 },
];

function ChapterPreview({ frame }: { frame: number }) {
  const progress = useMotionValue(frame);
  return <ProductWindow p={progress} />;
}

export function ReviewStory() {
  const cinematic = useCinematic();
  const chapters = useRef<HTMLDivElement>(null);
  const progress = useMotionValue(CHAPTERS[0].frame);

  useEffect(() => {
    if (!cinematic || !chapters.current) return;
    const blocks = Array.from(chapters.current.children);
    let pending = 0;

    const update = () => {
      pending = 0;
      const midpoint = window.innerHeight / 2;
      let index = blocks.length - 1;
      while (index > 0 && blocks[index].getBoundingClientRect().top > midpoint) index--;
      const bounds = blocks[index].getBoundingClientRect();
      const chapter = CHAPTERS[index];
      // Finish the transition early and hold the example while the visitor reads.
      const fraction = Math.min(1, Math.max(0, (midpoint - bounds.top) / (bounds.height * 0.4)));
      progress.set(chapter.start + fraction * (chapter.frame - chapter.start));
    };
    const schedule = () => {
      if (!pending) pending = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(pending);
    };
  }, [cinematic, progress]);

  return (
    <section id="story" className="av-review-story" aria-label="How a review works">
      <nav aria-label="Review chapters" className="av-review-links">
        {CHAPTERS.map(c => <a key={c.id} href={`#${c.id}`} className="av-nav-link">{c.label}</a>)}
      </nav>
      <div className="av-review-layout">
        <div ref={chapters}>
          {CHAPTERS.map(c => (
            <article key={c.id} id={c.id} className="av-review-chapter">
              <div>
                <p className="av-eyebrow">{c.label}</p>
                <h2 className="av-h2">{c.title}</h2>
                <p className="av-lede">{c.body}</p>
              </div>
              {!cinematic && <div className="av-review-inline" aria-hidden="true"><ChapterPreview frame={c.frame} /></div>}
            </article>
          ))}
        </div>
        <div className="av-review-stage" aria-hidden="true">
          {cinematic && <ProductWindow p={progress} />}
        </div>
      </div>
    </section>
  );
}

export default ReviewStory;
