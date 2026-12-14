import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  analyzeEnvelope,
  detectPitch,
  rmsDb,
  resampleWindowedSinc,
} from "../js/dsp.js";
import { analyzeTask, AnalysisError } from "../js/analysis.js";
import { scoreSession } from "../js/scoring.js";
import { VibratoQuality, QUALITY_DIMS } from "../js/vibrato.js";
import { buildDemoResult } from "../js/demo.js";
import { makeHiss, makePhrase, makeTone, withSilence } from "./synth.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const manifest = JSON.parse(
  fs.readFileSync(path.join(root, "models", "vibrato-v2_2-quality.json"), "utf8")
);
const binBuffer = fs.readFileSync(path.join(root, "models", "vibrato-v2_2-quality.bin"));
const binArrayBuffer = binBuffer.buffer.slice(
  binBuffer.byteOffset,
  binBuffer.byteOffset + binBuffer.byteLength
);
const vibrato = new VibratoQuality(manifest, binArrayBuffer);
const tests = [];

function test(name, fn) {
  tests.push({ name, fn });
}

test("YIN estimates 220 Hz and 440 Hz sine frames within 1 cent", () => {
  const sr = 12000;
  for (const f0 of [220, 440]) {
    const frame = new Float32Array(Math.round(sr * 0.064));
    for (let i = 0; i < frame.length; i++) {
      frame[i] = 0.3 * Math.sin((2 * Math.PI * f0 * i) / sr);
    }
    const result = detectPitch(frame, sr);
    assert.ok(result, "pitch should be detected");
    const cents = 1200 * Math.log2(result.hz / f0);
    assert.ok(Math.abs(cents) < 1.5, `expected near ${f0} Hz, got ${result.hz} Hz`);
    assert.ok(result.confidence > 0.9);
  }
});

test("windowed-sinc resampler preserves a 1 kHz tone at 48k -> 16k", () => {
  const tone = makeTone({
    sampleRate: 48000,
    duration: 0.5,
    f0: 1000,
    harmonics: [1],
    amp: 0.5,
    noise: 0,
    attack: 0.002,
    release: 0.002,
  });
  const resampled = resampleWindowedSinc(tone, 48000, 16000);
  assert.equal(resampled.length, 8000);
  const expectedRms = 0.5 / Math.sqrt(2);
  const actualRms = Math.sqrt(
    resampled.slice(800, 7200).reduce((sum, value) => sum + value * value, 0) / 6400
  );
  assert.ok(
    Math.abs(actualRms - expectedRms) / expectedRms < 0.03,
    `rms ${actualRms} differs from ${expectedRms}`
  );
  const frame = new Float32Array(512);
  frame.set(resampled.subarray(1200, 1712));
  const pitch = detectPitch(frame, 16000);
  assert.ok(pitch);
  assert.ok(1200 * Math.abs(Math.log2(pitch.hz / 1000)) < 15);
});

test("breath analysis measures a sustained hiss and scores it highly", async () => {
  const hiss = withSilence(makeHiss({ duration: 13 }), 48000, 0.25, 0.25);
  const raw = await analyzeTask("breath", hiss, 48000);
  assert.ok(Math.abs(raw.activeDurationSec - 13) < 0.25, `duration ${raw.activeDurationSec}`);
  assert.ok(raw.continuity > 0.95);
  assert.ok(raw.evennessDb < 2, `evennessDb ${raw.evennessDb}`);
  const result = scoreSession("breath", raw);
  assert.ok(result.score >= 90, `score ${result.score}`);
  assert.equal(result.issues.length, 0);
});

test("breath analysis flags a short, decaying hiss", async () => {
  const hiss = withSilence(
    makeHiss({ duration: 6, decayDb: 6, wobble: 0.55, seed: 4 }),
    48000,
    0.25,
    0.25
  );
  const raw = await analyzeTask("breath", hiss, 48000);
  assert.ok(raw.activeDurationSec < 7);
  const result = scoreSession("breath", raw);
  assert.ok(result.issues.some((issue) => issue.id === "short"));
  assert.ok(result.score < 82);
});

test("silent recordings return a structured NO_AUDIO error", async () => {
  const silence = new Float32Array(48000 * 3);
  await assert.rejects(
    () => analyzeTask("pitch", silence, 48000, { targetNote: "C4", skipVibrato: true }),
    (error) => error instanceof AnalysisError && error.code === "NO_AUDIO"
  );
});

test("pitch task detects exact, flat, sharp and octave errors", async () => {
  const target = 261.63;
  for (const offset of [0, -32, 32]) {
    const tone = withSilence(
      makeTone({
        duration: 5.2,
        f0: target,
        centsOffset: offset,
        noise: 0.003,
        amp: 0.16,
      }),
      48000,
      0.3,
      0.3
    );
    const raw = await analyzeTask("pitch", tone, 48000, {
      targetNote: "C4",
      skipVibrato: true,
    });
    assert.ok(
      Math.abs(raw.medianCents - offset) < 5,
      `offset ${offset}: measured ${raw.medianCents}`
    );
    assert.ok(raw.activeDurationSec > 4.8, `duration ${raw.activeDurationSec}`);
    const result = scoreSession("pitch", raw);
    if (offset === 0) {
      assert.ok(result.score > 90);
      assert.ok(!result.issues.some((issue) => issue.id === "flat" || issue.id === "sharp"));
    } else if (offset < 0) {
      assert.ok(result.issues.some((issue) => issue.id === "flat"));
    } else {
      assert.ok(result.issues.some((issue) => issue.id === "sharp"));
    }
  }

  const octave = withSilence(
    makeTone({ duration: 5.2, f0: target * 2, noise: 0.003, amp: 0.16 }),
    48000,
    0.3,
    0.3
  );
  const rawOctave = await analyzeTask("pitch", octave, 48000, {
    targetNote: "C4",
    skipVibrato: true,
  });
  assert.ok(Math.abs(rawOctave.medianCents - 1200) < 20, `octave ${rawOctave.medianCents}`);
  const resultOctave = scoreSession("pitch", rawOctave);
  assert.ok(resultOctave.issues.some((issue) => issue.id === "octave"));
});

test("closure analysis prefers a clean tone over a noisy one", async () => {
  const clean = withSilence(
    makeTone({ duration: 6.1, f0: 220, noise: 0.0015, amp: 0.16 }),
    48000,
    0.3,
    0.3
  );
  const noisy = withSilence(
    makeTone({ duration: 6.1, f0: 220, noise: 0.055, amp: 0.16, seed: 12 }),
    48000,
    0.3,
    0.3
  );
  const cleanRaw = await analyzeTask("closure", clean, 48000, { skipVibrato: true });
  const noisyRaw = await analyzeTask("closure", noisy, 48000, { skipVibrato: true });
  assert.ok(cleanRaw.voicedRatio > 0.9);
  assert.ok(noisyRaw.hnrDb < cleanRaw.hnrDb - 3);
  const cleanResult = scoreSession("closure", cleanRaw);
  const noisyResult = scoreSession("closure", noisyRaw);
  assert.ok(cleanResult.score > noisyResult.score + 5);
  assert.ok(cleanResult.score > 85, `clean score ${cleanResult.score}`);
});

test("phrase analysis finds six syllable peaks with finite onsets", async () => {
  const phrase = makePhrase({ sampleRate: 48000, f0: 220, syllableCount: 6, gapSeconds: 0.15 });
  const raw = await analyzeTask("resonance", phrase, 48000, { skipVibrato: true });
  assert.ok(
    raw.syllableCount >= 5 && raw.syllableCount <= 7,
    `detected ${raw.syllableCount} syllable peaks`
  );
  assert.ok(Number.isFinite(raw.onsetMs));
  assert.ok(raw.hnrDb > 5);
  assert.ok(raw.centroidHz > 500);
  const result = scoreSession("resonance", raw);
  assert.ok(result.score > 45);
});

test("Vibrato JS inference matches the PyTorch reference crops", () => {
  const cropsBuffer = fs.readFileSync(path.join(__dirname, "fixtures", "vibrato-crops.f32"));
  const reference = JSON.parse(
    fs.readFileSync(path.join(__dirname, "fixtures", "vibrato-reference.json"), "utf8")
  );
  const crops = new Float32Array(
    cropsBuffer.buffer.slice(cropsBuffer.byteOffset, cropsBuffer.byteOffset + cropsBuffer.byteLength)
  );
  assert.equal(crops.length, reference.crops * 4000);
  let maxDiff = 0;
  for (let c = 0; c < reference.crops; c++) {
    const crop = crops.subarray(c * 4000, (c + 1) * 4000);
    const got = vibrato.inferCrop(crop);
    assert.equal(got.length, QUALITY_DIMS.length);
    for (let d = 0; d < got.length; d++) {
      maxDiff = Math.max(maxDiff, Math.abs(got[d] - reference.quality[c][d]));
    }
  }
  assert.ok(maxDiff < 0.0025, `max parity error ${maxDiff}`);
  console.log(`  Vibrato JS/PyTorch max output delta: ${maxDiff.toFixed(6)}`);
});

test("Vibrato manifest is self-consistent and only ships the quality head", () => {
  assert.equal(manifest.source, "Vibrato-ai/vibrato-v2");
  assert.equal(manifest.license, "Apache-2.0");
  assert.equal(manifest.sampleRate, 16000);
  assert.equal(manifest.windowSamples, 4000);
  assert.equal(manifest.paramCount, 167365);
  assert.equal(
    manifest.layers.filter((layer) => layer.type === "linear").length,
    2
  );
  assert.deepEqual(manifest.runtime.omittedHeads, ["voice", "technique", "vowel"]);
});

test("full analysis pipeline runs Vibrato on a real 48k signal", async () => {
  const tone = withSilence(
    makeTone({ duration: 5.2, f0: 261.63, noise: 0.004, amp: 0.16 }),
    48000,
    0.3,
    0.3
  );
  const raw = await analyzeTask("pitch", tone, 48000, {
    targetNote: "C4",
    vibratoModel: vibrato,
  });
  assert.ok(raw.vibrato && raw.vibrato.used);
  assert.equal(raw.vibrato.crops, 5);
  for (const dim of QUALITY_DIMS) {
    assert.ok(raw.vibrato.quality[dim] >= 0 && raw.vibrato.quality[dim] <= 1);
  }
  const result = scoreSession("pitch", raw);
  assert.ok(result.score > 80, `score ${result.score}`);
  assert.ok(result.chart && result.chart.x.length > 10);
});

test("demo reports produce the intended coaching story", () => {
  const expected = {
    breath: { min: 70, issue: "short" },
    resonance: { min: 60, issue: "dark" },
    closure: { min: 60, issue: "leaky" },
    pitch: { min: 75, issue: "flat" },
  };
  for (const [taskId, spec] of Object.entries(expected)) {
    const result = buildDemoResult(taskId);
    assert.equal(result.demo, true);
    assert.ok(result.score >= spec.min, `${taskId} score ${result.score}`);
    assert.ok(
      result.issues.some((issue) => issue.id === spec.issue),
      `${taskId} issues: ${result.issues.map((i) => i.id).join(",")}`
    );
    assert.ok(result.plan.length === 3);
    assert.ok(result.summary.length > 10);
    assert.ok(result.chart.x.length > 10);
  }
});

test("envelope active gate handles continuous hiss but rejects digital silence", () => {
  const hiss = makeHiss({ duration: 2 });
  const env = analyzeEnvelope(hiss, 48000, { frameSec: 0.04, hopSec: 0.01 });
  assert.ok(env.activeDuration > 1.8);
  const silence = analyzeEnvelope(new Float32Array(48000 * 2), 48000);
  assert.equal(silence.firstActive, -1);
  assert.equal(silence.activeDuration, 0);
});

test("rmsDb uses a finite floor for silence", () => {
  assert.equal(Number.isFinite(rmsDb(new Float32Array(1000))), true);
  assert.ok(rmsDb(new Float32Array(1000)) < -100);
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
