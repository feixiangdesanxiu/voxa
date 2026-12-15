/**
 * Practice Lab and Song Practice analysis.
 *
 * This module builds pitch targets (scales, arpeggios, ear-training patterns)
 * and keeps a second, sequence-aware analysis path for:
 *   - multi-note pitch exercises and ear-training sing-back;
 *   - imported local songs with note targets.
 *
 * It shares the same YIN/pitch/envelope DSP as the four core drills and can
 * run the local Vibrato quality head on user recordings. All processing stays
 * in the browser.
 */

import { NOTE_MAP } from "./exercises.js";
import {
  analyzeEnvelope,
  clamp,
  decimateAverage,
  downsampleSeries,
  median,
  pitchTrack,
  resampleWindowedSinc,
  std,
} from "./dsp.js";
import { VIBRATO_SAMPLE_RATE } from "./vibrato.js";

const VOICE_TARGET_SR = 12000;
const PITCH_FRAME_SECONDS = 0.064;
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export const PENTATONIC_DEGREES = [0, 2, 4, 7, 9, 12];
export const PENTATONIC_LABELS = ["Do", "Re", "Mi", "Sol", "La", "高 Do"];
export const ARPEGGIO_DEGREES = [0, 4, 7, 12, 7, 4, 0];
export const ARPEGGIO_LABELS = ["Do", "Mi", "Sol", "高 Do", "Sol", "Mi", "Do"];

const PITCH_NOTE = {
  leadIn: 0.78,
  step: 0.74,
  duration: 0.58,
};

export const PRACTICE_TASKS = {
  "lab-scale": {
    id: "lab-scale",
    name: "五声音阶",
    english: "PENTATONIC SCALE",
    accent: "#7fdc99",
    accentRgb: "127, 220, 153",
    icon: "tuning",
    nextStep:
      "把五个音拆成两段：Do–Re–Mi，再 Sol–La–高 Do；每段唱准后，再连起来。",
    cue: "先听音，再开口；每个音唱到“稳”再换下一个，不要赶着跑完。",
    vibratoNote:
      "本项以音高和旋律完整度为主，不把音色模型指数计入得分。",
  },
  "lab-arpeggio": {
    id: "lab-arpeggio",
    name: "琶音跳唱",
    english: "ARPEGGIO LEAPS",
    accent: "#ffb15c",
    accentRgb: "255, 177, 92",
    icon: "pulse",
    nextStep:
      "先只在心里唱 Do–Mi–Sol，再把三个音唱出来；高音不要往上“够”，保持喉咙松开。",
    cue: "大跳时先想好顶上的音，再让气息平稳地送过去；音与音之间留一点缝，不要滑上去。",
    vibratoNote:
      "本项以音高和跳进准确度为主，不把音色模型指数计入得分。",
  },
  "lab-vibrato": {
    id: "lab-vibrato",
    name: "长音与颤音",
    english: "SUSTAIN & VIBRATO",
    accent: "#ff7f9f",
    accentRgb: "255, 127, 159",
    icon: "wave",
    nextStep:
      "先唱 4 秒直音，保持音高像一条线；稳定后，再在中间两秒尝试轻柔、均匀的小幅摆动。",
    cue: "颤音不是故意抖喉咙，而是放松、持续送气时自然出现的周期波动；先稳住，再让它自然发生。",
    vibratoNote:
      "颤音速率与幅度由本机 YIN 音高轨迹估算；Vibrato 的音色指数只作参考，不作为颤音得分。",
  },
  "lab-ear": {
    id: "lab-ear",
    name: "旋律模唱",
    english: "SING-BACK GAME",
    accent: "#7fb8ff",
    accentRgb: "127, 184, 255",
    icon: "music",
    nextStep:
      "先不发声，把旋律在心里唱一遍，再开口；如果中间丢了一个音，先拆成两段模唱。",
    cue: "听清楚旋律的方向，再跟唱；不要被上一个音拖住，下一个音要提前想好。",
    vibratoNote:
      "本项是音高与旋律记忆练习，不把音色模型指数计入得分。",
  },
  "lab-range": {
    id: "lab-range",
    name: "音域滑梯",
    english: "RANGE GLISSANDO",
    accent: "#7fb8ff",
    accentRgb: "127, 184, 255",
    icon: "trend",
    nextStep:
      "音域不是越高越好。先每周测一次，保持同样的滑梯动作，观察自己的舒服音域有没有慢慢变宽。",
    cue: "用一条连续的“呜”从低滑到高，不要突然往上喊；遇到挤压或疼痛就停。",
    vibratoNote:
      "本项只测量滑梯上的音高范围，不运行音色模型，也不评价“高音能力”。",
  },
  song: {
    id: "song",
    name: "歌曲跟练",
    english: "SONG PRACTICE",
    accent: "#ff9e7a",
    accentRgb: "255, 158, 122",
    icon: "music",
    nextStep:
      "不要从头硬跟整首。先用半速跟一句，确认每个音落点，再把两句连起来。",
    cue: "先戴耳机，把伴奏当作背景；注意力放在自己的音高落点和每句最后一个音。",
    vibratoNote:
      "Vibrato 提供明亮度、气息感、紧张度与支撑力；歌曲得分以音高和逐句完成度为主。",
  },
};

export const LAB_MODES = {
  scale: {
    id: "scale",
    taskId: "lab-scale",
    name: "五声音阶",
    short: "音阶",
    english: "PENTATONIC",
    description:
      "从舒服的根音出发，把 Do–Re–Mi–Sol–La–高 Do 一口气唱上去，再让每个音落稳。",
    guide: [
      "先试听整条旋律，记住每个音的落点。",
      "录音时把每个音唱到“稳”再换下一个，不追求快。",
      "音阶不是一条滑梯：每个音之间要有清楚的边界。",
    ],
    maxDuration: 6.4,
  },
  arpeggio: {
    id: "arpeggio",
    taskId: "lab-arpeggio",
    name: "琶音跳唱",
    short: "琶音",
    english: "ARPEGGIO",
    description:
      "用 Do–Mi–Sol–高 Do–Sol–Mi–Do 练习大跳音程，先想好目标音，再让声音准确落下去。",
    guide: [
      "先试听琶音，在大跳前提前想好顶上的音。",
      "高音不要往上够，保持喉咙放松；声音落点要一次到位。",
      "如果大跳总是不准，先把每个音唱成短音，再连成一条旋律。",
    ],
    maxDuration: 7.1,
  },
  vibrato: {
    id: "vibrato",
    taskId: "lab-vibrato",
    name: "长音与颤音",
    short: "长音",
    english: "SUSTAIN & VIBRATO",
    description:
      "先唱一条稳定的长音，再试着加入轻柔、均匀的颤音。我们会估算颤音的速率与幅度。",
    guide: [
      "先选一个舒服的音，唱 6 秒；尾音不要掉。",
      "先追求音高稳定，再尝试放松地让声音产生自然波动。",
      "不要为了“抖”而用力压喉咙；幅度减小、频率均匀更重要。",
    ],
    maxDuration: 7.9,
  },
  range: {
    id: "range",
    taskId: "lab-range",
    name: "音域滑梯",
    short: "音域",
    english: "RANGE GLISSANDO",
    description:
      "从最舒服的低音轻轻滑到高音，再滑回来。我们只记录你当前能稳定触达的大致音域，不评价“高低”。",
    guide: [
      "用“呜”或“啊”从低到高连续滑动，不要突然往上喊。",
      "高音碰到舒服的上限就停下，不要挤压或硬顶。",
      "结果是你这一次测到的近似音域，不是音乐能力的标签。",
    ],
    maxDuration: 8.0,
  },
};

export const EAR_QUESTION_TYPES = {
  interval: { id: "interval", name: "音程辨别", english: "INTERVALS" },
  degree: { id: "degree", name: "音阶级数", english: "SCALE DEGREES" },
  singback: { id: "singback", name: "旋律模唱", english: "SING-BACK" },
};

const INTERVALS = [
  { semitones: 1, name: "小二度", short: "m2" },
  { semitones: 2, name: "大二度", short: "M2" },
  { semitones: 3, name: "小三度", short: "m3" },
  { semitones: 4, name: "大三度", short: "M3" },
  { semitones: 5, name: "纯四度", short: "P4" },
  { semitones: 7, name: "纯五度", short: "P5" },
  { semitones: 9, name: "大六度", short: "M6" },
  { semitones: 12, name: "纯八度", short: "P8" },
];

const SCALE_LABELS = ["Do", "Re", "Mi", "Fa", "Sol", "La", "Si"];
const SCALE_DEGREES = [0, 2, 4, 5, 7, 9, 11];

export class PracticeError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "PracticeError";
    this.code = code;
  }
}

/* --------------------------------------------------------------- pitch helpers */

export function midiToHz(midi) {
  return 440 * Math.pow(2, (Number(midi) - 69) / 12);
}

export function midiToName(midi) {
  const value = Math.round(Number(midi));
  if (!Number.isFinite(value)) return "—";
  const octave = Math.floor(value / 12) - 1;
  return `${NOTE_NAMES[((value % 12) + 12) % 12]}${octave}`;
}

export function midiToSolfege(midi) {
  const value = Number(midi);
  if (!Number.isFinite(value)) return "—";
  const pc = ((Math.round(value) % 12) + 12) % 12;
  const table = { 0: "Do", 2: "Re", 4: "Mi", 5: "Fa", 7: "Sol", 9: "La", 11: "Si" };
  return table[pc] || "—";
}

export function noteNameToMidi(name) {
  const match = /^([A-Ga-g])([#b]?)(-?\d+)$/.exec(String(name || "").trim());
  if (!match) return null;
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[match[1].toUpperCase()];
  const accidental = match[2] === "#" ? 1 : match[2] === "b" ? -1 : 0;
  return (Number(match[3]) + 1) * 12 + base + accidental;
}

export function noteIdToMidi(noteId) {
  const parsed = noteNameToMidi(noteId);
  if (parsed !== null) return parsed;
  return NOTE_MAP[noteId]?.hz ? Math.round(69 + 12 * Math.log2(NOTE_MAP[noteId].hz / 440)) : 60;
}

function centsBetween(hz, targetHz) {
  if (!Number.isFinite(hz) || !Number.isFinite(targetHz) || hz <= 0 || targetHz <= 0) return NaN;
  return 1200 * Math.log2(hz / targetHz);
}

function quantile(sorted, q) {
  if (!sorted.length) return null;
  const index = clamp(q, 0, 1) * (sorted.length - 1);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return sorted[lower];
  const weight = index - lower;
  return sorted[lower] * (1 - weight) + sorted[upper] * weight;
}

/* ------------------------------------------------------------------- targets */

function makeTargetNotes(rootMidi, degrees, labels, options = {}) {
  const leadIn = options.leadIn ?? PITCH_NOTE.leadIn;
  const step = options.step ?? PITCH_NOTE.step;
  const duration = options.duration ?? PITCH_NOTE.duration;
  const lineText = options.lineText || "";
  return degrees.map((degree, index) => {
    const start = leadIn + index * step;
    const midi = Math.round(rootMidi + degree);
    return {
      start,
      end: start + duration,
      midi,
      hz: midiToHz(midi),
      text: labels[index] || midiToSolfege(midi),
      lineIndex: 0,
      lineText,
    };
  });
}

export function buildScaleTargets(rootMidi = 60, options = {}) {
  return makeTargetNotes(rootMidi, PENTATONIC_DEGREES, PENTATONIC_LABELS, {
    ...options,
    lineText: options.lineText || "五声音阶 · Do Re Mi Sol La 高 Do",
  });
}

export function buildArpeggioTargets(rootMidi = 60, options = {}) {
  return makeTargetNotes(rootMidi, ARPEGGIO_DEGREES, ARPEGGIO_LABELS, {
    ...options,
    lineText: options.lineText || "琶音 · Do Mi Sol 高 Do Sol Mi Do",
  });
}

export function buildVibratoTargets(rootMidi = 60, options = {}) {
  const duration = options.duration ?? 6.0;
  const start = options.start ?? 0.9;
  const midi = Math.round(rootMidi);
  return [
    {
      start,
      end: start + duration,
      midi,
      hz: midiToHz(midi),
      text: midiToName(midi),
      lineIndex: 0,
      lineText: "长音 · 稳定的音高",
    },
  ];
}

export function buildEarPatternTargets(rootMidi = 60, options = {}) {
  const random = typeof options.random === "function" ? options.random : Math.random;
  const degrees = [];
  for (let i = 0; i < 4; i++) {
    degrees.push(PENTATONIC_DEGREES[Math.floor(random() * PENTATONIC_DEGREES.length)]);
  }
  const labels = degrees.map((degree) => {
    const index = PENTATONIC_DEGREES.indexOf(degree);
    return PENTATONIC_LABELS[index] || midiToSolfege(rootMidi + degree);
  });
  return makeTargetNotes(rootMidi, degrees, labels, {
    leadIn: options.leadIn ?? 0.86,
    step: options.step ?? 0.78,
    duration: options.duration ?? 0.58,
    lineText: "模唱旋律",
  });
}

export function targetNotesForLabMode(mode, rootMidi, options = {}) {
  if (mode === "scale") return buildScaleTargets(rootMidi, options);
  if (mode === "arpeggio") return buildArpeggioTargets(rootMidi, options);
  if (mode === "vibrato") return buildVibratoTargets(rootMidi, options);
  if (mode === "ear") {
    return options.targets?.length ? options.targets : buildEarPatternTargets(rootMidi, options);
  }
  return [];
}

export function labMaxDuration(mode, targets = []) {
  if (mode === "range") return LAB_MODES.range.maxDuration;
  if (mode === "vibrato") {
    const note = targets[0];
    return note ? Math.min(LAB_MODES.vibrato.maxDuration, note.end + 0.9) : LAB_MODES.vibrato.maxDuration;
  }
  if (mode === "ear") {
    const last = targets[targets.length - 1];
    return last ? Math.min(6.8, last.end + 1.0) : 6.8;
  }
  const last = targets[targets.length - 1];
  return last ? Math.min(LAB_MODES[mode]?.maxDuration || 7.2, last.end + 1.0) : 7.2;
}

/* ------------------------------------------------------------- ear training */

export function makeIntervalQuestion(options = {}) {
  const random = typeof options.random === "function" ? options.random : Math.random;
  const rootMidi = 60 + Math.floor(random() * 8);
  const interval = INTERVALS[Math.floor(random() * INTERVALS.length)];
  return {
    kind: "interval",
    rootMidi,
    interval,
    targetMidi: rootMidi + interval.semitones,
    formula: `${interval.semitones} 个半音`,
    questionFreqs: [midiToHz(rootMidi), midiToHz(rootMidi + interval.semitones)],
    options: INTERVALS.map((item) => item.name),
    answer: interval.name,
  };
}

export function makeDegreeQuestion(options = {}) {
  const random = typeof options.random === "function" ? options.random : Math.random;
  const rootMidi = 60;
  const degreeIndex = Math.floor(random() * SCALE_DEGREES.length);
  const degree = degreeIndex + 1;
  const targetMidi = rootMidi + SCALE_DEGREES[degreeIndex];
  return {
    kind: "degree",
    rootMidi,
    degree,
    targetMidi,
    // The eight-note context establishes the key before the mystery note.
    contextMidis: [...SCALE_DEGREES.map((d) => rootMidi + d), rootMidi + 12],
    questionMidi: targetMidi,
    options: [1, 2, 3, 4, 5, 6, 7],
    optionLabels: ["1 Do", "2 Re", "3 Mi", "4 Fa", "5 Sol", "6 La", "7 Si"],
    answer: degree,
    answerLabel: `${degree} ${SCALE_LABELS[degreeIndex]}`,
  };
}

/* ------------------------------------------------------------ analysis helpers */

function progress(callback, stage, ratio, label) {
  if (typeof callback !== "function") return;
  try {
    callback({ stage, ratio: clamp(ratio, 0, 1), label });
  } catch {
    // UI callbacks must not break analysis.
  }
}

function activeMaskForPitch(env, pitch) {
  const mask = new Uint8Array(pitch.nFrames);
  for (let i = 0; i < pitch.nFrames; i++) {
    const fineIndex = Math.round((pitch.times[i] - env.frameLength / (2 * env.sr)) / env.hopSec);
    if (fineIndex >= 0 && fineIndex < env.nFrames) mask[i] = env.active[fineIndex];
  }
  return mask;
}

function prepVoice(rawSamples, sampleRate, options = {}) {
  if (!(rawSamples instanceof Float32Array)) {
    throw new PracticeError("BAD_INPUT", "音频数据格式不正确。");
  }
  if (!Number.isFinite(sampleRate) || sampleRate < 8000) {
    throw new PracticeError("BAD_INPUT", "无法识别当前录音设备。");
  }
  if (rawSamples.length < sampleRate * 0.25) {
    throw new PracticeError("NO_AUDIO", "录音太短了，请完整做一次练习再试。");
  }
  const factor = Math.max(1, Math.round(sampleRate / VOICE_TARGET_SR));
  const voiceSamples = decimateAverage(rawSamples, factor);
  const voiceSr = sampleRate / factor;
  const env = analyzeEnvelope(voiceSamples, voiceSr, {
    frameSec: 0.04,
    hopSec: 0.01,
    bridgeGapsMs: 80,
  });
  if (env.firstActive < 0 || env.activeDuration < 0.2) {
    throw new PracticeError(
      "NO_AUDIO",
      "没有检测到足够长的声音。请靠近麦克风、用正常音量再试一次。"
    );
  }
  const pitch = pitchTrack(voiceSamples, voiceSr, {
    frameLength: Math.round(voiceSr * PITCH_FRAME_SECONDS),
    hopSec: options.hopSec ?? 0.01,
  });
  if (!pitch.nFrames) {
    throw new PracticeError("NO_AUDIO", "录音太短，无法完成音高分析。");
  }
  return { factor, voiceSamples, voiceSr, env, pitch };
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

async function analyzeVibratoQuality(rawSamples, sampleRate, voicedTimes, options = {}) {
  if (!options.vibratoModel || options.includeVoiceQuality === false) return null;
  if (!voicedTimes.length) return null;
  const audio16k = resampleWindowedSinc(rawSamples, sampleRate, VIBRATO_SAMPLE_RATE);
  const count = Math.min(5, Math.max(1, Number(options.maxCrops) || 5));
  const centers = quantileTimes(voicedTimes, count);
  const result = await options.vibratoModel.analyze(audio16k, {
    maxCrops: count,
    centerTimes: centers,
    onProgress: (done, total) => {
      progress(
        options.onProgress,
        "model",
        0.74 + 0.16 * (done / Math.max(1, total)),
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

async function analyzeAdvanced(voiceSamples, voiceSr, pitch, env) {
  try {
    const module = await import("./dsp-voice.js");
    if (typeof module.analyzeVoiceMetrics !== "function") return null;
    return module.analyzeVoiceMetrics(voiceSamples, voiceSr, pitch, env);
  } catch {
    return null;
  }
}

function frameWindow(pitch, start, end) {
  const indices = [];
  for (let i = 0; i < pitch.nFrames; i++) {
    const t = pitch.times[i];
    if (t >= start && t <= end) indices.push(i);
  }
  return indices;
}

function stableWindow(note) {
  const duration = Math.max(0.05, note.end - note.start);
  const guard = Math.min(0.12, duration * 0.18);
  const start = note.start + guard;
  const end = Math.max(start + 0.05, note.end - guard);
  return { start, end };
}

function noteAccuracyText(cents) {
  if (!Number.isFinite(cents)) return "没有检测到稳定音高";
  const abs = Math.abs(cents);
  if (abs <= 15) return "非常准";
  if (abs <= 35) return "基本准";
  if (abs <= 60) return "略偏";
  return "偏离目标";
}

/**
 * Analyze a sequence of target notes. Returns per-note/per-line results plus
 * overall pitch and (optionally) timbre/advanced metrics.
 */
export async function analyzeSequenceExercise(rawSamples, sampleRate, targetNotes, options = {}) {
  const notes = (targetNotes || [])
    .filter(
      (note) =>
        note &&
        Number.isFinite(note.start) &&
        Number.isFinite(note.end) &&
        note.end > note.start &&
        Number.isFinite(note.midi)
    )
    .map((note, index) => ({
      ...note,
      index,
      midi: Math.round(note.midi),
      hz: note.hz || midiToHz(Math.round(note.midi)),
    }))
    .sort((a, b) => a.start - b.start);
  if (!notes.length) {
    throw new PracticeError("NO_TARGETS", "还没有可跟唱的音符，请先导入音符文件。");
  }

  progress(options.onProgress, "dsp", 0.08, "正在追踪这一遍的音高…");
  const { voiceSamples, voiceSr, env, pitch } = prepVoice(rawSamples, sampleRate, options);
  const activeMask = activeMaskForPitch(env, pitch);
  const pitched = [];
  for (let i = 0; i < pitch.nFrames; i++) {
    if (activeMask[i] && pitch.voiced[i]) pitched.push(i);
  }
  if (pitched.length < 3) {
    throw new PracticeError(
      "NO_VOICE",
      "没有检测到清晰稳定的音高。请用“啊——”或“嗯——”跟唱，并靠近麦克风一些。"
    );
  }

  const rawNotes = notes.map((note) => {
    const window = stableWindow(note);
    const allFrames = frameWindow(pitch, window.start, window.end);
    const frames = allFrames.filter((i) => activeMask[i] && pitch.voiced[i]);
    const rawCents = frames
      .map((i) => centsBetween(pitch.hz[i], note.hz))
      .filter((value) => Number.isFinite(value));
    return {
      ...note,
      window,
      totalFrames: allFrames.length,
      frames,
      rawCents,
      rawMedianCents: rawCents.length ? median(rawCents) : null,
    };
  });

  let octaveShift = 0;
  if (options.octaveEquivalent !== false) {
    const valid = rawNotes.filter((note) => note.frames.length >= 2 && Number.isFinite(note.rawMedianCents));
    const totalWeight = valid.reduce((sum, note) => sum + Math.max(0.1, note.end - note.start), 0);
    const supportFor = (shift) => valid.reduce((weight, note) => {
      if (Math.abs(note.rawMedianCents - shift * 1200) <= 320) {
        return weight + Math.max(0.1, note.end - note.start);
      }
      return weight;
    }, 0);
    let bestShift = 0;
    let bestWeight = supportFor(0);
    for (const shift of [-2, -1, 1, 2]) {
      const weight = supportFor(shift);
      // Only prefer a shifted reading when it has more support than the
      // unshifted reading; ties go to zero so a short exercise that spans an
      // octave is not misread as a transposition.
      if (weight > bestWeight + 1e-9) {
        bestWeight = weight;
        bestShift = shift;
      }
    }
    if (
      bestShift !== 0 &&
      totalWeight > 0 &&
      bestWeight / totalWeight >= 0.6
    ) {
      octaveShift = bestShift;
    }
  }

  const evaluated = rawNotes.map((note) => {
    const frames = note.frames;
    const totalFrames = note.totalFrames;
    const voicedFrames = frames.length;
    const centsSeries = frames
      .map((i) => centsBetween(pitch.hz[i], note.hz) - octaveShift * 1200)
      .filter((value) => Number.isFinite(value));
    const minVoiced = Math.max(2, Math.min(4, Math.ceil(totalFrames * 0.2)));
    const present = voicedFrames >= Math.max(1, minVoiced);
    const cents = centsSeries.length ? median(centsSeries) : null;
    const spread = centsSeries.length > 1 ? std(centsSeries, cents) : null;
    const coverage = totalFrames > 0 ? clamp(voicedFrames / totalFrames, 0, 1) : 0;
    const accuracy = Number.isFinite(cents) ? Math.exp(-0.5 * Math.pow(Math.abs(cents) / 50, 1.7)) : 0;
    const stability = Number.isFinite(spread) ? clamp(1 - Math.max(0, spread - 15) / 100, 0, 1) : 0;
    const inTune = centsSeries.length
      ? centsSeries.filter((value) => Math.abs(value) <= 50).length / centsSeries.length
      : 0;
    const score = present
      ? 100 * (0.65 * accuracy + 0.2 * stability + 0.15 * coverage)
      : 0;
    return {
      index: note.index,
      start: note.start,
      end: note.end,
      midi: note.midi,
      hz: note.hz,
      text: note.text || "",
      lineIndex: Number.isInteger(note.lineIndex) ? note.lineIndex : 0,
      lineText: note.lineText || "",
      middleCents: cents,
      middleHz: Number.isFinite(cents) ? note.hz * Math.pow(2, cents / 1200) : null,
      cents: cents === null ? null : Number(cents.toFixed(1)),
      rawCents: note.rawMedianCents === null ? null : Number(note.rawMedianCents.toFixed(1)),
      spreadCents: spread === null ? null : Number(spread.toFixed(1)),
      voicedFrames,
      totalFrames,
      coverage: Number(coverage.toFixed(3)),
      accuracy: Number(accuracy.toFixed(4)),
      stability: Number(stability.toFixed(4)),
      inTune: Number(inTune.toFixed(3)),
      score: Number(score.toFixed(1)),
      hit: present && Number.isFinite(cents) && Math.abs(cents) <= 50,
      accuracyText: noteAccuracyText(cents),
    };
  });

  const linesMap = new Map();
  for (const note of evaluated) {
    const key = note.lineIndex;
    if (!linesMap.has(key)) {
      linesMap.set(key, {
        index: key,
        text: note.lineText || note.text || "",
        notes: [],
        start: note.start,
        end: note.end,
      });
    }
    const line = linesMap.get(key);
    line.notes.push(note);
    line.start = Math.min(line.start, note.start);
    line.end = Math.max(line.end, note.end);
    if (!line.text && note.text) line.text = note.text;
  }
  const lines = [...linesMap.values()]
    .sort((a, b) => a.index - b.index)
    .map((line) => {
      const totalDuration = line.notes.reduce((sum, note) => sum + Math.max(0.1, note.end - note.start), 0);
      const weightedScore = line.notes.reduce(
        (sum, note) => sum + note.score * Math.max(0.1, note.end - note.start),
        0
      );
      const pitches = line.notes.filter((note) => Number.isFinite(note.cents));
      const spreads = line.notes.filter((note) => Number.isFinite(note.spreadCents));
      return {
        index: line.index,
        text: line.text || `第 ${line.index + 1} 句`,
        start: Number(line.start.toFixed(3)),
        end: Number(line.end.toFixed(3)),
        noteCount: line.notes.length,
        hitCount: line.notes.filter((note) => note.hit).length,
        score: Number((weightedScore / Math.max(0.1, totalDuration)).toFixed(1)),
        medianCents: pitches.length ? Number(median(pitches.map((note) => note.cents)).toFixed(1)) : null,
        medianSpreadCents: spreads.length
          ? Number(median(spreads.map((note) => note.spreadCents)).toFixed(1))
          : null,
      };
    });

  const totalDuration = evaluated.reduce((sum, note) => sum + Math.max(0.1, note.end - note.start), 0);
  const pitchScore =
    evaluated.reduce((sum, note) => sum + note.score * Math.max(0.1, note.end - note.start), 0) /
    Math.max(0.1, totalDuration);
  const accuracyScore =
    evaluated.reduce((sum, note) => sum + note.accuracy * Math.max(0.1, note.end - note.start), 0) /
    Math.max(0.1, totalDuration);
  const stabilityScore =
    evaluated.reduce((sum, note) => sum + note.stability * Math.max(0.1, note.end - note.start), 0) /
    Math.max(0.1, totalDuration);
  const totalFrames = evaluated.reduce((sum, note) => sum + note.totalFrames, 0);
  const totalVoiced = evaluated.reduce((sum, note) => sum + note.voicedFrames, 0);
  const centsList = evaluated.map((note) => note.cents).filter((value) => Number.isFinite(value));
  const spreadList = evaluated.map((note) => note.spreadCents).filter((value) => Number.isFinite(value));
  const hitCount = evaluated.filter((note) => note.hit).length;
  const overall = {
    pitchScore: Number(pitchScore.toFixed(1)),
    accuracyScore: Number(accuracyScore.toFixed(4)),
    stabilityScore: Number(stabilityScore.toFixed(4)),
    coverage: Number((totalFrames ? totalVoiced / totalFrames : 0).toFixed(3)),
    hitRate: Number((hitCount / Math.max(1, evaluated.length)).toFixed(3)),
    hitCount,
    noteCount: evaluated.length,
    lineCount: lines.length,
    meanAbsCents: centsList.length
      ? Number(median(centsList.map((value) => Math.abs(value))).toFixed(1))
      : null,
    medianCents: centsList.length ? Number(median(centsList).toFixed(1)) : null,
    medianSpreadCents: spreadList.length ? Number(median(spreadList).toFixed(1)) : null,
    octaveShift,
    hnrDb: pitched.length ? Number(median(pitched.map((i) => pitch.hnrDb[i])).toFixed(1)) : null,
  };

  // Chart: target bars plus the singer's pitch trace, normalized for an
  // overall octave transposition when octave equivalence is enabled.
  const chartX = [];
  const chartY = [];
  for (const note of rawNotes) {
    const allFrames = frameWindow(pitch, note.start, note.end);
    for (const i of allFrames) {
      if (!(activeMask[i] && pitch.voiced[i])) continue;
      chartX.push(pitch.times[i]);
      chartY.push(69 + 12 * Math.log2(pitch.hz[i] / 440) - octaveShift * 12);
    }
  }
  const { xs: chartXs, ys: chartYs } = downsampleSeries(chartX, chartY, 900);
  const chart = {
    kind: "roll",
    unit: "音高",
    notes: evaluated.map((note) => ({
      start: Number(note.start.toFixed(3)),
      end: Number(note.end.toFixed(3)),
      midi: note.midi,
      hit: note.hit,
    })),
    points: {
      x: chartXs.map((value) => Number(value.toFixed(3))),
      y: chartYs.map((value) => Number(value.toFixed(2))),
    },
    lines: lines.map((line) => ({ start: line.start, end: line.end, text: line.text })),
    octaveShift,
  };

  progress(options.onProgress, "dsp", 0.7, "正在核对每个音与每一句…");
  const scores = await analyzeAdvanced(voiceSamples, voiceSr, pitch, env);
  const voicedTimes = pitched.map((i) => pitch.times[i]);
  progress(options.onProgress, "dsp", 0.78, "正在准备音色分析片段…");
  const vibrato = await analyzeVibratoQuality(rawSamples, sampleRate, voicedTimes, options);

  return {
    kind: "sequence",
    durationSec: Number((rawSamples.length / sampleRate).toFixed(3)),
    activeDurationSec: Number(env.activeDuration.toFixed(3)),
    voiceFrames: pitched.length,
    notes: evaluated,
    lines,
    overall,
    chart,
    vibrato,
    advanced: scores,
  };
}

/**
 * Analyze a sustained target note and estimate vibrato rate/depth from the
 * central voiced portion. Also returns the usual intonation metrics.
 */
export async function analyzeVibratoNote(rawSamples, sampleRate, targetMidi, options = {}) {
  const midi = Math.round(Number(targetMidi));
  if (!Number.isFinite(midi)) throw new PracticeError("BAD_TARGET", "没有选择目标音。");
  const targetHz = midiToHz(midi);
  const targetName = midiToName(midi);
  progress(options.onProgress, "dsp", 0.06, "正在追踪长音的音高…");
  const { voiceSamples, voiceSr, env, pitch } = prepVoice(rawSamples, sampleRate, options);
  const activeMask = activeMaskForPitch(env, pitch);
  const start = options.start ?? 1.0;
  const end = options.end ?? 7.0;
  const frames = frameWindow(pitch, start, end).filter(
    (i) => activeMask[i] && pitch.voiced[i]
  );
  if (frames.length < 8) {
    throw new PracticeError(
      "NO_VOICE",
      "没有检测到足够长的稳定音高。请用“啊——”保持 5 秒以上再试。"
    );
  }
  const centsSeries = frames.map((i) => centsBetween(pitch.hz[i], targetHz));
  const medianCents = median(centsSeries);
  const spreadCents = std(centsSeries, medianCents);
  const targetFrames = frameWindow(pitch, start, end);
  const voicedRatio = frames.length / Math.max(1, targetFrames.length);
  const activeDurationSec = pitch.times[frames[frames.length - 1]] - pitch.times[frames[0]];
  const vibrato = analyzeVibratoContour(centsSeries, pitch.hopSec);
  progress(options.onProgress, "dsp", 0.68, "正在分析颤音的速率与幅度…");
  const xs = frames.map((i) => pitch.times[i]);
  const ys = centsSeries.map((value) => Number(value.toFixed(2)));
  const { xs: chartXs, ys: chartYs } = downsampleSeries(xs, ys, 700);
  const chart = {
    kind: "pitch",
    unit: "音分",
    x: chartXs.map((v) => Number(v.toFixed(3))),
    y: chartYs.map((v) => Number(v.toFixed(2))),
    band: 50,
    targetHz,
    targetName,
  };
  const advanced = await analyzeAdvanced(voiceSamples, voiceSr, pitch, env);
  const vibratoQuality = await analyzeVibratoQuality(
    rawSamples,
    sampleRate,
    frames.map((i) => pitch.times[i]),
    options
  );
  return {
    kind: "vibrato",
    targetMidi: midi,
    targetName,
    targetHz,
    medianCents: Number(medianCents.toFixed(1)),
    spreadCents: Number(spreadCents.toFixed(1)),
    voicedRatio: Number(clamp(voicedRatio, 0, 1).toFixed(3)),
    activeDurationSec: Number(activeDurationSec.toFixed(2)),
    vibrato,
    vibratoQuality,
    chart,
    advanced,
    hnrDb: Number(median(frames.map((i) => pitch.hnrDb[i])).toFixed(1)),
  };
}

/**
 * Estimate vibrato from a cents trace. Uses linear detrending, autocorrelation
 * for rate/regularity, and the robust 10–90% range for depth. This is a
 * teaching estimate, not a clinical voice-lab measurement.
 */
export function analyzeVibratoContour(centsSeries, hopSec = 0.01) {
  const values = centsSeries.filter((value) => Number.isFinite(value));
  if (values.length < 20) {
    return { detected: false, rateHz: null, depthCents: null, regularity: 0, cycles: 0 };
  }
  const n = values.length;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (let i = 0; i < n; i++) {
    sumX += i * hopSec;
    sumY += values[i];
    sumXY += i * hopSec * values[i];
    sumXX += (i * hopSec) * (i * hopSec);
  }
  const denom = n * sumXX - sumX * sumX;
  const slope = Math.abs(denom) > 1e-12 ? (n * sumXY - sumX * sumY) / denom : 0;
  const intercept = (sumY - slope * sumX) / n;
  const detrended = values.map((value, i) => value - (slope * i * hopSec + intercept));
  const sorted = [...detrended].sort((a, b) => a - b);
  const p10 = quantile(sorted, 0.1);
  const p90 = quantile(sorted, 0.9);
  const depthCents = (p90 - p10) / 2;
  const minLag = Math.max(1, Math.round(0.1 / hopSec)); // up to 10 Hz
  const maxLag = Math.min(Math.round(0.34 / hopSec), Math.floor(n / 2)); // down to ~2.9 Hz
  const correlations = new Float64Array(maxLag - minLag + 1);
  let maxLagAt = 0;
  let maxCorr = -1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let sumA = 0;
    let sumB = 0;
    let sumAB = 0;
    for (let i = 0; i + lag < n; i++) {
      const a = detrended[i];
      const b = detrended[i + lag];
      sumAB += a * b;
      sumA += a * a;
      sumB += b * b;
    }
    const corr = sumA > 0 && sumB > 0 ? sumAB / Math.sqrt(sumA * sumB) : 0;
    correlations[lag - minLag] = corr;
    if (corr > maxCorr) {
      maxCorr = corr;
      maxLagAt = lag;
    }
  }
  // Prefer the earliest strong local peak so a 5 Hz oscillation is not read
  // as 2.5 Hz at two periods. Fall back to the global peak when no local peak
  // reaches the threshold.
  let bestLag = maxLagAt;
  let bestCorr = maxCorr;
  for (let index = 1; index < correlations.length - 1; index++) {
    const corr = correlations[index];
    if (
      corr >= 0.25 &&
      corr >= maxCorr * 0.75 &&
      corr >= correlations[index - 1] &&
      corr >= correlations[index + 1]
    ) {
      bestLag = minLag + index;
      bestCorr = corr;
      break;
    }
  }
  const regularity = clamp(bestCorr, 0, 1);
  const rateHz = bestLag ? 1 / (bestLag * hopSec) : null;
  const detected = depthCents >= 6 && regularity >= 0.28 && rateHz >= 2.2 && rateHz <= 10;
  return {
    detected,
    rateHz: rateHz ? Number(rateHz.toFixed(2)) : null,
    depthCents: Number(depthCents.toFixed(1)),
    regularity: Number(regularity.toFixed(3)),
    cycles: Number((values.length * hopSec * (rateHz || 0)).toFixed(1)),
  };
}

/**
 * Estimate the range touched in a siren/glissando. Uses 5–95% quantiles of the
 * stable voiced frames so one octave glitch doesn't define the result.
 */
export async function analyzeRangeExercise(rawSamples, sampleRate, options = {}) {
  progress(options.onProgress, "dsp", 0.08, "正在追踪滑梯上的音高…");
  const { voiceSamples, voiceSr, env, pitch } = prepVoice(rawSamples, sampleRate, options);
  const activeMask = activeMaskForPitch(env, pitch);
  const frames = [];
  for (let i = 0; i < pitch.nFrames; i++) {
    if (activeMask[i] && pitch.voiced[i]) frames.push(i);
  }
  if (frames.length < 10) {
    throw new PracticeError(
      "NO_VOICE",
      "没有检测到足够的音高。请用“呜——”从低到高连续滑动再试。"
    );
  }
  const midis = frames
    .map((i) => 69 + 12 * Math.log2(pitch.hz[i] / 440))
    .sort((a, b) => a - b);
  const lowMidi = quantile(midis, 0.05);
  const highMidi = quantile(midis, 0.95);
  const lowHz = midiToHz(lowMidi);
  const highHz = midiToHz(highMidi);
  const chartX = frames.map((i) => pitch.times[i]);
  const chartY = frames.map((i) => 69 + 12 * Math.log2(pitch.hz[i] / 440));
  const { xs: chartXs, ys: chartYs } = downsampleSeries(chartX, chartY, 700);
  progress(options.onProgress, "dsp", 0.72, "正在整理音域结果…");
  return {
    kind: "range",
    lowMidi: Number(lowMidi.toFixed(2)),
    highMidi: Number(highMidi.toFixed(2)),
    lowHz: Number(lowHz.toFixed(2)),
    highHz: Number(highHz.toFixed(2)),
    lowName: midiToName(lowMidi),
    highName: midiToName(highMidi),
    rangeSemitones: Number((highMidi - lowMidi).toFixed(1)),
    rangeOctaves: Number(((highMidi - lowMidi) / 12).toFixed(2)),
    activeDurationSec: Number(env.activeDuration.toFixed(2)),
    voicedFrames: frames.length,
    chart: {
      kind: "roll",
      unit: "音高",
      notes: [],
      points: {
        x: chartXs.map((v) => Number(v.toFixed(3))),
        y: chartYs.map((v) => Number(v.toFixed(2))),
      },
    },
    advanced: await analyzeAdvanced(voiceSamples, voiceSr, pitch, env),
  };
}
