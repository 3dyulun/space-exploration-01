// Synthesised sound: no audio files, everything is WebAudio oscillators and filtered noise.
// Created lazily on the first user gesture (browsers block audio before one); headless runs
// without a gesture simply stay silent.

let ctx = null;
let master = null;
let thrustGain = null;
let padStarted = false;
let muted = false;

function ensure() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
  } catch {
    return null;
  }
  master = ctx.createGain();
  master.gain.value = 0.5;
  master.connect(ctx.destination);
  // A quiet ambient pad: two detuned sines through a slow filter.
  const padGain = ctx.createGain();
  padGain.gain.value = 0.03;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 320;
  for (const f of [55, 55.4, 110.3]) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    o.connect(padGain);
    o.start();
  }
  padGain.connect(filter);
  filter.connect(master);
  padStarted = true;
  // Thrust: looped noise through a lowpass, gain follows the throttle.
  const len = ctx.sampleRate;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i += 1) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const tf = ctx.createBiquadFilter();
  tf.type = 'lowpass';
  tf.frequency.value = 420;
  thrustGain = ctx.createGain();
  thrustGain.gain.value = 0;
  src.connect(tf);
  tf.connect(thrustGain);
  thrustGain.connect(master);
  src.start();
  return ctx;
}

function blip(freq, endFreq, dur, type, gain) {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}

export function createAudio() {
  return {
    unlock() {
      ensure();
    },
    setMuted(m) {
      muted = m;
      if (master) master.gain.value = m ? 0 : 0.5;
    },
    isMuted() {
      return muted;
    },
    setThrust(on) {
      if (!ctx || !thrustGain || muted) return;
      thrustGain.gain.setTargetAtTime(on ? 0.14 : 0, ctx.currentTime, 0.08);
    },
    scan() {
      if (!ensure()) return;
      blip(880, 1560, 0.28, 'sine', 0.22);
    },
    survey() {
      if (!ensure()) return;
      blip(523, 0, 0.16, 'triangle', 0.2);
      setTimeout(() => blip(784, 0, 0.22, 'triangle', 0.2), 90);
    },
    collect() {
      if (!ensure()) return;
      blip(660, 990, 0.14, 'sine', 0.18);
      setTimeout(() => blip(990, 1320, 0.16, 'sine', 0.16), 70);
    },
    hit() {
      if (!ensure()) return;
      blip(220, 70, 0.3, 'sawtooth', 0.25);
    },
    reveal() {
      if (!ensure()) return;
      blip(392, 0, 0.2, 'sine', 0.18);
      setTimeout(() => blip(587, 0, 0.2, 'sine', 0.18), 110);
      setTimeout(() => blip(880, 0, 0.3, 'sine', 0.18), 220);
    },
    over() {
      if (!ensure()) return;
      blip(330, 165, 0.6, 'triangle', 0.22);
    },
    padReady() {
      return padStarted;
    },
  };
}
