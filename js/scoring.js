/**
 * Explainable scoring & coaching layer.
 *
 * Vibrato v2.2 contributes normalized timbre indices (brightness, breathiness,
 * strain, power). Task-specific scores combine those with direct acoustic
 * measurements: sustained duration, envelope evenness, YIN pitch error, HNR
 * proxy, onset speed and syllable spacing.
 *
 * All scores are teaching feedback, not a clinical or audition verdict.
 */

import { getTask, scoreBand, GRADE_COLORS } from "./exercises.js";
import { clamp, sigmoid } from "./dsp.js";

const ENGINE_VERSION = "VoxCoach 1.1 / Vibrato v2.2 quality head + VOXA DSP";

function pct(value, digits = 0) {
  return `${(clamp(value) * 100).toFixed(digits)}%`;
}

function signed(value, digits = 0) {
  return `${value >= 0 ? "+" : ""}${value.toFixed(digits)}`;
}

function severityFor(risk) {
  if (risk >= 0.72) return { label: "明显", tone: "high" };
  if (risk >= 0.5) return { label: "需留意", tone: "mid" };
  return { label: "轻微", tone: "low" };
}

function makeIssue(id, title, risk, evidence, drill) {
  return {
    id,
    title,
    risk: clamp(risk),
    severity: severityFor(risk),
    evidence,
    drill,
  };
}

function chooseIssues(candidates, options = {}) {
  const { threshold = 0.5, maxIssues = 2, conflictPairs = [] } = options;
  const sorted = candidates
    .filter((issue) => issue.risk > 0)
    .sort((a, b) => b.risk - a.risk);
  let selected = sorted.filter((issue) => issue.risk >= threshold).slice(0, maxIssues);
  for (const [a, b] of conflictPairs) {
    const indexA = selected.findIndex((issue) => issue.id === a);
    const indexB = selected.findIndex((issue) => issue.id === b);
    if (indexA >= 0 && indexB >= 0) {
      const drop = selected[indexA].risk >= selected[indexB].risk ? indexB : indexA;
      selected.splice(drop, 1);
    }
  }
  if (!selected.length) {
    const top = sorted[0];
    if (top && top.risk >= 0.35) selected = [top];
  }
  return selected;
}

function buildResult({ task, score, subscores, metrics, candidates, strengths, features, raw, issueOptions, summaryFallback }) {
  const safeScore = Math.round(clamp(score, 0, 100));
  const band = scoreBand(safeScore);
  const issues = chooseIssues(candidates, issueOptions);
  const primary = issues[0] || null;
  const topStrength = strengths[0] || "完成了一轮完整的录音";
  const summary = primary
    ? `${topStrength}；这一轮先抓住「${primary.title}」这一个重点。`
    : `${topStrength}；${summaryFallback || band.message}`;
  const plan = [
    {
      title: primary ? "只改一件事" : "保持当前动作",
      detail: primary
        ? `这一轮只盯「${primary.title}」。先做 2 次 10 秒的短练习，再完整做 1 遍。`
        : task.cue,
    },
    {
      title: "再练一遍",
      detail: task.nextStep,
    },
    {
      title: "本轮验收",
      detail: primary
        ? `连续练 3 遍，只看“${primary.title}”有没有减轻；一次只改一个动作，不要同时追求音量和音准。`
        : "连续练 3 遍，取最稳定的一遍；觉得轻松后，再进入下一步。",
    },
  ];

  return {
    taskId: task.id,
    engine: ENGINE_VERSION,
    score: safeScore,
    grade: {
      label: band.label,
      tone: band.tone,
      color: GRADE_COLORS[band.tone],
      message: band.message,
    },
    summary,
    strengths: strengths.slice(0, 3),
    focus: primary ? primary.title : "保持当前状态",
    subscores: subscores.map((s) => ({
      label: s.label,
      value: clamp(s.value),
      display: Math.round(clamp(s.value) * 100),
    })),
    metrics,
    issues,
    primaryIssue: primary,
    plan,
    features,
    raw,
    chart: raw.chart,
    vibrato: raw.vibrato || null,
    advanced: raw.advanced || null,
    vibratoNote: task.vibratoNote,
    disclaimer:
      "以上是流行声乐练习的教学反馈，不是医学诊断或专业嗓音评估。若出现持续沙哑、疼痛或明显不适，请停止训练并咨询专业人士。",
  };
}

function scoreBreath(task, raw) {
  const target = task.targetSeconds;
  const durationRatio = raw.activeDurationSec / target;
  const durationNorm = clamp(durationRatio, 0, 1);
  const evenness = clamp(1 - (raw.evennessDb - 1) / 7, 0, 1);
  const support = clamp(1 - Math.max(0, raw.supportDb) / 15, 0, 1);
  const continuity = clamp(raw.continuity, 0, 1);
  const score = 100 * (0.36 * durationNorm + 0.31 * evenness + 0.25 * support + 0.08 * continuity);
  const duration = raw.activeDurationSec;
  const candidates = [
    makeIssue(
      "short",
      "送气时长偏短",
      sigmoid((0.8 - durationRatio) / 0.075),
      `持续了 ${duration.toFixed(1)} 秒，目标是 ${target} 秒。不是“气不够”，更常见的是起音时送气太快。`,
      "把“嘶”分成两段各 6 秒，中间自然吸一口气；两段都能送匀后，再合并成一口气的 12 秒。"
    ),
    makeIssue(
      "unsteady",
      "气流忽强忽弱",
      sigmoid((0.56 - evenness) / 0.085),
      `稳定段的音量起伏约 ${raw.evennessDb.toFixed(1)} dB。理想的长“嘶”更像一条直线，而不是波浪线。`,
      "双手放在肋骨两侧，发“嘶”时保持肋骨一直张开；把音量减轻一半、速度保持不变，练 6 秒 × 3 组。"
    ),
    makeIssue(
      "collapse",
      "后半段支撑松了",
      sigmoid((0.6 - support) / 0.085),
      `后段比前段轻了约 ${Math.max(0, raw.supportDb).toFixed(1)} dB。常见原因是肩膀塌下来，或者提前把气“倒完”。`,
      "只练 8 秒：前 4 秒找感觉，后 4 秒继续主动向外送气；最后两拍才是重点，不要等气用完才收。"
    ),
    makeIssue(
      "weak",
      "送气力度偏弱",
      sigmoid((-44 - raw.meanLevelDb) / 4),
      `平均输入电平约 ${raw.meanLevelDb.toFixed(0)} dBFS，听感可能偏虚。也可能是麦克风增益偏低，请先确认麦克风离嘴约一拳。`,
      "先确认麦克风位置，再自然叹一口气；用平时说话的音量发“嘶”，不要刻意压低声音。"
    ),
  ];
  const strengths = [];
  if (durationRatio >= 0.98) strengths.push("12 秒完整送完");
  if (raw.evennessDb <= 2.2) strengths.push("气流几乎没有明显起伏");
  if (raw.supportDb <= 2 && raw.supportDb > -20) strengths.push("后半段支撑保持住了");
  if (continuity >= 0.96) strengths.push("整条气流很连贯");
  if (!strengths.length && durationRatio >= 0.7) strengths.push("一口气撑过了大半个目标");
  if (!strengths.length && continuity >= 0.85) strengths.push("气流没有中断");
  return buildResult({
    task,
    score,
    subscores: [
      { label: "时长", value: durationNorm },
      { label: "稳定", value: evenness },
      { label: "支撑", value: support },
    ],
    metrics: [
      { label: "持续时长", value: duration.toFixed(1), unit: "秒", hint: `目标 ${target} 秒` },
      { label: "气流起伏", value: raw.evennessDb.toFixed(1), unit: "dB", hint: "越小越稳定" },
      { label: "后段衰减", value: Math.max(0, raw.supportDb).toFixed(1), unit: "dB", hint: "前段比后段高出的音量" },
      { label: "平均电平", value: raw.meanLevelDb.toFixed(0), unit: "dBFS", hint: "正常说话约为 −30 至 −20" },
    ],
    candidates,
    strengths,
    features: {
      durationRatio,
      durationNorm,
      evenness,
      support,
      continuity,
    },
    raw,
    summaryFallback: "这口气的时长、稳定和支撑都在线，保持住。",
  });
}

function scoreResonance(task, raw) {
  const v = raw.vibrato && raw.vibrato.used ? raw.vibrato.quality : null;
  const syllableNorm = clamp(raw.syllableCount / raw.targetSyllables, 0, 1);
  const onsetNorm = clamp(1 - (raw.onsetMs - 25) / 155, 0, 1);
  const brightnessDsp = clamp((raw.centroidHz - 550) / 1750, 0, 1);
  const ringNorm = clamp(raw.ringRatio / 0.22, 0, 1);
  const bodyNorm = clamp(raw.bodyRatio / 0.55, 0, 1);
  const hnrNorm = clamp((raw.hnrDb - 2) / 22, 0, 1);
  const voiced = clamp(raw.voicedRatio, 0, 1);
  const diction = 0.56 * onsetNorm + 0.44 * syllableNorm;
  const resonance = v
    ? 0.4 * v.brightness + 0.3 * brightnessDsp + 0.15 * ringNorm + 0.15 * (1 - v.breathiness)
    : 0.55 * brightnessDsp + 0.3 * ringNorm + 0.15 * hnrNorm;
  const fullness = 0.58 * voiced + 0.42 * hnrNorm;
  const tensionPenalty = v ? 6 * clamp((v.strain - 0.65) / 0.25, 0, 1) : 0;
  const score = 100 * (0.35 * diction + 0.35 * resonance + 0.3 * fullness) - tensionPenalty;
  const brightnessValue = v ? v.brightness : brightnessDsp;
  const brightnessText = v
    ? `Vibrato 明亮度指数 ${Math.round(v.brightness * 100)}、`
    : "";

  const candidates = [
    makeIssue(
      "mushy",
      "字头不够利落",
      sigmoid((0.62 - diction) / 0.08),
      `检测到 ${raw.syllableCount}/${raw.targetSyllables} 个音节峰，平均起音约 ${raw.onsetMs.toFixed(0)} ms。字与字之间可能粘在一起，元音也没有完全打开。`,
      "先用稍微夸张的朗读把 6 个字分开：字头快、字腹长、字尾轻；读 3 遍，再把同样的咬字带回旋律。"
    ),
    makeIssue(
      "dark",
      "共鸣位置偏暗",
      sigmoid((0.53 - resonance) / 0.085),
      `${brightnessText}频谱重心约 ${(raw.centroidHz / 1000).toFixed(2)} kHz。声音可能靠后，或者被压在了喉咙里。`,
      "对着镜子抬笑肌、露出上牙，舌尖轻靠下门牙；用“ni—na—”找前部明亮的位置，再唱回原句。"
    ),
    makeIssue(
      "thin",
      "字腹偏虚、声音偏薄",
      sigmoid((0.58 - fullness) / 0.09),
      `发声占比 ${pct(raw.voicedRatio)}，声音集中度（HNR）约 ${raw.hnrDb.toFixed(1)} dB。字腹没有完全“立住”，就滑到了下一个字。`,
      "先闭口哼“ng” 3 秒，找到眉心与鼻梁的振动，再在同一位置打开成“啊——”；唱短句时保持这个集中点，不要每字都漏气。"
    ),
    makeIssue(
      "tight",
      "用声可能偏紧",
      v ? sigmoid((v.strain - 0.76) / 0.06) : 0,
      `Vibrato 紧张度指数 ${v ? Math.round(v.strain * 100) : 0}，偏高。可能为了把字唱清楚，让喉咙参与了太多。`,
      "把音量减半，先叹气松开喉咙，再轻声唱一遍；字头保持清楚，但不要用喉咙“顶”声音。"
    ),
  ];
  const strengths = [];
  if (syllableNorm >= 0.95) strengths.push("六个字都分得开");
  if (onsetNorm >= 0.65) strengths.push("字头起音利落");
  if (resonance >= 0.68) strengths.push("声音亮在面罩里");
  if (fullness >= 0.78) strengths.push("字腹立得住");
  return buildResult({
    task,
    score,
    subscores: [
      { label: "咬字", value: diction },
      { label: "共鸣", value: resonance },
      { label: "字腹", value: fullness },
    ],
    metrics: [
      { label: "音节分离", value: `${raw.syllableCount}/${raw.targetSyllables}`, unit: "个", hint: "检测到的清晰音节峰" },
      { label: "字头起音", value: raw.onsetMs.toFixed(0), unit: "ms", hint: "20%→80% 能量上升时间" },
      { label: "共鸣亮度", value: (raw.centroidHz / 1000).toFixed(2), unit: "kHz", hint: "频谱重心" },
      { label: "声音集中度", value: raw.hnrDb.toFixed(1), unit: "dB", hint: "周期性 / 噪声比估算" },
    ],
    candidates,
    strengths,
    features: {
      syllableNorm,
      onsetNorm,
      brightnessDsp,
      ringNorm,
      bodyNorm,
      hnrNorm,
      voiced,
      diction,
      resonance,
      fullness,
      vibratoBrightness: v ? v.brightness : null,
      vibratoBreathiness: v ? v.breathiness : null,
      vibratoStrain: v ? v.strain : null,
    },
    raw,
    summaryFallback: "字头、字腹和共鸣都在线，把这种“前面有焦点、喉咙很松”的感觉记住。",
  });
}

function scoreClosure(task, raw) {
  const v = raw.vibrato && raw.vibrato.used ? raw.vibrato.quality : null;
  const hnrNorm = clamp((raw.hnrDb - 2) / 22, 0, 1);
  const voiced = clamp(raw.voicedRatio, 0, 1);
  const pitchStability = clamp(1 - (raw.spreadCents - 12) / 75, 0, 1);
  const ampStability = clamp(1 - (raw.amplitudeStdDb - 1) / 6, 0, 1);
  const durationNorm = clamp(raw.activeDurationSec / task.targetSeconds, 0, 1);
  const attackNorm = clamp(1 - (raw.attackMs - 25) / 155, 0, 1);
  const closureCore = v
    ? 0.48 * hnrNorm + 0.27 * voiced + 0.25 * (1 - v.breathiness)
    : 0.62 * hnrNorm + 0.38 * voiced;
  const supportCore = v
    ? 0.62 * v.power + 0.25 * voiced + 0.13 * (1 - v.breathiness)
    : 0.55 * voiced + 0.25 * ampStability + 0.2 * hnrNorm;
  const controlCore = 0.58 * pitchStability + 0.42 * ampStability;
  const sustainCore = 0.65 * durationNorm + 0.35 * attackNorm;
  const tensionPenalty = v ? 8 * clamp((v.strain - 0.65) / 0.25, 0, 1) : 0;
  const score =
    100 * (0.36 * closureCore + 0.22 * supportCore + 0.24 * controlCore + 0.18 * sustainCore) -
    tensionPenalty;
  const breathText = v ? `、Vibrato 气息感指数 ${Math.round(v.breathiness * 100)}` : "";
  const powerText = v ? `Vibrato 支撑力指数 ${Math.round(v.power * 100)}，` : "";
  const candidates = [
    makeIssue(
      "leaky",
      "声门闭合偏松，漏气感偏多",
      sigmoid((0.55 - closureCore) / 0.085),
      `声音集中度（HNR）约 ${raw.hnrDb.toFixed(1)} dB，发声占比 ${pct(raw.voicedRatio)}${breathText}。气息声可能偏多。`,
      "先发 3 秒“ng”哼鸣找到集中点，再张嘴变成“啊——”；保持音量轻一点，把气送出去，而不是让声带漏气。"
    ),
    makeIssue(
      "weak",
      "声音偏虚、支撑不够",
      sigmoid((0.52 - supportCore) / 0.09),
      `${powerText}发声占比 ${pct(raw.voicedRatio)}。声音还没有完全“立起来”。`,
      "用“三米外叫人”的音量发“啊”，但喉咙保持放松；想象声音落在眉心前方的一小块地方，而不是散在房间里。"
    ),
    makeIssue(
      "unstable",
      "长音稳定性不足",
      sigmoid((0.58 - controlCore) / 0.085),
      `中央段音高起伏约 ${raw.spreadCents.toFixed(0)} 音分，音量起伏约 ${raw.amplitudeStdDb.toFixed(1)} dB。长音还没有站稳。`,
      "先把长音缩短到 4 秒：起音—保持—放松；盯住前方一个点，把音高想成一条直线，稳定后再慢慢加长。"
    ),
    makeIssue(
      "pressed",
      "用声有挤压倾向",
      v ? sigmoid((v.strain - 0.72) / 0.065) : 0,
      `Vibrato 紧张度指数 ${v ? Math.round(v.strain * 100) : 0}，偏高。支撑可能变成了挤压，喉咙会越来越累。`,
      "把音量降到 60%，先叹一口气让下巴和舌根松开，再轻声发“啊——”；喉咙不该有“卡住”的感觉。"
    ),
  ];
  const strengths = [];
  if (hnrNorm >= 0.55 && voiced >= 0.82) strengths.push("闭合干净，声音集中");
  if (pitchStability >= 0.78 && ampStability >= 0.75) strengths.push("长音站得很稳");
  if (durationNorm >= 0.98) strengths.push("6 秒完整保持");
  if (attackNorm >= 0.72) strengths.push("起音干净");
  return buildResult({
    task,
    score,
    subscores: [
      { label: "闭合", value: closureCore },
      { label: "支撑", value: supportCore },
      { label: "稳定", value: controlCore },
      { label: "持续", value: sustainCore },
    ],
    metrics: [
      { label: "声音集中度", value: raw.hnrDb.toFixed(1), unit: "dB", hint: "周期性 / 噪声比估算" },
      { label: "音高起伏", value: raw.spreadCents.toFixed(0), unit: "音分", hint: "越小越稳" },
      { label: "音量起伏", value: raw.amplitudeStdDb.toFixed(1), unit: "dB", hint: "越小越稳" },
      { label: "持续时长", value: raw.activeDurationSec.toFixed(1), unit: "秒", hint: `目标 ${task.targetSeconds} 秒` },
    ],
    candidates,
    strengths,
    features: {
      hnrNorm,
      voiced,
      pitchStability,
      ampStability,
      durationNorm,
      attackNorm,
      closureCore,
      supportCore,
      controlCore,
      sustainCore,
      vibratoBreathiness: v ? v.breathiness : null,
      vibratoStrain: v ? v.strain : null,
      vibratoPower: v ? v.power : null,
    },
    raw,
    issueOptions: { conflictPairs: [["leaky", "pressed"]] },
    summaryFallback: "闭合、支撑和稳定性都在线；保持“轻而集中”的感觉，不要为了更响去挤。",
  });
}

function scorePitch(task, raw) {
  const target = raw.targetNote;
  const cents = raw.medianCents;
  const absCents = Math.abs(cents);
  const accuracy = Math.exp(-0.5 * Math.pow(absCents / 50, 1.5));
  const stability = clamp(1 - (raw.spreadCents - 12) / 70, 0, 1);
  const driftControl = clamp(1 - Math.abs(raw.driftCents) / 120, 0, 1);
  const voiced = clamp(raw.voicedRatio, 0, 1);
  const durationNorm = clamp(raw.activeDurationSec / task.targetSeconds, 0, 1);
  const score =
    100 *
    (0.58 * accuracy +
      0.18 * stability +
      0.1 * driftControl +
      0.08 * voiced +
      0.06 * durationNorm);
  const octaveRisk = sigmoid((absCents - 1050) / 70);
  const directionRisk = (1 - octaveRisk) * sigmoid((absCents - 20) / 11);
  const flatRisk = cents < 0 ? directionRisk : 0;
  const sharpRisk = cents > 0 ? directionRisk : 0;
  const controlCore = 0.6 * stability + 0.4 * driftControl;
  const candidates = [
    makeIssue(
      "octave",
      "唱到了另一个八度",
      octaveRisk,
      `目标 ${target.name} 是 ${raw.targetHz.toFixed(1)} Hz，你唱到的中位音高约 ${raw.medianHz.toFixed(1)} Hz，相差约 ${(absCents / 1200).toFixed(1)} 个八度。`,
      "先换一个更贴近你音域的目标音；或先用“嗯”把目标音哼准，再张嘴成“啊”。不要为了像原唱而硬换八度。"
    ),
    makeIssue(
      "flat",
      "整段音高偏低",
      flatRisk,
      `中位音高比目标 ${target.name} 低 ${absCents.toFixed(0)} 音分，约 ${(absCents / 100).toFixed(1)} 个半音。可能是一开始没听准，或尾音掉了下去。`,
      "先用“ng”哼出目标音，确认耳朵记住高度，再张嘴唱“啊”；想象音高从上方轻轻落到目标点，而不是向下压。"
    ),
    makeIssue(
      "sharp",
      "整段音高偏高",
      sharpRisk,
      `中位音高比目标 ${target.name} 高 ${absCents.toFixed(0)} 音分，约 ${(absCents / 100).toFixed(1)} 个半音。可能用力过多或起音冲得太高。`,
      "先叹一口气放松，再用比刚才小一半的音量唱；把音高想象成落在眉毛上方的一个点，而不是被往上顶。"
    ),
    makeIssue(
      "unstable",
      "音高在飘 / 尾音不稳",
      sigmoid((0.5 - controlCore) / 0.085),
      `中央段音高起伏约 ${raw.spreadCents.toFixed(0)} 音分，尾段相对中位偏移约 ${signed(raw.driftCents, 0)} 音分。`,
      "先练 3 秒短音：吸气—起音—保持；尾音继续送气，不要让音高往下掉。稳定后再加第 4、5 秒。"
    ),
    makeIssue(
      "intermittent",
      "声音没有持续连起来",
      sigmoid((0.72 - voiced) / 0.09),
      `发声占比约 ${pct(raw.voicedRatio)}，期间出现了没有稳定音高的片段；可能是气息接不上，或声音被吞掉了。`,
      "用“啊”一口气唱满 3 秒，保持正常说话的音量；如果中途会断，先缩短目标，不要硬撑。"
    ),
  ];
  const strengths = [];
  if (absCents <= 20) strengths.push("音高对准了");
  else if (absCents <= 35) strengths.push("音准已经靠近目标");
  if (stability >= 0.78) strengths.push("音高站得很稳");
  if (Math.abs(raw.driftCents) <= 25 && durationNorm >= 0.8) strengths.push("尾音没有掉");
  if (voiced >= 0.84) strengths.push("声音连成了一条线");
  if (durationNorm >= 0.95) strengths.push("5 秒保持完整");
  return buildResult({
    task,
    score,
    subscores: [
      { label: "音准", value: accuracy },
      { label: "稳定", value: 0.62 * stability + 0.38 * driftControl },
      { label: "持续", value: 0.55 * voiced + 0.45 * durationNorm },
    ],
    metrics: [
      { label: "音准偏差", value: signed(cents, 0), unit: "音分", hint: `目标音 ${target.name}` },
      { label: "音高起伏", value: raw.spreadCents.toFixed(0), unit: "音分", hint: "越小越稳" },
      { label: "尾音偏移", value: signed(raw.driftCents, 0), unit: "音分", hint: "尾段相对中位音高" },
      { label: "持续时长", value: raw.activeDurationSec.toFixed(1), unit: "秒", hint: `目标 ${task.targetSeconds} 秒` },
    ],
    candidates,
    strengths,
    issueOptions: { conflictPairs: [["flat", "sharp"]] },
    features: {
      accuracy,
      stability,
      driftControl,
      voiced,
      durationNorm,
      cents,
      upperOctaveRisk: octaveRisk,
    },
    raw,
    summaryFallback: "音准和稳定性都在线，保持这个“先听准、再出声”的顺序。",
  });
}

/**
 * @param {string} taskId
 * @param {object} raw output from analyzeTask
 */
export function scoreSession(taskId, raw) {
  const task = getTask(taskId);
  let result;
  if (taskId === "breath") result = scoreBreath(task, raw);
  else if (taskId === "resonance") result = scoreResonance(task, raw);
  else if (taskId === "closure") result = scoreClosure(task, raw);
  else if (taskId === "pitch") result = scorePitch(task, raw);
  else throw new Error(`Unknown task: ${taskId}`);
  return result;
}

export { ENGINE_VERSION, makeIssue, chooseIssues, buildResult, severityFor };
