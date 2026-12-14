/**
 * Offline demo reports. These are realistic synthetic measurement profiles run
 * through the exact same scoring & coaching code as real recordings. They let a
 * visitor explore the product without a microphone, and never enter history.
 */

import { NOTE_MAP } from "./exercises.js";
import { scoreSession } from "./scoring.js";

function makeSeries(count, x0, x1, fn) {
  const x = [];
  const y = [];
  for (let i = 0; i < count; i++) {
    const t = x0 + ((x1 - x0) * i) / (count - 1);
    x.push(Number(t.toFixed(2)));
    y.push(Number(fn(t).toFixed(2)));
  }
  return { x, y };
}

function vibratoProfile(brightness, breathiness, strain, power) {
  return {
    used: true,
    crops: 5,
    quality: {
      brightness,
      breathiness,
      strain,
      power,
      stability: 0.55,
    },
    std: {
      brightness: 0.04,
      breathiness: 0.05,
      strain: 0.03,
      power: 0.03,
      stability: 0.04,
    },
  };
}

const DEMO_RAW = {
  breath: () => {
    const duration = 9.3;
    const chart = makeSeries(60, 0, duration, (t) => {
      return -34 - 4.8 * Math.pow(t / duration, 1.7) + 0.45 * Math.sin(t * 2.1) + 0.3 * Math.sin(t * 5.3);
    });
    return {
      taskId: "breath",
      activeDurationSec: duration,
      recordedDurationSec: 10.2,
      targetDurationSec: 12,
      evennessDb: 2.4,
      supportDb: 4.8,
      continuity: 0.93,
      meanLevelDb: -31.5,
      vibrato: null,
      chart: { kind: "envelope", unit: "dB", x: chart.x, y: chart.y },
    };
  },
  resonance: () => {
    const markerTimes = [0.22, 0.94, 1.66, 2.38, 3.1, 3.84];
    const syllableCount = markerTimes.length;
    const chart = makeSeries(100, 0, 4.8, (t) => {
      let value = 0;
      for (const marker of markerTimes) {
        value += Math.exp(-Math.pow((t - marker) / 0.23, 2)) * (0.58 + 0.1 * Math.sin(marker * 3.1));
      }
      return 100 * Math.min(1, value);
    });
    return {
      taskId: "resonance",
      activeDurationSec: 4.8,
      recordedDurationSec: 5.4,
      targetDurationSec: 10,
      targetSyllables: 6,
      syllableCount,
      syllableTimes: markerTimes,
      onsetMs: 80,
      centroidHz: 1500,
      ringRatio: 0.12,
      bodyRatio: 0.3,
      hnrDb: 15.5,
      voicedRatio: 0.82,
      meanLevelDb: -24.5,
      voiceFrames: 260,
      vibrato: vibratoProfile(0.5, 0.55, 0.36, 0.74),
      chart: {
        kind: "syllables",
        unit: "% 能量",
        x: chart.x,
        y: chart.y,
        markers: markerTimes,
      },
    };
  },
  closure: () => {
    const chart = makeSeries(70, 0.15, 6.05, (t) => {
      return 8.4 + 4.8 * (1 - Math.exp(-t / 1.1)) + 0.35 * Math.sin(t * 2.5);
    });
    const p = vibratoProfile(0.55, 0.68, 0.44, 0.62);
    p.crops = 5;
    return {
      taskId: "closure",
      activeDurationSec: 5.8,
      recordedDurationSec: 6.5,
      targetDurationSec: 6,
      hnrDb: 12.5,
      voicedRatio: 0.86,
      pitchMedianHz: 220,
      spreadCents: 28,
      amplitudeStdDb: 2.0,
      attackMs: 80,
      meanLevelDb: -27,
      voiceFrames: 320,
      vibrato: p,
      chart: { kind: "hnr", unit: "dB", x: chart.x, y: chart.y },
    };
  },
  pitch: () => {
    const note = NOTE_MAP.C4;
    const targetHz = note.hz;
    const chart = makeSeries(
      80,
      0.2,
      4.7,
      (t) =>
        -19 -
        5.3 * Math.pow((t - 0.2) / 4.5, 1.3) +
        7.5 * Math.sin(2 * Math.PI * 5.1 * t) +
        2.2 * Math.sin(2 * Math.PI * 0.7 * t)
    );
    return {
      taskId: "pitch",
      activeDurationSec: 4.7,
      recordedDurationSec: 5.2,
      targetDurationSec: 5,
      targetNote: note,
      targetHz,
      medianHz: targetHz * Math.pow(2, -32 / 1200),
      medianCents: -32,
      spreadCents: 22,
      driftCents: -24,
      voicedRatio: 0.9,
      voiceFrames: 300,
      meanLevelDb: -25,
      hnrDb: 16,
      vibrato: vibratoProfile(0.56, 0.54, 0.3, 0.74),
      chart: {
        kind: "pitch",
        unit: "音分",
        x: chart.x,
        y: chart.y,
        band: 50,
        targetHz,
        targetName: note.name,
      },
    };
  },
};

export function buildDemoResult(taskId) {
  const makeRaw = DEMO_RAW[taskId];
  if (!makeRaw) throw new Error(`No demo for ${taskId}`);
  return {
    ...scoreSession(taskId, makeRaw()),
    demo: true,
  };
}
