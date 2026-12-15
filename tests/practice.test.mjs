import assert from "node:assert/strict";
import { analyzeTask } from "../js/analysis.js";
import { scoreSession } from "../js/scoring.js";
import {
  analyzeRangeExercise,
  analyzeSequenceExercise,
  analyzeVibratoContour,
  analyzeVibratoNote,
  buildArpeggioTargets,
  buildEarPatternTargets,
  buildScaleTargets,
  labMaxDuration,
  makeDegreeQuestion,
  makeIntervalQuestion,
  midiToHz,
  noteIdToMidi,
  targetNotesForLabMode,
} from "../js/practice.js";
import {
  scoreLabSequence,
  scoreLabVibrato,
  scoreSong,
} from "../js/practice-scoring.js";
import { makeTone } from "./synth.js";

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

function seeded(seed = 1) {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

function renderTargets(targets, sampleRate = 48000, transpose = 0) {
  const end = Math.max(...targets.map((note) => note.end)) + 0.8;
  const out = new Float32Array(Math.ceil(end * sampleRate));
  for (const target of targets) {
    const duration = target.end - target.start;
    const tone = makeTone({
      sampleRate,
      duration,
      f0: midiToHz(target.midi + transpose),
      amp: 0.14,
      noise: 0.0015,
      attack: 0.03,
      release: 0.04,
      harmonics: [1, 0.4, 0.2, 0.08],
    });
    out.set(tone, Math.round(target.start * sampleRate));
  }
  return out;
}

test("practice targets build scales, arpeggios, patterns and mode durations", () => {
  const scale = buildScaleTargets(60);
  assert.equal(scale.length, 6);
  assert.deepEqual(scale.map((note) => note.midi), [60, 62, 64, 67, 69, 72]);
  assert.equal(scale[0].text, "Do");
  assert.equal(scale[5].text, "高 Do");
  assert.ok(scale.every((note) => note.end > note.start));
  const arp = buildArpeggioTargets(60);
  assert.deepEqual(arp.map((note) => note.midi), [60, 64, 67, 72, 67, 64, 60]);
  const pattern = buildEarPatternTargets(60, { random: seeded(4) });
  assert.equal(pattern.length, 4);
  assert.ok(pattern.every((note) => note.end > note.start));
  assert.ok(labMaxDuration("scale", scale) > scale[5].end);
  assert.equal(labMaxDuration("range"), 8);
  assert.equal(targetNotesForLabMode("vibrato", 60).length, 1);
  assert.equal(noteIdToMidi("C4"), 60);
});

test("ear question generators produce valid deterministic quizzes", () => {
  const interval = makeIntervalQuestion({ random: seeded(12) });
  assert.equal(interval.kind, "interval");
  assert.equal(interval.options.length, 8);
  assert.ok(interval.options.includes(interval.answer));
  assert.ok(interval.targetMidi > interval.rootMidi);
  const degree = makeDegreeQuestion({ random: seeded(19) });
  assert.equal(degree.kind, "degree");
  assert.equal(degree.options.length, 7);
  assert.ok(degree.answer >= 1 && degree.answer <= 7);
  assert.equal(degree.answerLabel, `${degree.answer} ${degree.answerLabel.split(" ")[1]}`);
});

test("sequence analysis aligns every scale note and scores a clean take", async () => {
  const sampleRate = 48000;
  const targets = buildScaleTargets(60);
  const raw = await analyzeSequenceExercise(renderTargets(targets, sampleRate), sampleRate, targets, {
    includeVoiceQuality: false,
  });
  assert.equal(raw.kind, "sequence");
  assert.equal(raw.notes.length, 6);
  assert.equal(raw.lines.length, 1);
  assert.ok(raw.overall.hitRate >= 0.8, `hitRate=${raw.overall.hitRate}`);
  assert.ok(raw.overall.pitchScore >= 80, `pitchScore=${raw.overall.pitchScore}`);
  assert.ok(raw.overall.meanAbsCents < 30, `meanAbsCents=${raw.overall.meanAbsCents}`);
  assert.equal(raw.overall.octaveShift, 0);
  assert.equal(raw.chart.kind, "roll");
  assert.equal(raw.chart.notes.length, 6);
  assert.ok(raw.chart.points.x.length > 0);
  assert.ok(raw.advanced && raw.advanced.formants, "advanced metrics should be present");
  const result = scoreLabSequence(raw, "lab-scale");
  assert.equal(result.taskId, "lab-scale");
  assert.equal(result.kind, "sequence");
  assert.ok(result.score >= 80, `score=${result.score}`);
  assert.equal(result.notes.length, 6);
  assert.equal(result.lines.length, 1);
  assert.ok(Array.isArray(result.metrics) && result.metrics.length === 4);
});

test("octave equivalence only applies to a consistently transposed take", async () => {
  const sampleRate = 48000;
  const targets = buildScaleTargets(60);
  const down = await analyzeSequenceExercise(
    renderTargets(targets, sampleRate, -12),
    sampleRate,
    targets,
    { includeVoiceQuality: false }
  );
  assert.equal(down.overall.octaveShift, -1);
  assert.ok(down.overall.hitRate >= 0.8, `down hitRate=${down.overall.hitRate}`);
  assert.ok(Math.abs(down.notes[0].cents) < 30, `down cents=${down.notes[0].cents}`);

  const flatC = makeTone({
    sampleRate,
    duration: 6.6,
    f0: midiToHz(60),
    amp: 0.14,
    noise: 0.0015,
    attack: 0.03,
    release: 0.04,
    harmonics: [1, 0.4, 0.2, 0.08],
  });
  const wrong = await analyzeSequenceExercise(flatC, sampleRate, targets, {
    includeVoiceQuality: false,
  });
  assert.equal(wrong.overall.octaveShift, 0);
  assert.ok(wrong.overall.hitRate < 0.6, "a flat C4 should not explain the whole scale by an octave shift");
});

test("vibrato contour estimates rate and depth, and straight-tone analysis works", async () => {
  const hop = 0.01;
  const cents = [];
  for (let i = 0; i < 700; i++) {
    cents.push(34 * Math.sin(2 * Math.PI * 5.1 * i * hop) + 0.012 * i);
  }
  const contour = analyzeVibratoContour(cents, hop);
  assert.equal(contour.detected, true);
  assert.ok(Math.abs(contour.rateHz - 5.1) < 0.4, `rate=${contour.rateHz}`);
  assert.ok(Math.abs(contour.depthCents - 34) < 5, `depth=${contour.depthCents}`);
  assert.ok(contour.regularity > 0.8, `regularity=${contour.regularity}`);

  const tone = makeTone({
    sampleRate: 48000,
    duration: 8,
    f0: 261.63,
    vibratoCents: 35,
    vibratoRate: 5.2,
    amp: 0.16,
    noise: 0.0015,
    attack: 0.05,
    release: 0.05,
  });
  const raw = await analyzeVibratoNote(tone, 48000, 60, {
    start: 0.8,
    end: 7.2,
    vibratoModel: null,
    includeVoiceQuality: false,
  });
  assert.equal(raw.kind, "vibrato");
  assert.equal(raw.vibrato.detected, true);
  assert.ok(Math.abs(raw.vibrato.rateHz - 5.2) < 0.8, `measured rate=${raw.vibrato.rateHz}`);
  assert.ok(Math.abs(raw.vibrato.depthCents - 35) < 12, `measured depth=${raw.vibrato.depthCents}`);
  assert.ok(Math.abs(raw.medianCents) < 20, `medianCents=${raw.medianCents}`);
  const result = scoreLabVibrato(raw);
  assert.equal(result.taskId, "lab-vibrato");
  assert.ok(result.score > 70, `vibrato score=${result.score}`);
  assert.ok(result.metrics.some((metric) => metric.label === "颤音速率"));
});

test("range analysis reports low/high endpoints and semitone span", async () => {
  const sampleRate = 48000;
  const low = makeTone({
    sampleRate,
    duration: 2,
    f0: midiToHz(48),
    amp: 0.14,
    noise: 0.001,
    attack: 0.04,
    release: 0.04,
    harmonics: [1, 0.35, 0.15],
  });
  const high = makeTone({
    sampleRate,
    duration: 2,
    f0: midiToHz(72),
    amp: 0.14,
    noise: 0.001,
    attack: 0.04,
    release: 0.04,
    harmonics: [1, 0.35, 0.15],
  });
  const out = new Float32Array(low.length + high.length);
  out.set(low, 0);
  out.set(high, low.length);
  const raw = await analyzeRangeExercise(out, sampleRate, {});
  assert.equal(raw.kind, "range");
  assert.ok(Math.abs(raw.lowMidi - 48) < 1.5, `lowMidi=${raw.lowMidi}`);
  assert.ok(Math.abs(raw.highMidi - 72) < 1.5, `highMidi=${raw.highMidi}`);
  assert.ok(Math.abs(raw.rangeSemitones - 24) < 2, `range=${raw.rangeSemitones}`);
  assert.equal(raw.chart.kind, "roll");
  assert.ok(raw.chart.points.x.length > 0);
});

test("song scoring uses note-level coverage and produces line reports", async () => {
  const sampleRate = 48000;
  const targets = Array.from({ length: 8 }, (_, index) => ({
    start: 0.6 + index * 0.8,
    end: 0.6 + index * 0.8 + 0.6,
    midi: 60,
    text: "la",
    lineIndex: index < 4 ? 0 : 1,
    lineText: index < 4 ? "La la la la" : "La la la la",
  }));
  const raw = await analyzeSequenceExercise(renderTargets(targets, sampleRate), sampleRate, targets, {
    includeVoiceQuality: false,
  });
  const result = scoreSong(raw, { title: "Test Song", artist: "Local" });
  assert.equal(result.taskId, "song");
  assert.equal(result.kind, "song");
  assert.equal(result.lines.length, 2);
  assert.equal(result.lines[0].hitCount + result.lines[1].hitCount, 8);
  assert.equal(result.songMeta.title, "Test Song");
  assert.ok(result.score >= 80, `song score=${result.score}`);
  assert.ok(result.metrics.some((metric) => metric.label === "命中音符"));
});

test("core training results expose extended acoustic details", async () => {
  const sampleRate = 48000;
  const tone = makeTone({
    sampleRate,
    duration: 6,
    f0: 261.63,
    amp: 0.16,
    noise: 0.0015,
    attack: 0.05,
    release: 0.05,
  });
  const raw = await analyzeTask("pitch", tone, sampleRate, {
    targetNote: "C4",
    skipVibrato: true,
  });
  assert.ok(raw.advanced, "advanced metrics missing from core analysis");
  assert.ok(raw.advanced.formants && typeof raw.advanced.formants.frames === "number");
  assert.ok(raw.advanced.perturbation && Number.isFinite(raw.advanced.perturbation.jitterPercent));
  assert.ok(Number.isFinite(raw.advanced.cppsDb));
  const result = scoreSession("pitch", raw);
  assert.ok(result.advanced && result.advanced.formants);
});

let failures = 0;
for (const entry of tests) {
  try {
    await entry.fn();
    console.log(`PASS  ${entry.name}`);
  } catch (error) {
    failures++;
    console.error(`FAIL  ${entry.name}`);
    console.error(error);
  }
}
if (failures) {
  console.error(`\n${failures}/${tests.length} practice tests failed`);
  process.exitCode = 1;
} else {
  console.log(`\n${tests.length}/${tests.length} practice tests passed`);
}
