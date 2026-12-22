// Tiny WebAudio synth: engine hum that follows revs, pickup chimes, countdown
// beeps and a finish fanfare. No audio files; everything is oscillators.
// The context is only created after a user gesture (start click / key press).

let ctx = null;
let engineOsc = null, engineGain = null;
let muted = false;

export function ensureAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  engineOsc = ctx.createOscillator();
  engineOsc.type = 'sawtooth';
  engineOsc.frequency.value = 60;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass'; filter.frequency.value = 520;
  engineGain = ctx.createGain();
  engineGain.gain.value = 0;
  engineOsc.connect(filter).connect(engineGain).connect(ctx.destination);
  engineOsc.start();
}

export function setEngine(speedFrac, running) {
  if (!ctx || !engineOsc) return;
  const t = ctx.currentTime;
  engineOsc.frequency.setTargetAtTime(55 + speedFrac * 165, t, 0.06);
  engineGain.gain.setTargetAtTime(muted || !running ? 0 : 0.028 + speedFrac * 0.03, t, 0.09);
}

function tone(freq, dur, type = 'sine', vol = 0.12, delay = 0, slideTo = null) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t0); osc.stop(t0 + dur + 0.02);
}

export const sfx = {
  countBeep: () => tone(440, 0.16, 'square', 0.07),
  goBeep: () => tone(880, 0.42, 'square', 0.09),
  pickup: () => { tone(880, 0.1, 'sine', 0.12); tone(1318, 0.16, 'sine', 0.12, 0.07); },
  boost: () => tone(220, 0.45, 'sawtooth', 0.08, 0, 980),
  spin: () => tone(700, 0.5, 'triangle', 0.12, 0, 140),
  bump: () => tone(120, 0.12, 'triangle', 0.14),
  lap: () => { tone(659, 0.12, 'sine', 0.11); tone(988, 0.2, 'sine', 0.11, 0.1); },
  fanfare: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.34, 'triangle', 0.13, i * 0.14)),
  click: () => tone(660, 0.06, 'sine', 0.08),
};

export function toggleMute() { muted = !muted; return muted; }
export const isMuted = () => muted;
