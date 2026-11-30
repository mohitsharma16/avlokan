import { useEffect, useState } from "react";

const BUCKET_COUNT = 240;

function audioPeaks(buffer: AudioBuffer) {
  const peaks = Array<number>(BUCKET_COUNT).fill(0);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel);
    for (let bucket = 0; bucket < BUCKET_COUNT; bucket++) {
      const start = Math.floor(bucket * samples.length / BUCKET_COUNT);
      const end = Math.floor((bucket + 1) * samples.length / BUCKET_COUNT);
      let peak = peaks[bucket];
      for (let index = start; index < end; index++) peak = Math.max(peak, Math.abs(samples[index]));
      peaks[bucket] = peak;
    }
  }
  const max = Math.max(...peaks) || 1;
  return peaks.map(peak => peak / max);
}

export function useWaveform(src: string, ready: boolean) {
  const [result, setResult] = useState<{ peaks: number[]; failed: boolean }>({ peaks: [], failed: false });

  useEffect(() => {
    if (!src || !ready) return;
    const controller = new AbortController();
    setResult({ peaks: [], failed: false });

    async function decode() {
      const response = await fetch(src, { signal: controller.signal });
      if (!response.ok) throw new Error("Audio is unavailable.");
      const bytes = await response.arrayBuffer();
      if (controller.signal.aborted) return;
      // Decode at a low sample rate because the waveform only needs amplitude peaks.
      const context = new OfflineAudioContext(1, 1, 8000);
      const audio = await context.decodeAudioData(bytes);
      if (!controller.signal.aborted) setResult({ peaks: audioPeaks(audio), failed: false });
    }

    decode().catch(() => {
      if (!controller.signal.aborted) setResult({ peaks: [], failed: true });
    });
    return () => controller.abort();
  }, [src, ready]);

  return result;
}
