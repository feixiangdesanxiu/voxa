/**
 * Four beginner drills that make up the VOXA training loop.
 * All copy is intentionally in beginner-friendly Chinese.
 */

export const TASK_ORDER = ["breath", "resonance", "closure", "pitch"];

export const TASKS = [
  {
    id: "breath",
    order: 1,
    code: "BREATH",
    name: "气息与支撑",
    english: "Breath & Support",
    tagline: "稳住一口气，声音才有地基",
    description: "用一条长长的“嘶——”音练习均匀送气，感受肋骨两侧的支撑，不耸肩、不憋气。",
    level: "基础",
    minutes: 1,
    accent: "#61b9ff",
    accentRgb: "97, 185, 255",
    icon: "wind",
    targetSeconds: 12,
    maxSeconds: 16,
    stopMode: "auto",
    targetLabel: "12 秒长“嘶”音",
    headline: "把一口气，送得又稳又长",
    intro: "先吸气 4 拍，再发一条均匀的“嘶——”。目标不是憋得久，而是从头到尾送得一样稳。",
    steps: [
      { title: "吸气 4 拍", text: "像闻花香一样从鼻子和嘴角吸气，肋骨向两侧打开，肩膀放松。", cue: "4 拍" },
      { title: "发长“嘶”音", text: "牙齿轻合，气从牙缝里均匀送出来，下腹保持一点点张力。", cue: "持续送气" },
      { title: "撑到 12 秒", text: "后半段不要突然把气“倒完”。提前想好：我还可以继续送。", cue: "12 秒目标" },
    ],
    cue: "想象你在吹一根很远的蜡烛：火苗只轻轻晃动，不能被一下子吹灭。",
    safety: "如果练习时头晕，请立刻停下，恢复自然呼吸。不要刻意憋气或用力压肚子。",
    nextStep: "当 12 秒已经稳定，再把目标延长到 16 秒；稳定后再换成带音高的“啊——”，把气息支撑带进声音里。",
    countdownCue: "鼻子吸气 4 拍，双肩放松",
    recordingCue: "肋骨打开 · 像吹远处的蜡烛",
    vibrato: false,
    vibratoNote: "“嘶”音是纯气流练习，不属于歌唱元音；本项只使用包络与时长的声学指标。",
    demoKey: "breath",
  },
  {
    id: "resonance",
    order: 2,
    code: "DICTION",
    name: "共鸣与咬字",
    english: "Resonance & Diction",
    tagline: "字要清楚，声音要亮在面罩里",
    description: "用一句六字短句，把字头、字腹、字尾唱清楚，同时找到集中在面部的明亮共鸣。",
    level: "基础",
    minutes: 2,
    accent: "#ffb15c",
    accentRgb: "255, 177, 92",
    icon: "sparkles",
    targetSeconds: 10,
    maxSeconds: 10,
    stopMode: "manual",
    targetLabel: "一句「声音穿过人海」",
    headline: "把每一个字，送到房间最后一排",
    intro: "先自然地读一遍，再带一点旋律唱出来。字头要清楚，字腹要立住，字尾轻轻收。",
    phrase: ["声", "音", "穿", "过", "人", "海"],
    phraseText: "声音穿过人海",
    steps: [
      { title: "字头咬清楚", text: "每个字的开头要利落，像小珠子落在桌面上；不要含糊成一片。", cue: "字头" },
      { title: "字腹立起来", text: "元音要保持住，让声音在面罩里连续振动，别刚出声就滑走。", cue: "字腹" },
      { title: "字尾轻轻收", text: "喉咙保持放松，抬笑肌、露上牙；想象声音从眉眼上方送出去。", cue: "共鸣" },
    ],
    cue: "把每个字想象成一颗小珠子：清晰地滚出去，落在最后一排观众的耳朵里。",
    safety: "不要为了“亮”而硬扯喉咙。如果喉咙发紧、发痛或声音突然沙哑，请停下来休息。",
    nextStep: "把短句唱在同一个音高上，再尝试用轻快的节奏唱一遍；每次只把字头或共鸣其中一个做得更清楚。",
    countdownCue: "想好这六个字，喉咙放松",
    recordingCue: "字头快 · 字腹长 · 字尾轻",
    vibrato: true,
    vibratoNote: "Vibrato 提供明亮度、气息感与紧张度；音节清晰度由本机的起音与能量包络分析完成。",
    demoKey: "resonance",
  },
  {
    id: "closure",
    order: 3,
    code: "CLOSURE",
    name: "声带与闭合",
    english: "Closure & Tone",
    tagline: "不漏气，也不硬挤",
    description: "用一条稳定的“啊——”长音，感受声带自然合拢，让气息变成集中的声音。",
    level: "基础",
    minutes: 1,
    accent: "#ff7f9f",
    accentRgb: "255, 127, 159",
    icon: "pulse",
    targetSeconds: 6,
    maxSeconds: 8,
    stopMode: "auto",
    targetLabel: "6 秒稳定“啊——”长音",
    headline: "让气息和声带，刚好合上",
    intro: "用舒服的音高和音量发“啊——”，保持 6 秒。目标不是越大声越好，而是干净、集中、不费力。",
    steps: [
      { title: "找到舒服的音", text: "先用一个不费力的音高发“嗯”，再慢慢打开成“啊”。", cue: "放松" },
      { title: "把声音集中", text: "想象声音聚在眉心与门牙后方；不是往外“喷”，而是往前“送”。", cue: "集中" },
      { title: "保持 6 秒", text: "脖子和下巴放松。如果喉咙发紧，把音量降到一半再试。", cue: "不挤不塌" },
    ],
    cue: "像轻轻吹响一支小号：气息是动力，声带只是自然合拢，不需要用力掐住喉咙。",
    safety: "闭合不是越紧越好。若喉咙疼痛、说话变哑或高音明显吃力，请立即停止。",
    nextStep: "在稳定 6 秒后，试着把音量从“中”慢慢减小到“轻”再回到“中”，保持音高不动。",
    countdownCue: "找到舒服的音高，准备“啊——”",
    recordingCue: "喉咙放松 · 声音集中向前",
    vibrato: true,
    vibratoNote: "Vibrato 提供气息感、支撑力与紧张度；闭合相关的集中感由本机的周期性与音高稳定性指标补充。",
    demoKey: "closure",
  },
  {
    id: "pitch",
    order: 4,
    code: "PITCH",
    name: "音调",
    english: "Pitch & Intonation",
    tagline: "听见音，也要唱得准",
    description: "听一个参考音，再用“啊——”或“嗯——”稳定地唱到目标音高。先唱准，再唱久。",
    level: "基础",
    minutes: 1,
    accent: "#7fdc99",
    accentRgb: "127, 220, 153",
    icon: "tuning",
    targetSeconds: 5,
    maxSeconds: 7,
    stopMode: "auto",
    targetLabel: "5 秒目标音模唱",
    headline: "不追高音，先把每个音放准",
    intro: "选一个说话时不费力的音高，先听参考音，再发“啊——”保持 5 秒。耳机的参考音不会干扰分析。",
    steps: [
      { title: "选一个音", text: "默认 C4。男声可以从 C3–A3 开始，女声可以从 G3–G4 开始；适合自己最重要。", cue: "目标音" },
      { title: "听一遍参考音", text: "点“试听参考音”，在心里记住它的高度；不要跟着伴奏一起唱。", cue: "先听" },
      { title: "稳稳唱 5 秒", text: "起音后保持音高像一条直线，尾音不要掉下去。", cue: "对准" },
    ],
    cue: "不要追求大声。先把音高像一束激光一样对准目标，再加音量。",
    safety: "如果某个音让你觉得喉咙挤或脖子紧，说明它暂时太高了，请换低一点的目标音。",
    nextStep: "同一个音连续唱准 3 次后，换到相邻的目标音；也可以只哼“嗯——”来练习听音准，再张嘴成“啊——”。",
    countdownCue: "记住目标音的高度，准备发“啊——”",
    recordingCue: "盯住音高 · 尾音不要掉",
    vibrato: true,
    vibratoNote: "音准由本机 YIN 基频追踪直接测量；Vibrato 只用于补充音色参考，不参与音准得分。",
    demoKey: "pitch",
  },
];

export const TASK_MAP = Object.fromEntries(TASKS.map((task) => [task.id, task]));

export const NOTE_OPTIONS = [
  { id: "C3", name: "C3", solfege: "低音 Do", hz: 130.81 },
  { id: "E3", name: "E3", solfege: "低音 Mi", hz: 164.81 },
  { id: "G3", name: "G3", solfege: "低音 Sol", hz: 196.0 },
  { id: "A3", name: "A3", solfege: "低音 La", hz: 220.0 },
  { id: "C4", name: "C4", solfege: "中央 Do", hz: 261.63 },
  { id: "D4", name: "D4", solfege: "Re", hz: 293.66 },
  { id: "E4", name: "E4", solfege: "Mi", hz: 329.63 },
  { id: "G4", name: "G4", solfege: "Sol", hz: 392.0 },
  { id: "A4", name: "A4", solfege: "La", hz: 440.0 },
  { id: "C5", name: "C5", solfege: "高音 Do", hz: 523.25 },
];

export const NOTE_MAP = Object.fromEntries(NOTE_OPTIONS.map((note) => [note.id, note]));

export function getTask(taskId) {
  const task = TASK_MAP[taskId];
  if (!task) throw new Error(`Unknown task: ${taskId}`);
  return task;
}

/** Convert a frequency to the nearest note name (for report copy). */
export function nearestNoteName(hz) {
  if (!Number.isFinite(hz) || hz <= 0) return "—";
  const midi = Math.round(69 + 12 * Math.log2(hz / 440));
  const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const octave = Math.floor(midi / 12) - 1;
  return `${names[((midi % 12) + 12) % 12]}${octave}`;
}

export function centsOff(freq, targetHz) {
  if (!Number.isFinite(freq) || freq <= 0 || !targetHz) return NaN;
  return 1200 * Math.log2(freq / targetHz);
}

export function scoreBand(score) {
  if (score >= 88) {
    return { label: "状态出色", tone: "gold", message: "这一遍已经接近稳定发挥，把这种感觉记住。" };
  }
  if (score >= 78) {
    return { label: "稳稳在线", tone: "great", message: "关键动作已经做对，再练几遍会更稳定。" };
  }
  if (score >= 66) {
    return { label: "正在开窍", tone: "good", message: "方向对了，挑一个重点再多练一轮。" };
  }
  if (score >= 52) {
    return { label: "基础养成", tone: "building", message: "现在是在打地基，慢一点、轻一点，动作做对比做多更重要。" };
  }
  return { label: "先打地基", tone: "low", message: "别着急，先把动作做小、做轻；找到感觉后再逐步加长。" };
}

export const GRADE_COLORS = {
  gold: "#ffd479",
  great: "#7fdc99",
  good: "#61b9ff",
  building: "#ffb15c",
  low: "#ff8b8b",
};
