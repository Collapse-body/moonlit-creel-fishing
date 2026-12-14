// Tiny WebAudio synth — no assets, created on first user gesture.
let ctx = null;
function ac() {
  if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
function tone(freq, dur, type = 'sine', vol = 0.12, slide = 0, delay = 0) {
  const c = ac(); if (!c) return;
  const t = c.currentTime + delay;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.1, delay = 0) {
  const c = ac(); if (!c) return;
  const t = c.currentTime + delay;
  const buf = c.createBuffer(1, c.sampleRate * dur, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = c.createBufferSource(); src.buffer = buf;
  const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
  const g = c.createGain(); g.gain.value = vol;
  src.connect(f).connect(g).connect(c.destination); src.start(t);
}
export const sfx = {
  cast()  { noise(0.25, 0.05); tone(700, 0.25, 'sine', 0.04, -450); },
  splash(){ noise(0.3, 0.14); },
  bite()  { tone(1180, 0.09, 'square', 0.06); tone(1180, 0.09, 'square', 0.06, 0, 0.13); },
  hook()  { tone(520, 0.15, 'triangle', 0.14, 380); noise(0.2, 0.1); },
  snap()  { tone(220, 0.3, 'sawtooth', 0.1, -160); noise(0.15, 0.12); },
  caught(){ [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.22, 'triangle', 0.12, 0, i * 0.09)); noise(0.35, 0.08); },
  coin()  { tone(1568, 0.12, 'square', 0.05); tone(2093, 0.2, 'square', 0.05, 0, 0.07); },
  buy()   { [784, 988, 1319].forEach((f, i) => tone(f, 0.16, 'triangle', 0.1, 0, i * 0.07)); },
  click() { tone(660, 0.06, 'triangle', 0.06); },
  dayEnd(){ [392, 494, 587, 784].forEach((f, i) => tone(f, 0.35, 'sine', 0.1, 0, i * 0.14)); },
};
