/**
 * Task-specific acoustic analysis.
 *
 * Two complementary layers:
 *   1. lightweight, explainable DSP (envelope, YIN pitch, spectral centroid,
 *      HNR proxy, syllable peaks) runs locally on every recording;
 *   2. the pretrained Vibrato v2.2 quality head scores short voiced crops for
 *      brightness / breathiness / strain / power.
 *
 * `analyzeTask` is async because the Vibrato crops yield to the event loop. It
 * is safe to call from a module worker.
 */

import { getTask, NOTE_MAP } from "./exercises.js";
import {
  analyzeEnvelope,
  decimateAverage,
  downsampleSeries,
  findProminentPeaks,
  mean,
  median,
  measureRiseMs,
  movingAverage,
  pitchTrack,
  resampleWindowedSinc,
  spectralStats,
  std,
  clamp,
} from "./dsp.js";
import { VIBRATO_SAMPLE_RATE } from "./vibrato.js";
import { analyzeVoiceMetrics } from "./dsp-voice.js";

export class AnalysisError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "AnalysisError";
    this.code = code;
  }
}

const VOICE_TARGET_SR = 12000;
const PITCH_FRAME_SECONDS = 0.064;
const PITCH_HOP_SECONDS = 0.01;
const SYLLABLE_MIN_DISTANCE_SECONDS = 0.16;
const MAX_VIBRATO_CROPS = 5;

function progress(onProgress, stage, ratio, label) {
  if (typeof onProgress !== "function") return;
  try {
    onProgress({ stage, ratio: clamp(ratio, 0, 1), label });
  } catch {
    // UI callbacks must never break analysis.
  }
}

function activeAtPitch(env, pitch) {
  const mask = new Uint8Array(pitch.nFrames);
  for (let i = 0; i < pitch.nFrames; i++) {
    const fineIndex = Math.round(
      (pitch.times[i] - env.frameLength / (2 * env.sr)) / env.hopSec
    );
    if (fineIndex >= 0 && fineIndex < env.nFrames) mask[i] = env.active[fineIndex];
  }
  return mask;
}

function voicedIndicesFor(env, pitch) {
  const activeMask = activeAtPitch(env, pitch);
  const voiced = [];
  let activeFrames = 0;
  for (let i = 0; i < pitch.nFrames; i++) {
    if (!activeMask[i]) continue;
    activeFrames++;
    if (pitch.voiced[i]) voiced.push(i);
  }
  return { activeMask, voiced, activeFrames };
}

function centralSlice(values, fraction = 0.15) {
  const cut = Math.floor(values.length * fraction);
  return values.slice(cut, Math.max(cut + 1, values.length - cut));
}

function quantileTimes(times, count) {
  if (!times.length) return [];
  if (count <= 1) return [times[Math.floor(times.length / 2)]];
  const selected = [];
  for (let i = 0; i < count; i++) {
    const q = 0.1 + (0.8 * i) / (count - 1);
    selected.push(times[Math.min(times.length - 1, Math.round(q * (times.length - 1)))]);
  }
  return selected;
}

function pointsFor(xs, ys, maxPoints = 180) {
  const { xs: outX, ys: outY } = downsampleSeries(xs, ys, maxPoints);
  return {
    x: outX.map((v) => Number(v.toFixed(3))),
    y: outY.map((v) => Number(v.toFixed(3))),
  };
}

function meanDbOfActive(env) {
  const values = [];
  for (let i = 0; i < env.nFrames; i++) if (env.active[i]) values.push(env.db[i]);
  return values.length ? mean(values) : env.peakDb;
}

async function vibratoAnalysis(rawSamples, sampleRate, voicedTimes, task, options) {
  if (!task.vibrato || !options.vibratoModel || options.skipVibrato) return null;
  const audio16k = resampleWindowedSinc(rawSamples, sampleRate, VIBRATO_SAMPLE_RATE);
  const count = Math.min(
    MAX_VIBRATO_CROPS,
    Math.max(1, Number(options.maxCrops) || MAX_VIBRATO_CROPS)
  );
  const centers = quantileTimes(voicedTimes, count);
  const result = await options.vibratoModel.analyze(audio16k, {
    maxCrops: count,
    centerTimes: centers,
    onProgress: (done, total) => {
      progress(
        options.onProgress,
        "model",
        0.45 + 0.45 * (done / Math.max(1, total)),
        "Vibrato 正在听你的音色…"
      );
    },
  });
  return {
    used: true,
    crops: result.crops,
    quality: {
      brightness: result.quality[0],
      breathiness: result.quality[1],
      strain: result.quality[2],
      power: result.quality[3],
      stability: result.quality[4],
    },
    std: {
      brightness: result.std[0],
      breathiness: result.std[1],
      strain: result.std[2],
      power: result.std[3],
      stability: result.std[4],
    },
  };
}

function breakIntoAnalysisPhases(taskId) {
  return taskId === "breath"
    ? "正在测量气流包络与时长…"
    : "正在提取音高、起音与共鸣特征…";
}

/**
 * @param {string} taskId
 * @param {Float32Array} rawSamples mono PCM
 * @param {number} sampleRate
 * @param {{targetNote?: string, vibratoModel?: import('./vibrato.js').VibratoQuality,
 *          skipVibrato?: boolean, maxCrops?: number,
 *          onProgress?: (p:{stage:string,ratio:number,label:string})=>void}} [options]
 */
export async function analyzeTask(taskId, rawSamples, sampleRate, options = {}) {
  const task = getTask(taskId);
  if (!(rawSamples instanceof Float32Array)) {
    throw new AnalysisError("BAD_INPUT", "音频数据格式不正确。");
  }
  if (!Number.isFinite(sampleRate) || sampleRate < 8000) {
    throw new AnalysisError("BAD_INPUT", "无法识别当前录音设备。");
  }
  if (rawSamples.length < sampleRate * 0.25) {
    throw new AnalysisError("NO_AUDIO", "录音太短了，请完整做一次练习再试。");
  }

  const factor = Math.max(1, Math.round(sampleRate / VOICE_TARGET_SR));
  const voiceSamples = decimateAverage(rawSamples, factor);
  const voiceSr = sampleRate / factor;
  progress(options.onProgress, "dsp", 0.08, breakIntoAnalysisPhases(taskId));

  const env = analyzeEnvelope(voiceSamples, voiceSr, {
    frameSec: 0.04,
    hopSec: 0.01,
    bridgeGapsMs: 80,
  });
  if (env.firstActive < 0 || env.activeDuration < 0.3) {
    throw new AnalysisError(
      "NO_AUDIO",
      "没有检测到足够长的声音。请靠近麦克风、用正常音量再试一次。"
    );
  }

  if (taskId === "breath") {
    const duration = env.activeDuration;
    const trimFrames = Math.round(0.12 / env.hopSec);
    const steadyStart = env.firstActive + trimFrames;
    const steadyEnd = env.lastActive - trimFrames;
    let steadyDb = [];
    if (steadyEnd - steadyStart > 12) {
      for (let i = steadyStart; i <= steadyEnd; i++) if (env.active[i]) steadyDb.push(env.db[i]);
    }
    if (steadyDb.length < 8) {
      steadyDb = [];
      for (let i = env.firstActive; i <= env.lastActive; i++) {
        if (env.active[i]) steadyDb.push(env.db[i]);
      }
    }
    const evennessDb = std(steadyDb);
    const earlyCount = Math.max(1, Math.floor(steadyDb.length * 0.28));
    const lateCount = Math.max(1, Math.floor(steadyDb.length * 0.28));
    const earlyMeanDb = mean(steadyDb.slice(0, earlyCount));
    const lateMeanDb = mean(steadyDb.slice(steadyDb.length - lateCount));
    const supportDb = earlyMeanDb - lateMeanDb;
    const activeDb = [];
    for (let i = 0; i < env.nFrames; i++) if (env.active[i]) activeDb.push(env.db[i]);
    const xs = [];
    const ys = [];
    for (let i = env.firstActive; i <= env.lastActive; i++) {
      xs.push(env.times[i]);
      ys.push(env.db[i]);
    }
    const points = pointsFor(xs, ys, 160);
    return {
      taskId,
      level: "analysis",
      activeDurationSec: duration,
      recordedDurationSec: rawSamples.length / sampleRate,
      targetDurationSec: task.targetSeconds,
      evennessDb,
      supportDb,
      continuity: env.continuity,
      meanLevelDb: mean(activeDb),
      vibrato: null,
      chart: {
        kind: "envelope",
        unit: "dB",
        x: points.x,
        y: points.y,
      },
    };
  }

  progress(options.onProgress, "dsp", 0.16, "正在追踪音高与稳定性…");
  const pitch = pitchTrack(voiceSamples, voiceSr, {
    frameLength: Math.round(voiceSr * PITCH_FRAME_SECONDS),
    hopSec: PITCH_HOP_SECONDS,
  });
  if (!pitch.nFrames) {
    throw new AnalysisError("NO_AUDIO", "录音太短，无法完成音高分析。");
  }
  const { activeMask, voiced, activeFrames } = voicedIndicesFor(env, pitch);
  if (voiced.length < 8) {
    throw new AnalysisError(
      "NO_VOICE",
      "没有检测到稳定的嗓音。请用“啊——”或“嗯——”持续发声，并靠近麦克风一些。"
    );
  }
  const voicedRatio = voiced.length / Math.max(1, activeFrames);
  const hnrValues = voiced.map((i) => pitch.hnrDb[i]);
  const hnrDb = median(hnrValues);
  const voicedTimes = voiced.map((i) => pitch.times[i]);
  const levelDb = meanDbOfActive(env);
  progress(options.onProgress, "dsp", 0.32, "正在准备音色分析片段…");
  const advanced = analyzeVoiceMetrics(voiceSamples, voiceSr, pitch, env);
  progress(options.onProgress, "dsp", 0.38, "正在读取共振峰与周期扰动…");
  const vibrato = await vibratoAnalysis(rawSamples, sampleRate, voicedTimes, task, options);
  progress(options.onProgress, "dsp", 0.93, "正在整理这一次的声音…");

  if (taskId === "pitch") {
    const note = NOTE_MAP[options.targetNote] || NOTE_MAP.C4;
    const targetHz = note.hz;
    const central = centralSlice(voiced, 0.15);
    const centsAll = central.map((i) => 1200 * Math.log2(pitch.hz[i] / targetHz));
    const medianCents = median(centsAll);
    const spreadCents = std(centsAll, medianCents);
    const tailLength = Math.max(3, Math.round(voiced.length * 0.2));
    const tailCents = median(
      voiced.slice(Math.max(0, voiced.length - tailLength)).map((i) => pitch.hz[i])
    );
    const driftCents =
      1200 * Math.log2(tailCents / targetHz) - medianCents;
    const xs = voiced.map((i) => pitch.times[i]);
    const ys = voiced.map((i) => 1200 * Math.log2(pitch.hz[i] / targetHz));
    const points = pointsFor(xs, ys, 180);
    return {
      taskId,
      level: "analysis",
      activeDurationSec: env.activeDuration,
      recordedDurationSec: rawSamples.length / sampleRate,
      targetDurationSec: task.targetSeconds,
      targetNote: note,
      targetHz,
      medianHz: targetHz * Math.pow(2, medianCents / 1200),
      medianCents,
      spreadCents,
      driftCents,
      voicedRatio,
      voiceFrames: voiced.length,
      meanLevelDb: levelDb,
      hnrDb,
      vibrato,
      advanced,
      chart: {
        kind: "pitch",
        unit: "音分",
        x: points.x,
        y: points.y,
        band: 50,
        targetHz,
        targetName: note.name,
      },
    };
  }

  if (taskId === "closure") {
    const steady = centralSlice(
      voiced.map((i) => pitch.hz[i]),
      0.15
    );
    const medianHz = median(steady);
    const spreadCents = std(
      steady.map((hz) => 1200 * Math.log2(hz / medianHz)),
      0
    );
    const activeDb = [];
    for (let i = 0; i < env.nFrames; i++) if (env.active[i]) activeDb.push(env.db[i]);
    const trimmedCount = Math.floor(activeDb.length * 0.15);
    const amplitudeSlice = activeDb.slice(trimmedCount, activeDb.length - trimmedCount);
    const amplitudeStdDb = std(amplitudeSlice);

    // Attack: highest local energy peak in the first second, then 20→80% rise.
    const light = movingAverage(env.rms, 3);
    const attackRegionStart = env.firstActive;
    const attackRegionEnd = Math.min(
      env.lastActive,
      env.firstActive + Math.round(1.0 / env.hopSec)
    );
    const attackSegment = light.slice(attackRegionStart, attackRegionEnd + 1);
    const attackPeaks = findProminentPeaks(attackSegment, {
      minDistance: Math.round(0.12 / env.hopSec),
      minProminence: 0.04 * Math.max(...attackSegment),
      minHeight: 0.08 * Math.max(...attackSegment),
    });
    const attackPeak =
      attackPeaks.length > 0
        ? attackRegionStart + attackPeaks.reduce((a, b) => (b.value > a.value ? b : a)).index
        : env.firstActive;
    const attackMs = measureRiseMs(light, attackPeak, env.hopSec);

    const hnrSeries = voiced.map((i) => pitch.hnrDb[i]);
    const points = pointsFor(
      voiced.map((i) => pitch.times[i]),
      hnrSeries,
      180
    );
    return {
      taskId,
      level: "analysis",
      activeDurationSec: env.activeDuration,
      recordedDurationSec: rawSamples.length / sampleRate,
      targetDurationSec: task.targetSeconds,
      hnrDb,
      voicedRatio,
      pitchMedianHz: medianHz,
      spreadCents,
      amplitudeStdDb,
      attackMs,
      meanLevelDb: levelDb,
      voiceFrames: voiced.length,
      vibrato,
      advanced,
      chart: {
        kind: "hnr",
        unit: "dB",
        x: points.x,
        y: points.y,
      },
    };
  }

  if (taskId === "resonance") {
    const spectral = spectralStats(voiceSamples, voiceSr, pitch, {
      activeMask,
      frameSize: 1024,
    });
    const targetSyllables = task.phrase.length;
    const smooth = movingAverage(env.rms, 5);
    const light = movingAverage(env.rms, 3);
    const segmentStart = env.firstActive;
    const segmentEnd = env.lastActive;
    const segment = smooth.slice(segmentStart, segmentEnd + 1);
    const segmentMax = Math.max(1e-9, ...segment);
    const peaks = findProminentPeaks(segment, {
      minDistance: Math.round(SYLLABLE_MIN_DISTANCE_SECONDS / env.hopSec),
      minProminence: 0.065 * segmentMax,
      minHeight: 0.12 * segmentMax,
    });
    const peakGlobalIndices = peaks.map((p) => p.index + segmentStart);
    const riseTimes = peakGlobalIndices
      .map((index) => measureRiseMs(light, index, env.hopSec))
      .filter((value) => Number.isFinite(value));
    const onsetMs = riseTimes.length ? median(riseTimes) : 240;
    const syllableTimes = peakGlobalIndices.map((i) => env.times[i]);
    const syllableCount = peakGlobalIndices.length;
    const maxRms = Math.max(1e-9, ...env.rms);
    const chartTimes = [];
    const chartRms = [];
    for (let i = env.firstActive; i <= env.lastActive; i++) {
      chartTimes.push(env.times[i]);
      chartRms.push(env.rms[i] / maxRms);
    }
    const points = pointsFor(chartTimes, chartRms, 180);
    return {
      taskId,
      level: "analysis",
      activeDurationSec: env.activeDuration,
      recordedDurationSec: rawSamples.length / sampleRate,
      targetDurationSec: task.targetSeconds,
      targetSyllables,
      syllableCount,
      syllableTimes,
      onsetMs,
      centroidHz: spectral.centroidHz,
      ringRatio: spectral.ringRatio,
      bodyRatio: spectral.bodyRatio,
      hnrDb,
      voicedRatio,
      meanLevelDb: levelDb,
      voiceFrames: voiced.length,
      vibrato,
      advanced,
      chart: {
        kind: "syllables",
        unit: "% 能量",
        x: points.x,
        y: points.y.map((v) => v * 100),
        markers: syllableTimes.map((v) => Number(v.toFixed(3))),
      },
    };
  }

  throw new AnalysisError("BAD_TASK", "未知的训练项目。");
}
