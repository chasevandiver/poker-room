// Casino sounds, synthesised in the browser (no audio files). Off with the speaker button in the menu bar.
export type Sfx = 'chip' | 'card' | 'win' | 'bigwin' | 'spin' | 'dice' | 'bonus';
let ac: AudioContext | null = null;
export const isMuted = () => typeof localStorage !== 'undefined' && localStorage.getItem('casino:mute') === '1';
export const setMuted = (m: boolean) => { try { localStorage.setItem('casino:mute', m ? '1' : '0'); } catch { /* private mode */ } };

function ctx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ac ??= new AC();
  if (ac.state === 'suspended') ac.resume().catch(() => {});
  return ac;
}
function tone(a: AudioContext, f: number, at: number, dur: number, vol = 0.07, type: OscillatorType = 'sine', to?: number) {
  const o = a.createOscillator(), g = a.createGain(), t = a.currentTime + at;
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
}
function noise(a: AudioContext, at: number, dur: number, vol = 0.05, freq = 3000) {
  const n = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  s.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; g.gain.value = vol;
  s.connect(f).connect(g).connect(a.destination); s.start(a.currentTime + at);
}
export function sfx(kind: Sfx) {
  if (isMuted()) return;
  try { if (kind === 'win' || kind === 'bonus') navigator.vibrate?.(40); else if (kind === 'bigwin') navigator.vibrate?.([60, 40, 60, 40, 140]); else if (kind === 'chip') navigator.vibrate?.(8); } catch { /* no haptics here */ }
  let a: AudioContext | null = null;
  try { a = ctx(); } catch { return; }
  if (!a || a.state !== 'running') return; // browsers stay silent until the first tap
  switch (kind) {
    case 'chip': tone(a, 2100, 0, 0.05, 0.05, 'triangle'); tone(a, 3100, 0.03, 0.06, 0.04, 'triangle'); break;
    case 'card': noise(a, 0, 0.09, 0.07, 4200); break;
    case 'dice': for (let i = 0; i < 6; i++) noise(a, i * 0.07 + Math.random() * 0.02, 0.05, 0.07, 1500 + i * 150); break;
    case 'spin': for (let i = 0; i < 14; i++) tone(a, 900, i * 0.06 * (1 + i * 0.06), 0.03, 0.03, 'square'); break;
    case 'win': [523, 659, 784].forEach((f, i) => tone(a!, f, i * 0.09, 0.22, 0.06, 'triangle')); break;
    case 'bonus': [659, 880, 1175].forEach((f, i) => tone(a!, f, i * 0.07, 0.18, 0.05, 'sine')); break;
    case 'bigwin': [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(a!, f, i * 0.11, 0.3, 0.07, 'triangle')); for (let i = 0; i < 10; i++) tone(a, 2400 + (i % 3) * 400, 0.3 + i * 0.09, 0.05, 0.03, 'triangle'); break;
  }
}
