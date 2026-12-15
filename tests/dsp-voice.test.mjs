/**
 * Unit tests for js/dsp-voice.js (extended acoustic voice metrics).
 *
 * Run with: node tests/dsp-voice.test.mjs
 *
 * Synthetic signals only: speech-like harmonic sources, biquad formant
 * resonators, and cycles with deliberately controlled period/amplitude
 * perturbations. The tests check plausible ranges and trends rather than
 * clinical accuracy, because the module's metrics are estimates.
 */

import assert from "node:assert/strict";

import { analyzeVoiceMetrics } from "../js/dsp-voice.js";
import { analyzeEnvelope, pitchTrack } from "../js/dsp.js";

const SR = 12000;
const SAMPLE_RATE = SR;
const EMPTY = {
  formants: { f1: null, f2: null, frames: 0, reliable: false },
  perturbation: { jitterPercent: null, shimmerPercent: null, cycles: 0 },
  cppsDb: null,
  samplesAnalyzed: 0,
};

function createRng(seed = 1) {
  let state = seed >>> 0;
  return function rng() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Build a VOXA-shaped pitch object for tests: every frame is voiced and has
 * the same f0/HNR. `hop` is in samples and `times` are frame-centre seconds,
 * matching js/dsp.js.
 */
function makeFakePitch(sampleRate, sampleCount, f0, hnrDb = 30) {
  const frameLen = Math.round(0.064 * sampleRate);
  const hop = Math.round(0.01 * sampleRate);
  const nFrames = Math.max(0, Math.floor((sampleCount - frameLen) / hop) + 1);
  const times = new Float64Array(nFrames);
  const hz = new Float64Array(nFrames);
  const voiced = new Uint8Array(nFrames);
  const hnr = new Float64Array(nFrames);
  for (let i = 0; i < nFrames; i++) {
    times[i] = (i * hop + frameLen / 2) / sampleRate;
    hz[i] = f0;
    voiced[i] = 1;
    hnr[i] = hnrDb;
  }
  return {
    sr: sampleRate,
    frameLen,
    hop,
    hopSec: hop / sampleRate,
    nFrames,
    times,
    hz,
    voiced,
    hnrDb: hnr,
  };
}

/**
 * Speech-like synthetic vowel: a glottal-like harmonic source (1/h^2 rolloff,
 * i.e. roughly -12 dB/octave) through cascade biquad formant resonators and a
 * lip-radiation zero, with a short lead/trail of silence and low-level noise.
 */
function makeVowel({
  sampleRate = SR,
  duration = 2.2,
  f0 = 120,
  formants,
  bandwidths,
  noise = 0.002,
  seed = 11,
}) {
  const lead = Math.round(0.15 * sampleRate);
  const trail = Math.round(0.15 * sampleRate);
  const voicedLength = Math.round(duration * sampleRate);
  const total = lead + trail + voicedLength;
  let signal = new Float64Array(total);
  const maxHarmonic = Math.floor(sampleRate / 2 / f0);
  for (let i = lead; i < lead + voicedLength; i++) {
    const t = (i - lead) / sampleRate;
    let value = 0;
    for (let h = 1; h <= maxHarmonic; h++) {
      value += Math.sin(2 * Math.PI * h * f0 * t) / (h * h);
    }
    signal[i] = value;
  }
  for (let k = 0; k < formants.length; k++) {
    const bandwidth = bandwidths[k] ?? 90;
    const r = Math.exp((-Math.PI * bandwidth) / sampleRate);
    const theta = (2 * Math.PI * formants[k]) / sampleRate;
    const a1 = 2 * r * Math.cos(theta);
    const a2 = -r * r;
    const filtered = new Float64Array(total);
    for (let i = 0; i < total; i++) {
      const y1 = i > 0 ? filtered[i - 1] : 0;
      const y2 = i > 1 ? filtered[i - 2] : 0;
      filtered[i] = signal[i] + a1 * y1 + a2 * y2;
    }
    signal = filtered;
  }
  // Lip radiation (differentiator) cancels DC and adds a zero at z = 1.
  const radiated = new Float64Array(total);
  for (let i = 1; i < total; i++) radiated[i] = signal[i] - signal[i - 1];
  let peak = 0;
  for (let i = 0; i < total; i++) peak = Math.max(peak, Math.abs(radiated[i]));
  const gain = 0.4 / (peak || 1);
  const rng = createRng(seed);
  const fade = Math.round(0.01 * sampleRate);
  const out = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    let value = radiated[i] * gain;
    if (i < fade) value *= i / fade;
    else if (i >= total - fade) value *= (total - i) / fade;
    out[i] = value + (rng() * 2 - 1) * noise;
  }
  return out;
}

/**
 * Sustained harmonic tone whose cycles have controlled period and amplitude
 * perturbations. With pattern "alternating", cycle k has period
 * T0 * (1 +/- periodJitter) and amplitude (1 +/- shimmer) with alternating
 * signs; with "random" the perturbations are uniform in [-x, +x].
 */
function makeCycleTone({
  sampleRate = SR,
  duration = 2,
  f0 = 200,
  periodJitter = 0,
  shimmer = 0,
  pattern = "alternating",
  harmonics = [1, 0.45, 0.22, 0.1],
  seed = 5,
}) {
  const rng = createRng(seed);
  const meanPeriod = sampleRate / f0;
  const total = Math.round(duration * sampleRate);
  const out = new Float32Array(total);
  let position = 0;
  let cycle = 0;
  while (position < total) {
    const sign = cycle % 2 === 0 ? 1 : -1;
    const jitter = pattern === "alternating" ? sign : rng() * 2 - 1;
    const amplitudeJitter = pattern === "alternating" ? sign : rng() * 2 - 1;
    const period = meanPeriod * (1 + periodJitter * jitter);
    const amplitude = 1 + shimmer * amplitudeJitter;
    const end = position + period;
    for (let i = Math.ceil(position); i < Math.ceil(end) && i < total; i++) {
      const phase = (2 * Math.PI * (i - position)) / period;
      let value = 0;
      for (let h = 0; h < harmonics.length; h++) {
        value += harmonics[h] * Math.sin((h + 1) * phase);
      }
      out[i] = amplitude * value;
    }
    position = end;
    cycle++;
  }
  let peak = 0;
  for (let i = 0; i < total; i++) peak = Math.max(peak, Math.abs(out[i]));
  for (let i = 0; i < total; i++) out[i] = (out[i] / (peak || 1)) * 0.5;
  return out;
}

function assertNoNonFinite(value, path = "result") {
  if (value === null) return;
  if (typeof value === "number") {
    assert.ok(Number.isFinite(value), `${path} must be finite, got ${value}`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoNonFinite(item, `${path}[${index}]`));
    return;
  }
  if (value && typeof value === "object") {
    for (const key of Object.keys(value)) {
      assertNoNonFinite(value[key], `${path}.${key}`);
    }
  }
}

/** Checks the public API's shape and the "finite or null" invariant. */
function assertResultShape(result) {
  assert.ok(result && typeof result === "object", "result must be an object");
  assert.deepEqual(
    Object.keys(result).sort(),
    ["cppsDb", "formants", "perturbation", "samplesAnalyzed"]
  );
  const { formants, perturbation } = result;
  assert.ok(formants && typeof formants === "object");
  assert.ok(perturbation && typeof perturbation === "object");
  assert.ok(formants.f1 === null || Number.isFinite(formants.f1));
  assert.ok(formants.f2 === null || Number.isFinite(formants.f2));
  assert.ok(Number.isInteger(formants.frames) && formants.frames >= 0);
  assert.equal(typeof formants.reliable, "boolean");
  assert.ok(
    perturbation.jitterPercent === null || Number.isFinite(perturbation.jitterPercent)
  );
  assert.ok(
    perturbation.shimmerPercent === null || Number.isFinite(perturbation.shimmerPercent)
  );
  assert.ok(
    Number.isInteger(perturbation.cycles) && perturbation.cycles >= 0,
    "cycles must be a non-negative integer"
  );
  assert.ok(result.cppsDb === null || Number.isFinite(result.cppsDb));
  assert.ok(
    Number.isInteger(result.samplesAnalyzed) && result.samplesAnalyzed >= 0,
    "samplesAnalyzed must be a non-negative integer"
  );
  if (formants.frames === 0) {
    assert.equal(formants.f1, null);
    assert.equal(formants.f2, null);
    assert.equal(formants.reliable, false);
  }
  assertNoNonFinite(result);
}

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

/* ------------------------------------------------------------------------- */
/* Edge cases and API contract                                               */
/* ------------------------------------------------------------------------- */

test("returns a structured empty result for invalid, silent and unvoiced input", () => {
  assert.equal(typeof analyzeVoiceMetrics, "function");
  const silence = new Float32Array(SAMPLE_RATE * 1.5);
  const allVoicedSilence = makeFakePitch(SAMPLE_RATE, silence.length, 200);
  const unvoicedPitch = makeFakePitch(SAMPLE_RATE, silence.length, 200);
  unvoicedPitch.voiced.fill(0);
  const cases = [
    ["null samples", () => analyzeVoiceMetrics(null, SAMPLE_RATE, allVoicedSilence, null)],
    ["missing pitch", () => analyzeVoiceMetrics(silence, SAMPLE_RATE, null, null)],
    ["empty samples", () => analyzeVoiceMetrics(new Float32Array(0), SAMPLE_RATE, null, null)],
    ["invalid sample rate", () => analyzeVoiceMetrics(silence, 0, allVoicedSilence, null)],
    [
      "digital silence with a voiced pitch track",
      () => analyzeVoiceMetrics(silence, SAMPLE_RATE, allVoicedSilence, null),
    ],
    [
      "silence with unvoiced frames",
      () => analyzeVoiceMetrics(silence, SAMPLE_RATE, unvoicedPitch, null),
    ],
    [
      "short input",
      () =>
        analyzeVoiceMetrics(
          new Float32Array(64),
          SAMPLE_RATE,
          makeFakePitch(SAMPLE_RATE, 64, 200),
          null
        ),
    ],
    [
      "non-finite samples in a short buffer",
      () =>
        analyzeVoiceMetrics(
          new Float32Array([NaN, Infinity, 1, 2]),
          SAMPLE_RATE,
          makeFakePitch(SAMPLE_RATE, 4, 200),
          null
        ),
    ],
  ];
  for (const [label, run] of cases) {
    let result;
    assert.doesNotThrow(() => {
      result = run();
    }, label);
    assertResultShape(result);
    assert.deepEqual(result, EMPTY, label);
  }
});

/* ------------------------------------------------------------------------- */
/* Formants                                                                  */
/* ------------------------------------------------------------------------- */

test("LPC formants land near the synthetic resonators and are flagged reliable", () => {
  const vowels = [
    {
      name: "open vowel (F1 700, F2 1250)",
      formants: [700, 1250, 2600],
      bandwidths: [90, 100, 150],
      f1Tolerance: 90,
      f2Tolerance: 110,
    },
    {
      name: "front-high vowel (F1 320, F2 2300)",
      formants: [320, 2300, 3000],
      bandwidths: [70, 110, 160],
      f1Tolerance: 70,
      f2Tolerance: 120,
    },
    {
      name: "back-high vowel (F1 350, F2 800)",
      formants: [350, 800, 2300],
      bandwidths: [70, 90, 150],
      f1Tolerance: 70,
      f2Tolerance: 80,
    },
  ];

  for (const vowel of vowels) {
    const samples = makeVowel(vowel);
    const env = analyzeEnvelope(samples, SAMPLE_RATE, {
      frameSec: 0.04,
      hopSec: 0.01,
      bridgeGapsMs: 80,
    });
    const pitch = pitchTrack(samples, SAMPLE_RATE);
    const result = analyzeVoiceMetrics(samples, SAMPLE_RATE, pitch, env);
    assertResultShape(result);
    assert.ok(
      result.formants.frames >= 8 && result.formants.frames <= 16,
      `${vowel.name}: frames ${result.formants.frames}`
    );
    assert.equal(result.formants.reliable, true, `${vowel.name}: should be reliable`);
    assert.ok(
      Math.abs(result.formants.f1 - vowel.formants[0]) <= vowel.f1Tolerance,
      `${vowel.name}: F1 ${result.formants.f1} vs ${vowel.formants[0]}`
    );
    assert.ok(
      Math.abs(result.formants.f2 - vowel.formants[1]) <= vowel.f2Tolerance,
      `${vowel.name}: F2 ${result.formants.f2} vs ${vowel.formants[1]}`
    );
    assert.ok(result.formants.f2 > result.formants.f1);
    assert.ok(result.samplesAnalyzed > 0 && result.samplesAnalyzed < samples.length);
  }
});

/* ------------------------------------------------------------------------- */
/* Jitter / shimmer                                                          */
/* ------------------------------------------------------------------------- */

test("cycle perturbation metrics are near zero for a periodic tone", () => {
  const samples = makeCycleTone({ periodJitter: 0, shimmer: 0 });
  const pitch = makeFakePitch(SAMPLE_RATE, samples.length, 200);
  const result = analyzeVoiceMetrics(samples, SAMPLE_RATE, pitch, null);
  assertResultShape(result);
  assert.ok(result.perturbation.cycles >= 100, `cycles ${result.perturbation.cycles}`);
  assert.ok(
    result.perturbation.jitterPercent !== null &&
      result.perturbation.jitterPercent < 0.5,
    `jitter ${result.perturbation.jitterPercent}`
  );
  assert.ok(
    result.perturbation.shimmerPercent !== null &&
      result.perturbation.shimmerPercent < 0.5,
    `shimmer ${result.perturbation.shimmerPercent}`
  );
});

test("jitter and shimmer increase with deliberate period and amplitude perturbation", () => {
  const levels = [
    { periodJitter: 0.005, shimmer: 0.01 },
    { periodJitter: 0.03, shimmer: 0.06 },
  ];
  const results = levels.map((level) => {
    const samples = makeCycleTone({ ...level, duration: 2 });
    const pitch = makeFakePitch(SAMPLE_RATE, samples.length, 200);
    const result = analyzeVoiceMetrics(samples, SAMPLE_RATE, pitch, null);
    assertResultShape(result);
    assert.ok(result.perturbation.cycles >= 100);
    assert.ok(result.perturbation.jitterPercent !== null);
    assert.ok(result.perturbation.shimmerPercent !== null);
    return result;
  });
  const [small, large] = results;
  assert.ok(
    Number.isFinite(small.perturbation.jitterPercent) &&
      Number.isFinite(small.perturbation.shimmerPercent)
  );
  // Both should be small but nonzero for the small perturbation.
  assert.ok(small.perturbation.jitterPercent < 2, `small jitter ${small.perturbation.jitterPercent}`);
  assert.ok(small.perturbation.shimmerPercent < 3, `small shimmer ${small.perturbation.shimmerPercent}`);
  // The large perturbation must clearly increase both estimates and remain in
  // a plausible range for synthetic cycles.
  assert.ok(
    large.perturbation.jitterPercent > small.perturbation.jitterPercent * 2,
    `jitter did not increase enough: ${small.perturbation.jitterPercent} -> ${large.perturbation.jitterPercent}`
  );
  assert.ok(
    large.perturbation.shimmerPercent > small.perturbation.shimmerPercent * 2,
    `shimmer did not increase enough: ${small.perturbation.shimmerPercent} -> ${large.perturbation.shimmerPercent}`
  );
  assert.ok(
    large.perturbation.jitterPercent > 1 && large.perturbation.jitterPercent < 12,
    `large jitter ${large.perturbation.jitterPercent}`
  );
  assert.ok(
    large.perturbation.shimmerPercent > 2 && large.perturbation.shimmerPercent < 25,
    `large shimmer ${large.perturbation.shimmerPercent}`
  );
});

test("random cycle perturbations also raise jitter/shimmer over a periodic tone", () => {
  const periodic = makeCycleTone({ duration: 2 });
  const perturbed = makeCycleTone({
    duration: 2,
    pattern: "random",
    periodJitter: 0.02,
    shimmer: 0.04,
    seed: 21,
  });
  const periodicResult = analyzeVoiceMetrics(
    periodic,
    SAMPLE_RATE,
    makeFakePitch(SAMPLE_RATE, periodic.length, 200),
    null
  );
  const perturbedResult = analyzeVoiceMetrics(
    perturbed,
    SAMPLE_RATE,
    makeFakePitch(SAMPLE_RATE, perturbed.length, 200),
    null
  );
  assertResultShape(periodicResult);
  assertResultShape(perturbedResult);
  assert.ok(
    perturbedResult.perturbation.jitterPercent > periodicResult.perturbation.jitterPercent,
    `jitter ${periodicResult.perturbation.jitterPercent} -> ${perturbedResult.perturbation.jitterPercent}`
  );
  assert.ok(
    perturbedResult.perturbation.shimmerPercent > periodicResult.perturbation.shimmerPercent,
    `shimmer ${periodicResult.perturbation.shimmerPercent} -> ${perturbedResult.perturbation.shimmerPercent}`
  );
});

/* ------------------------------------------------------------------------- */
/* CPPS                                                                      */
/* ------------------------------------------------------------------------- */

test("CPPS-like prominence is finite for voiced audio and falls with added noise", () => {
  const clean = makeVowel({
    formants: [650, 1100, 2500],
    bandwidths: [85, 100, 150],
    noise: 0.0005,
  });
  const noisy = makeVowel({
    formants: [650, 1100, 2500],
    bandwidths: [85, 100, 150],
    noise: 0.06,
    seed: 11,
  });
  const pitch = makeFakePitch(SAMPLE_RATE, clean.length, 120);
  const cleanResult = analyzeVoiceMetrics(clean, SAMPLE_RATE, pitch, null);
  const noisyResult = analyzeVoiceMetrics(noisy, SAMPLE_RATE, pitch, null);
  assertResultShape(cleanResult);
  assertResultShape(noisyResult);
  assert.ok(Number.isFinite(cleanResult.cppsDb));
  assert.ok(Number.isFinite(noisyResult.cppsDb));
  assert.ok(
    cleanResult.cppsDb > noisyResult.cppsDb + 0.5,
    `CPPS should drop with strong noise: clean ${cleanResult.cppsDb}, noisy ${noisyResult.cppsDb}`
  );
});

/* ------------------------------------------------------------------------- */
/* Envelope gating                                                           */
/* ------------------------------------------------------------------------- */

test("the envelope active mask gates voiced frames", () => {
  const tone = makeCycleTone({ duration: 1.4, periodJitter: 0.02, shimmer: 0.04 });
  const samples = new Float32Array(SAMPLE_RATE * 2.4);
  samples.set(tone, Math.round(0.5 * SAMPLE_RATE));
  // A fake pitch track marks the silence as voiced too; the envelope and the
  // internal energy gate must still remove those frames.
  const pitch = makeFakePitch(SAMPLE_RATE, samples.length, 200);
  const env = analyzeEnvelope(samples, SAMPLE_RATE, {
    frameSec: 0.04,
    hopSec: 0.01,
    bridgeGapsMs: 80,
  });
  const gated = analyzeVoiceMetrics(samples, SAMPLE_RATE, pitch, env);
  assertResultShape(gated);
  assert.ok(
    gated.samplesAnalyzed > 0.8 * SAMPLE_RATE && gated.samplesAnalyzed < 2.0 * SAMPLE_RATE,
    `samplesAnalyzed ${gated.samplesAnalyzed}`
  );
  assert.ok(gated.perturbation.cycles > 20);
  assert.ok(gated.formants.frames > 0);
  assert.ok(Number.isFinite(gated.cppsDb));

  const allInactive = new Uint8Array(env.nFrames);
  const blocked = analyzeVoiceMetrics(samples, SAMPLE_RATE, pitch, {
    ...env,
    active: allInactive,
  });
  assertResultShape(blocked);
  assert.deepEqual(blocked, EMPTY);
});

/* ------------------------------------------------------------------------- */
/* High f0 and noisy signals                                                 */
/* ------------------------------------------------------------------------- */

test("high f0 and broadband noise produce structured results, never non-finite values", () => {
  const high = makeCycleTone({
    duration: 1.2,
    f0: 900,
    periodJitter: 0.015,
    shimmer: 0.03,
  });
  const highPitch = makeFakePitch(SAMPLE_RATE, high.length, 900);
  const highResult = analyzeVoiceMetrics(high, SAMPLE_RATE, highPitch, null);
  assertResultShape(highResult);
  assert.equal(
    highResult.formants.reliable,
    false,
    "formants above 500 Hz f0 are not flagged reliable"
  );
  assert.ok(highResult.perturbation.cycles > 20);
  assert.ok(highResult.perturbation.jitterPercent !== null);

  // Broadband noise with a (hypothetical) all-voiced pitch track: the metric
  // values may be unreliable, but the API must stay finite and structured.
  const rng = createRng(5);
  const noise = new Float32Array(SAMPLE_RATE * 1.5);
  for (let i = 0; i < noise.length; i++) noise[i] = rng() * 2 - 1;
  const noisePitch = makeFakePitch(SAMPLE_RATE, noise.length, 200);
  const noiseResult = analyzeVoiceMetrics(noise, SAMPLE_RATE, noisePitch, null);
  assertResultShape(noiseResult);
});

/* ------------------------------------------------------------------------- */
/* Performance                                                               */
/* ------------------------------------------------------------------------- */

test("a 6-second 12 kHz take stays within the intended time budget", () => {
  const samples = makeVowel({
    duration: 6,
    formants: [700, 1250, 2600],
    bandwidths: [90, 110, 150],
    noise: 0.002,
  });
  const env = analyzeEnvelope(samples, SAMPLE_RATE, {
    frameSec: 0.04,
    hopSec: 0.01,
    bridgeGapsMs: 80,
  });
  const pitch = pitchTrack(samples, SAMPLE_RATE);
  const started = performance.now();
  const result = analyzeVoiceMetrics(samples, SAMPLE_RATE, pitch, env);
  const elapsed = performance.now() - started;
  assertResultShape(result);
  assert.ok(result.perturbation.cycles > 50);
  assert.ok(result.formants.frames > 0);
  // Generous sanity bound; the internal target for a 6 s / 12 kHz take is
  // ~250 ms. The measured value is logged so regressions are visible.
  assert.ok(elapsed < 1500, `analyzeVoiceMetrics took ${elapsed.toFixed(1)} ms`);
  console.log(`  analyzeVoiceMetrics: 6 s @ 12 kHz in ${elapsed.toFixed(1)} ms`);
});

async function main() {
  let failed = 0;
  for (const { name, fn } of tests) {
    const started = performance.now();
    try {
      await fn();
      console.log(`PASS  ${name} (${Math.round(performance.now() - started)} ms)`);
    } catch (error) {
      failed++;
      console.error(`FAIL  ${name}`);
      console.error(error.stack || error);
    }
  }
  console.log(`\n${tests.length - failed}/${tests.length} tests passed`);
  if (failed) process.exitCode = 1;
}

main();
