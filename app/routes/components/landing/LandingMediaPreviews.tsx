import { useEffect, useId, useRef, useState } from "react";
import { useInView } from "framer-motion";
import { formatFeedbackTime } from "../../utils/reviewFeedback";
import { useWaveform } from "../AudioReview/useWaveform";
import { ModelPreview } from "../ModelReview/ModelPreview";
import { useReducedMotion } from "../motion/useReducedMotion";

const samples = {
  video: import.meta.env.VITE_LANDING_VIDEO_URL?.trim() || "",
  image: import.meta.env.VITE_LANDING_IMAGE_URL?.trim() || "",
  audio: import.meta.env.VITE_LANDING_AUDIO_URL?.trim() || "",
  model: import.meta.env.VITE_LANDING_MODEL_URL?.trim() || "",
};

export const landingPreviews = {
  video: samples.video ? VideoSample : undefined,
  images: samples.image ? CampaignImage : undefined,
  audio: samples.audio ? AudioSample : undefined,
  models: samples.model ? CompassSample : undefined,
};

function VideoSample() {
  const video = useRef<HTMLVideoElement>(null);
  const visible = useInView(video, { amount: 0.55 });
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const player = video.current;
    if (!player) return;
    if (visible && !reducedMotion) void player.play().catch(() => {});
    if (!visible) player.pause();
    return () => player.pause();
  }, [visible, reducedMotion]);

  return (
    <video ref={video} className="av-media-video" src={samples.video} poster={samples.image || undefined}
      aria-label="Northwind Spring Spot video sample" controls muted loop playsInline preload="none" />
  );
}

function CampaignImage() {
  const [open, setOpen] = useState(false);
  const noteId = useId();
  return (
    <div className="av-media-image">
      <img src={samples.image} alt="Copper trail compass on a rock overlooking an alpine sunrise" loading="lazy" width="1440" height="960" />
      <button type="button" className="av-media-image-pin" aria-label={open ? "Hide image feedback" : "Show image feedback"}
        aria-controls={noteId} aria-expanded={open} onClick={() => setOpen(!open)}>1</button>
      <p id={noteId} className="av-media-image-note" hidden={!open}>Lift the shadow on the dial.</p>
    </div>
  );
}

function AudioSample() {
  const sample = useRef<HTMLDivElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const visible = useInView(sample, { amount: 0.4 });
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [failed, setFailed] = useState(false);
  const { peaks } = useWaveform(samples.audio, visible);
  const color = useId();
  const elapsed = Math.min(duration, Math.floor(time));
  const progress = duration > 0 ? Math.min(time / duration, 1) : 0;

  useEffect(() => {
    if (!visible) audio.current?.pause();
  }, [visible]);

  const path = peaks.length === 0 ? "M0 50H240" : peaks.map((peak, index) => {
    const amplitude = Math.max(0.8, peak * 44);
    return `M${index + 0.5} ${50 - amplitude}v${amplitude * 2}`;
  }).join("");

  function togglePlayback() {
    const player = audio.current;
    if (!player) return;
    if (player.paused) void player.play().catch(() => setFailed(true));
    else player.pause();
  }

  return (
    <div ref={sample} className="av-media-audio">
      <audio ref={audio} src={samples.audio} preload={visible ? "metadata" : "none"} onPlay={() => { setPlaying(true); setFailed(false); }}
        onLoadedMetadata={event => {
          const length = event.currentTarget.duration;
          if (Number.isFinite(length)) setDuration(length);
        }}
        onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} onError={() => setFailed(true)}
        onTimeUpdate={event => setTime(event.currentTarget.currentTime)} />
      <div className="av-media-waveform">
        <svg aria-hidden="true" viewBox="0 0 240 100" preserveAspectRatio="none">
          <defs>
            <linearGradient id={color}>
              <stop offset={progress} stopColor="var(--color-accent)" />
              <stop offset={progress} stopColor="#9c8281" />
            </linearGradient>
          </defs>
          <path d={path} fill="none" stroke={`url(#${color})`} strokeWidth=".65" />
        </svg>
        <span aria-hidden="true" style={{ left: `clamp(0px, ${progress * 100}%, calc(100% - 1px))` }} />
        <input type="range" min={0} max={duration} step={0.02} value={time} disabled={!duration} aria-label="Seek audio sample"
          aria-valuetext={`${formatFeedbackTime(elapsed)} of ${formatFeedbackTime(duration)}`} onChange={event => {
            const nextTime = Number(event.currentTarget.value);
            if (audio.current) audio.current.currentTime = nextTime;
            setTime(nextTime);
          }} />
      </div>
      <div className="av-media-audio-controls">
        <button type="button" className="av-btn av-btn-primary av-btn-sm" onClick={togglePlayback}>
          <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="currentColor">
            {playing ? <path d="M4 3h3v10H4zm5 0h3v10H9z" /> : <path d="M5 3l8 5-8 5z" />}
          </svg>
          {playing ? "Pause sample" : "Play sample"}
        </button>
        <span className="av-mono">{formatFeedbackTime(elapsed)} / {formatFeedbackTime(duration)}</span>
      </div>
      {failed && <p role="status">Couldn’t play the audio sample. Try again.</p>}
    </div>
  );
}

function CompassSample() {
  const sample = useRef<HTMLDivElement>(null);
  const inView = useInView(sample, { amount: 0.2, margin: "180px 0px" });
  return (
    <div ref={sample} className="av-media-model">
      {inView && <ModelPreview src={samples.model} title="Northwind trail compass" showcase />}
    </div>
  );
}
