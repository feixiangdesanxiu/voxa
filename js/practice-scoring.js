/**
 * Coaching layer for Practice Lab and Song Practice.
 *
 * The four core drills have their own scoring in scoring.js. This module
 * reuses the same result shape and coaching vocabulary so the report view can
 * present sequence-based practice with minimal extra UI.
 */

import { clamp, sigmoid } from "./dsp.js";
import { PRACTICE_TASKS } from "./practice.js";
import {
  buildResult,
  chooseIssues,
  makeIssue,
  ENGINE_VERSION,
} from "./scoring.js";

function pct(value, digits = 0) {
  return `${(clamp(value) * 100).toFixed(digits)}%`;
}

function signed(value, digits = 0) {
  return `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(digits)}`;
}

function clipText(text, max = 34) {
  const value = String(text || "").replace(/\s+/g, " ").trim();
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1)}…`;
}

function weightedPitchBias(notes) {
  let totalWeight = 0;
  let total = 0;
  for (const note of notes || []) {
    if (!Number.isFinite(note.cents)) continue;
    const weight = Math.max(0.1, note.end - note.start);
    total += note.cents * weight;
    totalWeight += weight;
  }
  return totalWeight ? total / totalWeight : null;
}

function worstLine(lines) {
  if (!Array.isArray(lines) || !lines.length) return null;
  return lines
    .filter((line) => line.noteCount > 0)
    .sort((a, b) => a.score - b.score)[0] || null;
}

function voiceQualityCore(v, raw) {
  if (!v) return null;
  const hnr = Number.isFinite(raw.overall.hnrDb) ? clamp((raw.overall.hnrDb - 2) / 22, 0, 1) : 0.5;
  return clamp(
    0.3 * (1 - v.breathiness) +
      0.22 * (1 - v.strain) +
      0.18 * v.power +
      0.15 * v.brightness +
      0.15 * hnr
  );
}

function sequenceIssues(raw, task) {
  const overall = raw.overall;
  const notes = raw.notes || [];
  const actualBias = weightedPitchBias(notes);
  const hitRisk = sigmoid((0.82 - overall.hitRate) / 0.11);
  const biasRisk = actualBias === null ? 0 : sigmoid((Math.abs(actualBias) - 28) / 13);
  const spreadRisk =
    overall.medianSpreadCents === null
      ? 0
      : sigmoid((overall.medianSpreadCents - 48) / 16);
  const completeRisk = sigmoid((0.62 - overall.coverage) / 0.13);
  const earMode = task.id === "lab-ear";
  const arpeggio = task.id === "lab-arpeggio";
  const missingTitle = earMode
    ? "模唱的旋律有几个音没接上"
    : arpeggio
      ? "跳进的高音没有稳稳落住"
      : "旋律里有几个音没接上";
  const missingDrill = earMode
    ? "先不唱，把旋律在心里唱一遍；再把 4 个音拆成“前两个 / 后两个”，每段连续唱准 3 次，最后连起来。"
    : "先跟着“试听旋律”把目标音听清，再用慢速把这一串音唱成短促的单音；每个音唱稳后再接下一个，不要急着跑完。";
  const flatRisk = actualBias !== null && actualBias < 0 ? biasRisk : 0;
  const sharpRisk = actualBias !== null && actualBias > 0 ? biasRisk : 0;
  const flatTitle = flatRisk ? "整串音偏低" : "整体略偏低";
  const sharpTitle = sharpRisk ? "整串音偏高" : "整体略偏高";
  const direction = actualBias === null ? 0 : actualBias;
  const candidates = [
    makeIssue(
      earMode ? "missed" : "missed-notes",
      missingTitle,
      hitRisk,
      `本段命中 ${overall.hitCount}/${overall.noteCount} 个音，完整度 ${pct(overall.coverage)}。没有唱到或偏离超过 50 音分的音，会直接拉低整段。`,
      missingDrill
    ),
    makeIssue(
      "flat",
      flatTitle,
      flatRisk,
      `整段加权音高偏差约 ${signed(direction, 0)} 音分。可能没有听清参考音，或者起音前声音就往下塌了。`,
      "先用“ng”哼出第一个目标音，确认耳朵记住高度，再张口唱；把每个音想在“稍微高一点点”的位置，但不要往上挤。"
    ),
    makeIssue(
      "sharp",
      sharpTitle,
      sharpRisk,
      `整段加权音高偏差约 ${signed(direction, 0)} 音分。可能是音量偏大，或者高音时喉咙参与了太多“往上顶”的力气。`,
      "把音量降到一半，先叹一口气松开喉咙，再用同样的旋律轻声唱一遍；高音不要用力去够，保持下巴和舌根放松。"
    ),
    makeIssue(
      "unstable",
      "音高落点不够干净",
      spreadRisk,
      `每个音内部的音高起伏中位数约 ${overall.medianSpreadCents === null ? "—" : overall.medianSpreadCents.toFixed(0)} 音分。音高在目标附近来回晃，会让旋律听起来不踏实。`,
      "把每个音缩短到 0.4 秒，只追求一个清楚的落点；固定后，再把音长加回来。每次只盯一个音，不要同时求速度和音量。"
    ),
    makeIssue(
      "incomplete",
      "有些音没有唱满",
      completeRisk,
      `目标区间的发声覆盖约 ${pct(overall.coverage)}。有些音刚碰到就滑走了，或者气息没有接上。`,
      "把音与音之间留出一点缝：吸一口气—想好下一个音—再出声。先不要连成一条滑梯，逐个音唱清楚。"
    ),
  ];
  return { candidates, actualBias };
}

/**
 * Score a scale/arpeggio/ear sing-back session.
 * @param {object} raw result from analyzeSequenceExercise
 * @param {"lab-scale"|"lab-arpeggio"|"lab-ear"} taskId
 */
export function scoreLabSequence(raw, taskId) {
  const task = PRACTICE_TASKS[taskId] || PRACTICE_TASKS["lab-scale"];
  const overall = raw.overall;
  const { candidates } = sequenceIssues(raw, task);
  const strengths = [];
  if (overall.hitRate >= 0.9) strengths.push("大部分音都接上了");
  if (overall.meanAbsCents !== null && overall.meanAbsCents <= 25) strengths.push("旋律的音准很稳");
  if (overall.medianSpreadCents !== null && overall.medianSpreadCents <= 25) strengths.push("每个音的落点干净");
  if (overall.coverage >= 0.9) strengths.push("整串旋律唱得完整");
  const result = buildResult({
    task,
    score: overall.pitchScore,
    subscores: [
      { label: "音准", value: overall.accuracyScore },
      { label: "命中", value: overall.hitRate },
      { label: "稳定", value: overall.stabilityScore },
      { label: "完整", value: overall.coverage },
    ],
    metrics: [
      {
        label: "命中音符",
        value: `${overall.hitCount}/${overall.noteCount}`,
        unit: "个",
        hint: "唱到且落在 ±50 音分内",
      },
      {
        label: "平均偏差",
        value: overall.meanAbsCents === null ? "—" : overall.meanAbsCents.toFixed(0),
        unit: "音分",
        hint: "每个音的中位偏差绝对值",
      },
      {
        label: "音高起伏",
        value: overall.medianSpreadCents === null ? "—" : overall.medianSpreadCents.toFixed(0),
        unit: "音分",
        hint: "每个音内部的波动中位数",
      },
      {
        label: "旋律完整度",
        value: Math.round(overall.coverage * 100),
        unit: "%",
        hint: "目标音符区间内检测到稳定音高的比例",
      },
    ],
    candidates,
    strengths,
    features: {
      hitRate: overall.hitRate,
      accuracy: overall.accuracyScore,
      stability: overall.stabilityScore,
      coverage: overall.coverage,
      octaveShift: overall.octaveShift,
    },
    raw,
    issueOptions: { threshold: 0.5, maxIssues: 2, conflictPairs: [["flat", "sharp"]] },
    summaryFallback: "旋律的音准和落点都在线。下一遍可以稍微提速，但不要牺牲每个音的落点。",
  });
  result.taskId = taskId;
  result.kind = "sequence";
  result.lines = raw.lines || [];
  result.notes = raw.notes || [];
  result.advanced = raw.advanced || null;
  result.octaveShift = overall.octaveShift || 0;
  result.summaryDetail =
    overall.octaveShift !== 0
      ? `检测到整体${overall.octaveShift > 0 ? "偏高" : "偏低"} ${Math.abs(overall.octaveShift)} 个八度，已按八度等价换算。`
      : "";
  return result;
}

/**
 * Score a sustained-note vibrato exercise.
 */
export function scoreLabVibrato(raw) {
  const task = PRACTICE_TASKS["lab-vibrato"];
  const absCents = Math.abs(raw.medianCents);
  const accuracy = Math.exp(-0.5 * Math.pow(absCents / 50, 1.5));
  const stability = clamp(1 - (raw.spreadCents - 14) / 90, 0, 1);
  const voiced = clamp(raw.voicedRatio, 0, 1);
  const duration = clamp(raw.activeDurationSec / 6, 0, 1);
  const score = 100 * (0.56 * accuracy + 0.22 * stability + 0.12 * voiced + 0.1 * duration);
  const octaveRisk = sigmoid((absCents - 1050) / 70);
  const directionRisk = (1 - octaveRisk) * sigmoid((absCents - 22) / 16);
  const flatRisk = raw.medianCents < 0 ? directionRisk : 0;
  const sharpRisk = raw.medianCents > 0 ? directionRisk : 0;
  const vibrato = raw.vibrato || { detected: false };
  const vibratoRisk = vibrato.detected
    ? sigmoid((vibrato.depthCents - 90) / 30) * 0.85 +
      sigmoid((3.2 - vibrato.rateHz) / 0.6) * 0.4
    : 0;
  const candidates = [
    makeIssue(
      "flat",
      "长音偏低",
      flatRisk,
      `中位音高比目标 ${raw.targetName} 低 ${absCents.toFixed(0)} 音分。可能是起音没有听准，或尾音掉了下去。`,
      "先用“ng”哼出目标音，再张嘴成“啊——”；想象音高落在眉毛上方的一个点上，不要向下压。"
    ),
    makeIssue(
      "sharp",
      "长音偏高",
      sharpRisk,
      `中位音高比目标 ${raw.targetName} 高 ${absCents.toFixed(0)} 音分。可能用力过多，或起音冲得太高。`,
      "先叹气放松，再用比刚才小一半的音量唱；保持气息连续，不要把声音往上顶。"
    ),
    makeIssue(
      "octave",
      "唱到了另一个八度",
      octaveRisk,
      `检测到的中位音高与目标 ${raw.targetName} 相差约 ${absCents.toFixed(0)} 音分。当前目标音可能暂时不适合你的音域。`,
      "换一个更舒服的目标音；或先用“嗯”哼到目标音，再张嘴。不要为了追高而硬换八度。"
    ),
    makeIssue(
      "unstable",
      "长音站不稳",
      sigmoid((raw.spreadCents - 55) / 16),
      `中央段音高起伏约 ${raw.spreadCents.toFixed(0)} 音分，发声占比 ${pct(raw.voicedRatio)}。尾音或气息可能没有保持住。`,
      "先练 4 秒短音：吸气—起音—保持；尾音继续送气，不要突然收回。稳定后再加长。"
    ),
    makeIssue(
      "vibrato",
      vibrato.detected ? "颤音幅度或节奏偏大" : "还没有出现明显颤音",
      vibratoRisk,
      vibrato.detected
        ? `检测到约 ${vibrato.rateHz.toFixed(1)} Hz 的周期波动，幅度约 ±${vibrato.depthCents.toFixed(0)} 音分，规律性 ${(vibrato.regularity * 100).toFixed(0)}%。`
        : "长音保持得比较直，没有检测到稳定的周期波动。直音本身是好练习；等长音更稳后再尝试小幅颤音。",
      vibrato.detected
        ? "先不要追求更大幅度的抖动。把音量减轻、喉咙放松，让波动变小、变均匀；可以先哼“ng”保持 2 秒再张嘴。"
        : "先继续练直音：目标是音高像一条线。等长音能稳定 6 秒，再尝试在中间两秒加入很小、很放松的波动。"
    ),
  ];
  const strengths = [];
  if (absCents <= 20) strengths.push("长音音高对准了");
  if (raw.spreadCents <= 25) strengths.push("长音站得很稳");
  if (vibrato.detected && vibrato.depthCents >= 10 && vibrato.depthCents <= 80 && vibrato.regularity >= 0.45) {
    strengths.push("颤音幅度与节奏比较均匀");
  }
  if (raw.voicedRatio >= 0.85) strengths.push("声音连成了一条线");
  if (raw.activeDurationSec >= 5.6) strengths.push("6 秒长音保持完整");
  const vibratoSummary = vibrato.detected
    ? `颤音约 ${vibrato.rateHz.toFixed(1)} Hz，幅度约 ±${vibrato.depthCents.toFixed(0)} 音分；`
    : "还没有形成明显周期颤音；";
  const result = buildResult({
    task,
    score,
    subscores: [
      { label: "音准", value: accuracy },
      { label: "稳定", value: stability },
      { label: "持续", value: 0.6 * voiced + 0.4 * duration },
    ],
    metrics: [
      { label: "音准偏差", value: signed(raw.medianCents, 0), unit: "音分", hint: `目标音 ${raw.targetName}` },
      { label: "音高起伏", value: raw.spreadCents.toFixed(0), unit: "音分", hint: "越小越稳" },
      {
        label: "颤音速率",
        value: vibrato.detected ? vibrato.rateHz.toFixed(1) : "—",
        unit: "Hz",
        hint: vibrato.detected ? "周期波动的频率" : "还没有稳定周期",
      },
      {
        label: "颤音幅度",
        value: vibrato.detected ? `±${vibrato.depthCents.toFixed(0)}` : "—",
        unit: "音分",
        hint: vibrato.detected ? "波峰到波谷的一半" : "先唱稳直音",
      },
    ],
    candidates,
    strengths,
    features: {
      accuracy,
      stability,
      voiced,
      duration,
      medianCents: raw.medianCents,
      spreadCents: raw.spreadCents,
      vibrato,
    },
    raw,
    issueOptions: { threshold: 0.5, maxIssues: 2, conflictPairs: [["flat", "sharp"]] },
    summaryFallback: `${vibratoSummary}长音本身已经比较稳定，先保持这个轻松的状态。`,
  });
  result.taskId = "lab-vibrato";
  result.kind = "vibrato";
  result.vibrato = raw.vibratoQuality || null;
  result.advanced = raw.advanced || null;
  result.vibratoSummary = vibrato;
  result.vibratoQuality = raw.vibratoQuality || null;
  return result;
}

function songVoiceCandidate(raw) {
  const v = raw.vibrato && raw.vibrato.used ? raw.vibrato.quality : null;
  const overall = raw.overall;
  const hnr = Number.isFinite(overall.hnrDb) ? overall.hnrDb : null;
  const candidates = [];
  if (v) {
    const breathiness = v.breathiness;
    const strain = v.strain;
    const power = v.power;
    const brightness = v.brightness;
    candidates.push(
      makeIssue(
        "breathy",
        "气息声偏多，闭合可能偏松",
        sigmoid((breathiness - 0.62) / 0.055),
        `Vibrato 气息感指数 ${Math.round(breathiness * 100)}${hnr !== null ? `，整段 HNR 约 ${hnr.toFixed(1)} dB` : ""}。整段声音可能带了一些漏气感。`,
        "先用 3 秒“ng”哼鸣找到集中点，再张嘴唱同一句；保持正常音量，把气送出去，而不是让声带漏气。"
      ),
      makeIssue(
        "weak",
        "支撑力偏弱，声音容易虚",
        sigmoid((0.5 - power) / 0.06),
        `Vibrato 支撑力指数 ${Math.round(power * 100)}。整段可能靠喉咙或音量变化在撑，而不是稳定的气息支撑。`,
        "先做 2 组 6 秒“嘶”音找到均匀送气，再用“三米外叫人”的音量唱副歌一句；喉咙保持放松，力量放在肋骨两侧。"
      ),
      makeIssue(
        "strained",
        "整段用声偏紧",
        sigmoid((strain - 0.72) / 0.05),
        `Vibrato 紧张度指数 ${Math.round(strain * 100)}，偏高。可能是音量或高音区让喉咙参与了太多。`,
        "把音量降到 60%，先叹一口气让下巴和舌根松开，再唱同一句；高音不要往上够，保持喉咙松开。"
      ),
      makeIssue(
        "dark",
        "音色偏暗，共鸣位置可能偏后",
        sigmoid((0.48 - brightness) / 0.05),
        `Vibrato 明亮度指数 ${Math.round(brightness * 100)}。声音可能被压在喉咙里，或者元音没有充分打开。`,
        "抬笑肌、露出上牙，用“ni—na—”找前部明亮的位置，再唱回同一句；不要为了变亮而用力挤喉咙。"
      )
    );
  } else if (hnr !== null) {
    candidates.push(
      makeIssue(
        "breathy",
        "声音集中度偏低",
        sigmoid((8 - hnr) / 3),
        `整段 HNR 估算约 ${hnr.toFixed(1)} dB。由于没有运行 Vibrato 音色模型，只能从周期性指标做粗略判断。`,
        "先做 3 秒“ng”哼鸣找到集中点，再唱回同一句；保持音量轻一点，让气息稳定送出去。"
      )
    );
  }
  return candidates;
}

/**
 * Score a song take. Pitch/line accuracy is the primary score; timbre and
 * breath/closure observations are layered in as additional diagnosis.
 */
export function scoreSong(raw, songMeta = {}) {
  const task = PRACTICE_TASKS.song;
  const overall = raw.overall;
  const notes = raw.notes || [];
  const actualBias = weightedPitchBias(notes);
  const biasRisk = actualBias === null ? 0 : sigmoid((Math.abs(actualBias) - 28) / 13);
  const spreadRisk =
    overall.medianSpreadCents === null
      ? 0
      : sigmoid((overall.medianSpreadCents - 48) / 16);
  const worst = worstLine(raw.lines);
  const missedRisk = sigmoid((0.82 - overall.hitRate) / 0.11);
  const voiceCore = raw.vibrato && raw.vibrato.used ? voiceQualityCore(raw.vibrato.quality, raw) : null;
  const flatRisk = actualBias !== null && actualBias < 0 ? biasRisk : 0;
  const sharpRisk = actualBias !== null && actualBias > 0 ? biasRisk : 0;
  const pitchCandidates = [
    makeIssue(
      "missed",
      "有些乐句的音没接住",
      missedRisk,
      `本次命中 ${overall.hitCount}/${overall.noteCount} 个音${worst ? `，最不稳的是「${clipText(worst.text)}」（${worst.hitCount}/${worst.noteCount} 个音命中）` : ""}。`,
      "先把最不稳的那一句单独截出来练：慢速跟唱 3 遍，每个音唱到落点再换下一个；然后再把前后两句连起来。"
    ),
    makeIssue(
      "flat",
      "整段音高偏低",
      flatRisk,
      `整段加权音高偏差约 ${signed(actualBias, 0)} 音分。可能是起音偏低，或每一句的尾音在往下掉。`,
      "先挑一句最明显的，用“ng”哼出每个音的落点；开口唱时想象声音从上方轻轻落到目标音，尾音继续送气。"
    ),
    makeIssue(
      "sharp",
      "整段音高偏高",
      sharpRisk,
      `整段加权音高偏差约 ${signed(actualBias, 0)} 音分。可能是音量偏大、咬字太用力，或者高音时喉咙参与了太多。`,
      "把音量降到 60%，先叹一口气松开喉咙，再唱同一句；高音不要往上够，让气息把声音送出去。"
    ),
    makeIssue(
      "unstable",
      "音高落点不够干净",
      spreadRisk,
      `每个音内部的音高起伏中位数约 ${overall.medianSpreadCents === null ? "—" : overall.medianSpreadCents.toFixed(0)} 音分。长音、句尾和颤音可能会有些晃。`,
      "选一句，把每个音的结尾收干净：保持音高不动，用气息收尾。先不用管音色，只看落点有没有站住。"
    ),
    makeIssue(
      "incomplete",
      "有些音或句尾唱得不完整",
      sigmoid((0.6 - overall.coverage) / 0.12),
      `目标音符范围内的发声覆盖约 ${pct(overall.coverage)}。换气或拖拍可能会让某些音没有唱满。`,
      "先只练换气位置：在每句最后一个音的长音里预留一点气；下一句开始前快速吸气，不要等到完全没气。"
    ),
  ];
  const voiceCandidates = songVoiceCandidate(raw);
  const candidates = [...pitchCandidates, ...voiceCandidates];
  const strengths = [];
  if (overall.hitRate >= 0.85) strengths.push("大部分音的落点都接住了");
  if (overall.meanAbsCents !== null && overall.meanAbsCents <= 25) strengths.push("整段音准很稳");
  if (overall.medianSpreadCents !== null && overall.medianSpreadCents <= 25) strengths.push("每个音的落点干净");
  if (voiceCore !== null && voiceCore >= 0.68) strengths.push("声音状态比较集中、松弛");
  if (overall.hnrDb !== null && overall.hnrDb >= 12) strengths.push("整段声音有不错的集中度");
  const score = overall.pitchScore;
  const subscores = [
    { label: "音准", value: overall.accuracyScore },
    { label: "命中", value: overall.hitRate },
    { label: "稳定", value: overall.stabilityScore },
  ];
  if (voiceCore !== null) subscores.push({ label: "声线", value: voiceCore });
  const result = buildResult({
    task,
    score,
    subscores,
    metrics: [
      {
        label: "命中音符",
        value: `${overall.hitCount}/${overall.noteCount}`,
        unit: "个",
        hint: "唱到且落在 ±50 音分内",
      },
      {
        label: "平均偏差",
        value: overall.meanAbsCents === null ? "—" : overall.meanAbsCents.toFixed(0),
        unit: "音分",
        hint: "每个音的中位偏差绝对值",
      },
      {
        label: "音高起伏",
        value: overall.medianSpreadCents === null ? "—" : overall.medianSpreadCents.toFixed(0),
        unit: "音分",
        hint: "每个音内部的波动中位数",
      },
      {
        label: "整段 HNR",
        value: overall.hnrDb === null ? "—" : overall.hnrDb.toFixed(1),
        unit: "dB",
        hint: "周期性 / 噪声比估算；也受麦克风与伴奏串音影响",
      },
    ],
    candidates,
    strengths,
    issueOptions: {
      threshold: 0.5,
      maxIssues: 3,
      conflictPairs: [["flat", "sharp"]],
    },
    features: {
      hitRate: overall.hitRate,
      accuracy: overall.accuracyScore,
      stability: overall.stabilityScore,
      coverage: overall.coverage,
      voiceCore,
      actualBias,
      octaveShift: overall.octaveShift,
    },
    raw,
    summaryFallback: "整段跟唱的音准和完成度都不错。下一遍把最不稳的一句单独练，再连回整段。",
  });
  result.taskId = "song";
  result.kind = "song";
  result.lines = raw.lines || [];
  result.notes = notes;
  result.advanced = raw.advanced || null;
  result.songMeta = songMeta;
  result.octaveShift = overall.octaveShift || 0;
  const summaryParts = [];
  if (overall.octaveShift !== 0) {
    summaryParts.push(
      `检测到整体${overall.octaveShift > 0 ? "偏高" : "偏低"} ${Math.abs(overall.octaveShift)} 个八度，已按八度等价换算。`
    );
  }
  summaryParts.push("跟唱得分主要来自音高与逐句完成度；音色和声线状态单独观察。");
  result.summaryDetail = summaryParts.join(" ");
  return result;
}

export { ENGINE_VERSION };
