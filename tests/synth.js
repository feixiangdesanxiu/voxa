/** Deterministic synthetic voices and hiss used by the Node test-suite. */

export function createRng(seed = 1) {
  let state = seed >>> 0;
  return function rng() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function withSilence(note, sampleRate, leadSeconds = 0.35, trailSeconds = 0.35) {
  const lead = Math.round(leadSeconds * sampleRate);
  const trail = Math.round(trailSeconds * sampleRate);
  const out = new Float32Array(note.length + lead + trail);
  out.set(note, lead);
  return out;
}

/**
 * Harmonic tone with optional vibrato, cents offset and aspiration noise.
 * The envelope fades linearly in/out; noise is added after the fade.
 */
export function makeTone({
  sampleRate = 48000,
  duration = 3,
  f0 = 261.63,
  centsOffset = 0,
  vibratoCents = 0,
  vibratoRate = 5.2,
  amp = 0.16,
  noise = 0.004,
  harmonics = [1, 0.48, 0.27, 0.14, 0.08],
  attack = 0.05,
  release = 0.07,
  seed = 7,
}) {
  const n = Math.round(duration * sampleRate);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const cents = centsOffset + vibratoCents * Math.sin(2 * Math.PI * vibratoRate * t);
    const freq = f0 * Math.pow(2, cents / 1200);
    phase += (2 * Math.PI * freq) / sampleRate;
    let value = 0;
    for (let h = 0; h < harmonics.length; h++) {
      value += harmonics[h] * Math.sin((h + 1) * phase);
    }
    const env = Math.min(1, t / attack, (duration - t) / release);
    out[i] = amp * value * env;
  }
  if (noise > 0) {
    const rng = createRng(seed);
    for (let i = 0; i < n; i++) out[i] += (rng() * 2 - 1) * noise;
  }
  return out;
}

/**
 * A dark noise source with a controlled slow envelope. Used to test breath
 * duration / decay detection without relying on microphone recordings.
 */
export function makeHiss({
  sampleRate = 48000,
  duration = 13,
  level = 0.055,
  decayDb = 0,
  wobble = 0.12,
  seed = 19,
}) {
  const rng = createRng(seed);
  const n = Math.round(duration * sampleRate);
  const out = new Float32Array(n);
  const fade = 0.04 * sampleRate;
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const progress = t / duration;
    const decay = Math.pow(10, (-decayDb * progress) / 20);
    const modulation = 1 + wobble * Math.sin(2 * Math.PI * 0.23 * t + 0.3);
    const env = Math.min(1, i / fade, (n - i) / fade);
    out[i] = (rng() * 2 - 1) * level * decay * modulation * env;
  }
  return out;
}

/** Six separated sung syllables, used to test syllable segmentation. */
export function makePhrase({ sampleRate = 48000, f0 = 220, syllableCount = 6, gapSeconds = 0.15 } = {}) {
  const syllables = [1, 1.122, 1.26, 1.498, 1.26, 1.122];
  const measure = Math.round((0.38 + gapSeconds) * sampleRate) * syllableCount;
  const out = new Float32Array(measure + Math.round(0.35 * sampleRate) * 2);
  let cursor = Math.round(0.35 * sampleRate) + Math.round(0.3 * sampleRate);
  for (let s = 0; s < syllableCount; s++) {
    const note = makeTone({
      sampleRate,
      duration: 0.38,
      f0: f0 * (syllables[s % syllables.length] || 1),
      amp: 0.14,
      noise: 0.003,
      attack: 0.012,
      release: 0.025,
      seed: 30 + s,
    });
    out.set(note, cursor);
    cursor += note.length + Math.round(gapSeconds * sampleRate);
  }
  return out;
}
