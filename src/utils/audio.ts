/**
 * Tiny Web Audio synth — no audio files, no libraries.
 * Muting is module state so the canvas loop can call it without re-renders.
 */

let audioCtx: AudioContext | null = null;
let muted = false;

export function setMuted(value: boolean): void {
  muted = value;
}

function beep(
  freq: number,
  dur: number,
  type: OscillatorType = "sine",
  vol = 0.12,
): void {
  if (muted) return;
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return;
    audioCtx ??= new Ctor();
    if (audioCtx.state === "suspended") void audioCtx.resume();

    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + dur);
  } catch {
    // Audio is optional — degrade silently when unavailable.
  }
}

export const sfx = {
  flap: () => beep(520, 0.07, "square", 0.06),
  score: () => {
    beep(880, 0.09, "sine", 0.12);
    window.setTimeout(() => beep(1175, 0.12, "sine", 0.1), 90);
  },
  hit: () => beep(160, 0.25, "sawtooth", 0.15),
  setMuted,
};