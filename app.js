import {
  TASKS,
  TASK_MAP,
  TASK_ORDER,
  NOTE_MAP,
  nearestNoteName,
} from "./js/exercises.js";
import { icon } from "./js/icons.js";
import {
  shellHtml,
  homeView,
  trainView,
  reportView,
  historyView,
  modelView,
  notFoundView,
} from "./js/views.js";
import {
  loadSessions,
  saveSession,
  getSession,
  clearSessions,
  statsFor,
  latestByTask,
} from "./js/store.js";
import { buildDemoResult } from "./js/demo.js";
import { MicRecorder, TonePlayer, readMicPermission } from "./js/audio.js";
import { clamp, decimateAverage, detectPitch } from "./js/dsp.js";
import { parseMidi, parseUltraStar } from "./js/note-files.js";
import {
  EAR_QUESTION_TYPES,
  LAB_MODES,
  PRACTICE_TASKS,
  buildEarPatternTargets,
  labMaxDuration,
  makeDegreeQuestion,
  makeIntervalQuestion,
  midiToHz,
  midiToName,
  noteIdToMidi,
  targetNotesForLabMode,
} from "./js/practice.js";
import { labView, songView, labRangeView } from "./js/practice-views.js";

const app = document.getElementById("app");
const modal = document.getElementById("modal");
const toastRoot = document.getElementById("toast-root");
let view = null;

const state = {
  sessions: [],
  routeKind: "",
  taskId: null,
  reportId: null,
  phase: "prep",
  permission: "unknown",
  pitchTarget: readPitchTarget(),
  countdown: 3,
  result: null,
  demo: false,
  resultSavedAt: null,
  error: null,
  historyFilter: "all",
  flowToken: 0,
  mic: new MicRecorder(),
  tones: new TonePlayer(),
  recordingStart: 0,
  raf: 0,
  worker: null,
  pending: new Map(),
  analysisSeq: 0,
  analysis: { ratio: 0.02, label: "正在准备分析…" },
  liveBuffer: null,
  livePitch: null,
  modelMeta: null,
  leaveGuard: null,
  referenceTimer: null,
  modalConfirm: null,
  labRoot: readLabRoot(),
  lab: createLabState(),
  song: createSongState(),
  flow: null,
  take: null,
  practiceLivePoints: [],
  songParseToken: 0,
  songAudioToken: 0,
  updateSongSegmentTimer: null,
};

const HISTORY_FILTER_IDS = ["all", ...TASK_ORDER];
function readPitchTarget() {
  try {
    const value = window.localStorage.getItem("voxa.pitchTarget.v1");
    return NOTE_MAP[value] ? value : "C4";
  } catch {
    return "C4";
  }
}

function savePitchTarget(noteId) {
  try {
    window.localStorage.setItem("voxa.pitchTarget.v1", noteId);
  } catch {
    // Preference persistence is optional.
  }
}

const LAB_ROOT_KEY = "voxa.labRoot.v1";

function readLabRoot() {
  try {
    const value = window.localStorage.getItem(LAB_ROOT_KEY);
    return NOTE_MAP[value] ? value : NOTE_MAP[readPitchTarget()] ? readPitchTarget() : "C4";
  } catch {
    return "C4";
  }
}

function saveLabRoot(noteId) {
  try {
    window.localStorage.setItem(LAB_ROOT_KEY, noteId);
  } catch {
    // Optional preference.
  }
}

function newQuizStats() {
  return { answered: 0, correct: 0, streak: 0, bestStreak: 0 };
}

function createLabState() {
  return {
    tab: "pitch",
    pitchMode: "scale",
    earMode: "interval",
    quiz: null,
    quizAnswer: null,
    quizAnswered: false,
    quizCorrect: null,
    quizStats: {
      interval: newQuizStats(),
      degree: newQuizStats(),
      singback: newQuizStats(),
    },
    earPattern: null,
    earPatternSeq: 0,
  };
}

function createSongState() {
  return {
    chart: null,
    tracks: [],
    trackIndex: 0,
    noteFileName: "",
    audioFileName: "",
    audioDuration: 0,
    noteLoading: false,
    audioLoading: false,
    importError: null,
    startSec: 0,
    durationSec: 60,
    segment: {
      targets: [],
      lines: [],
      noteCount: 0,
      lineCount: 0,
      maxDuration: 0,
    },
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function scrollTopNow() {
  window.scrollTo({ top: 0, left: 0, behavior: "auto" });
}

function currentTask() {
  return state.taskId ? TASK_MAP[state.taskId] : null;
}

function escapeText(value) {
  return String(value ?? "");
}

/* ------------------------------------------------------------------ top nav */

function setActiveNav(section) {
  document.querySelectorAll(".nav-link").forEach((link) => {
    const active = link.dataset.nav === section;
    link.classList.toggle("is-active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
}

/* ---------------------------------------------------------------- modal/toast */

function showToast(message, tone = "info") {
  if (!toastRoot) return;
  const element = document.createElement("div");
  element.className = `toast toast-${tone}`;
  element.innerHTML = `${icon(tone === "success" ? "check" : tone === "warning" ? "info" : "info", 16)}<span></span>`;
  element.querySelector("span").textContent = escapeText(message);
  toastRoot.appendChild(element);
  requestAnimationFrame(() => element.classList.add("is-visible"));
  setTimeout(() => {
    element.classList.remove("is-visible");
    setTimeout(() => element.remove(), 240);
  }, 2800);
}

function openConfirmModal({ title, message, confirmLabel, onConfirm }) {
  state.modalConfirm = onConfirm;
  modal.innerHTML = `<div class="modal-card">
    <span class="modal-icon">${icon("trash", 24)}</span>
    <span class="eyebrow">PLEASE CONFIRM</span>
    <h2>${escapeText(title)}</h2>
    <p>${escapeText(message)}</p>
    <div class="modal-actions">
      <button class="btn btn-ghost" type="button" data-action="modal-cancel" autofocus>先留着</button>
      <button class="btn btn-danger" type="button" data-action="modal-confirm">${escapeText(confirmLabel)}</button>
    </div>
  </div>`;
  if (!modal.open) modal.showModal();
}

function closeModal() {
  state.modalConfirm = null;
  if (modal && modal.open) modal.close();
}

if (modal) {
  modal.addEventListener("click", (event) => {
    if (event.target === modal) closeModal();
  });
  modal.addEventListener("close", () => {
    state.modalConfirm = null;
  });
}

/* ------------------------------------------------------------------- home */

function buildHomeData() {
  const sessions = loadSessions();
  const stats = statsFor(sessions);
  const latest = latestByTask(sessions);
  const now = new Date();
  const hour = now.getHours();
  const greeting =
    hour < 5 ? "夜深了" : hour < 11 ? "早上好" : hour < 13 ? "中午好" : hour < 18 ? "下午好" : "晚上好";
  const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  const dateLabel = `${now.getMonth() + 1} 月 ${now.getDate()} 日 · ${weekdays[now.getDay()]}`;

  let focus;
  if (!sessions.length) {
    focus = {
      taskId: "breath",
      title: '先让一口气，<br><span class="hero-focus-name">稳稳托住声音</span>',
      description:
        "气息是唱好流行歌的地基。今天先练 12 秒长“嘶”音，找到又匀又长、后半段也不塌的送气。",
      cta: "开始气息训练",
    };
  } else {
    const untrained = TASKS.find((task) => !latest.has(task.id));
    if (untrained) {
      focus = {
        taskId: untrained.id,
        title: `今天，解锁<br><span class="hero-focus-name">「${untrained.name}」</span>`,
        description: untrained.description,
        cta: `开始${untrained.name}`,
      };
    } else {
      let weakest = TASKS[0];
      let weakestScore = Infinity;
      for (const task of TASKS) {
        const score = latest.get(task.id)?.result.score ?? 100;
        if (score < weakestScore) {
          weakest = task;
          weakestScore = score;
        }
      }
      focus = {
        taskId: weakest.id,
        title: `今天，再练<br><span class="hero-focus-name">「${weakest.name}」</span>`,
        description: `上一次是 ${weakestScore} 分。${weakest.description}`,
        cta: `再练一次${weakest.name}`,
      };
    }
  }
  return { greeting, dateLabel, stats, latest, focus, sessions, pitchTarget: state.pitchTarget };
}

function renderHomePage() {
  view.innerHTML = homeView(buildHomeData());
  setActiveNav("home");
  document.title = "VOXA · 流行声乐教练";
}

/* ----------------------------------------------------------------- history */

function renderHistoryPage({ preserveScroll = false } = {}) {
  const previousY = window.scrollY;
  const allSessions = loadSessions();
  if (!HISTORY_FILTER_IDS.includes(state.historyFilter)) state.historyFilter = "all";
  const sessions =
    state.historyFilter === "all"
      ? allSessions
      : allSessions.filter((session) => session.taskId === state.historyFilter);
  const stats = statsFor(allSessions);
  const latest = latestByTask(allSessions);
  view.innerHTML = historyView({
    allSessions,
    sessions,
    stats,
    filter: state.historyFilter,
    latest,
  });
  state.sessions = allSessions;
  setActiveNav("history");
  document.title = "声音档案 · VOXA";
  if (preserveScroll) {
    requestAnimationFrame(() => window.scrollTo({ top: previousY, left: 0, behavior: "auto" }));
  }
}

/* ------------------------------------------------------------------- model */

async function fetchModelMeta() {
  try {
    const response = await fetch("./models/vibrato-v2_2-quality.json", { cache: "no-store" });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

function renderModelPage() {
  view.innerHTML = modelView(state.modelMeta);
  setActiveNav("model");
  document.title = "模型说明 · VOXA";
}

/* ------------------------------------------------------------------ reports */

function showReport(result, task, options) {
  view.innerHTML = reportView(result, task, options);
  document.title = `${task.name}${options.demo ? "示例报告" : "训练报告"} · VOXA`;
  scrollTopNow();
}

function openDemo(taskId) {
  const task = TASK_MAP[taskId];
  if (!task) return;
  state.demo = true;
  state.phase = "result";
  state.result = buildDemoResult(taskId);
  state.resultSavedAt = null;
  state.error = null;
  let back;
  if (state.routeKind === "train") {
    back = { action: "retrain", taskId, label: "返回练习准备" };
  } else if (state.routeKind === "history") {
    back = { href: "#/history", label: "返回声音档案" };
  } else {
    back = { href: "#/home", label: "返回训练台" };
  }
  showReport(state.result, task, { demo: true, back });
}

/* ------------------------------------------------------------ train/record */

function renderTrainStage() {
  const task = currentTask();
  if (!task || state.routeKind !== "train") return;
  view.innerHTML = trainView(task, state);
  if (state.phase === "recording") setupRecordingVisuals(task);
}

function setLeaveGuard(enabled) {
  if (enabled && !state.leaveGuard) {
    state.leaveGuard = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", state.leaveGuard);
  } else if (!enabled && state.leaveGuard) {
    window.removeEventListener("beforeunload", state.leaveGuard);
    state.leaveGuard = null;
  }
}

function cleanupFlowInPlace() {
  state.flowToken++;
  cancelAnimationFrame(state.raf);
  state.raf = 0;
  state.tones.stop();
  state.tones.stopClip();
  if (state.referenceTimer) {
    clearTimeout(state.referenceTimer);
    state.referenceTimer = null;
  }
  if (state.updateSongSegmentTimer) {
    clearTimeout(state.updateSongSegmentTimer);
    state.updateSongSegmentTimer = null;
  }
  state.mic.onChunk = null;
  state.mic.dispose();
  setLeaveGuard(false);
  state.phase = "prep";
  state.result = null;
  state.demo = false;
  state.resultSavedAt = null;
  state.error = null;
  state.countdown = 3;
  state.analysis = { ratio: 0.02, label: "正在准备分析…" };
  state.liveBuffer = null;
  state.livePitch = null;
  state.practiceLivePoints = [];
  state.recordingStart = 0;
  state.flow = null;
  if (state.take?.url) {
    try {
      URL.revokeObjectURL(state.take.url);
    } catch {
      // ignore
    }
  }
  state.take = null;
}

function cleanupView() {
  cleanupFlowInPlace();
  if (modal && modal.open) modal.close();
  state.modalConfirm = null;
  for (const pending of state.pending.values()) {
    try {
      pending.reject(Object.assign(new Error("分析已取消"), { code: "CANCELLED" }));
    } catch {
      // The awaiting call will ignore a cancelled analysis.
    }
  }
  state.pending.clear();
}

function resetTrainingToPrep() {
  cleanupFlowInPlace();
  renderCurrentStage();
  scrollTopNow();
}

function cancelCurrentFlow() {
  if (!["preparing", "countdown", "recording", "analyzing", "error"].includes(state.phase)) return;
  cleanupFlowInPlace();
  renderCurrentStage();
  scrollTopNow();
}

function renderCurrentStage() {
  if (state.routeKind === "train") renderTrainStage();
  else if (state.routeKind === "lab") renderLabStage();
  else if (state.routeKind === "song") renderSongStage();
}

function retrainTask(taskId) {
  if (TASK_MAP[taskId]) {
    const targetHash = `#/train/${taskId}`;
    if (location.hash === targetHash && state.routeKind === "train") {
      resetTrainingToPrep();
    } else {
      location.hash = targetHash;
    }
    return;
  }
  if (taskId === "song") {
    cleanupFlowInPlace();
    if (state.routeKind === "song") {
      state.phase = "prep";
      renderSongStage();
      scrollTopNow();
    } else {
      location.hash = "#/songs";
    }
    return;
  }
  if (typeof taskId === "string" && taskId.startsWith("lab-")) {
    cleanupFlowInPlace();
    state.lab.tab = taskId === "lab-ear" ? "ear" : "pitch";
    if (taskId === "lab-ear") {
      state.lab.earMode = "singback";
      regenerateEarPattern();
    } else {
      const mode = taskId.replace("lab-", "");
      if (LAB_MODES[mode]) state.lab.pitchMode = mode;
    }
    if (state.routeKind === "lab") {
      state.phase = "prep";
      renderLabStage();
      scrollTopNow();
    } else {
      location.hash = "#/lab";
    }
  }
}

function ensureLabViewState() {
  if (!state.lab) state.lab = createLabState();
  if (state.phase !== "prep") return;
  const lab = state.lab;
  if (lab.tab !== "ear") return;
  if (lab.earMode === "singback") {
    if (!Array.isArray(lab.earPattern) || !lab.earPattern.length) regenerateEarPattern();
  } else if (!["interval", "degree"].includes(lab.earMode)) {
    lab.earMode = "interval";
    newEarQuestion({ play: false });
  } else if (!lab.quiz || lab.quiz.kind !== lab.earMode) {
    newEarQuestion({ play: false });
  }
}

function regenerateEarPattern() {
  state.lab.earPattern = buildEarPatternTargets(noteIdToMidi(state.labRoot));
  state.lab.earPatternSeq = (state.lab.earPatternSeq || 0) + 1;
}

function newEarQuestion({ play = false } = {}) {
  const mode = state.lab.earMode;
  if (!["interval", "degree"].includes(mode)) return;
  state.lab.quiz = mode === "interval" ? makeIntervalQuestion() : makeDegreeQuestion();
  state.lab.quizAnswer = null;
  state.lab.quizAnswered = false;
  state.lab.quizCorrect = null;
  if (play) playEarQuestion();
}

function playEarQuestion() {
  if (!state.lab || !["interval", "degree"].includes(state.lab.earMode)) return;
  const mode = state.lab.earMode;
  if (!state.lab.quiz || state.lab.quiz.kind !== mode) newEarQuestion({ play: false });
  const quiz = state.lab.quiz;
  if (!quiz) return;
  state.tones.stop();
  state.tones.stopClip();
  if (quiz.kind === "interval") {
    state.tones.playSequence(quiz.questionFreqs, {
      noteDuration: 0.72,
      gap: 0.12,
      volume: 0.14,
      harmonics: [1, 0.22, 0.08],
    });
  } else if (quiz.kind === "degree") {
    const events = quiz.contextMidis.map((midi, index) => ({
      freq: midiToHz(midi),
      at: index * 0.19,
      duration: 0.16,
      volume: 0.06,
      harmonics: [1, 0.18, 0.06],
    }));
    events.push({
      freq: midiToHz(quiz.questionMidi),
      at: 1.72,
      duration: 0.86,
      volume: 0.16,
      harmonics: [1, 0.22, 0.08],
    });
    state.tones.playEvents(events);
  }
}

function playEarPattern() {
  if (!state.lab) return;
  if (!Array.isArray(state.lab.earPattern) || !state.lab.earPattern.length) regenerateEarPattern();
  const pattern = state.lab.earPattern;
  state.tones.stop();
  state.tones.stopClip();
  state.tones.playSequence(
    pattern.map((note) => midiToHz(note.midi)),
    {
      noteDuration: 0.58,
      gap: 0.2,
      volume: 0.14,
      harmonics: [1, 0.22, 0.08],
    }
  );
}

function handleEarAnswer(answerValue) {
  if (!state.lab || state.lab.quizAnswered) return;
  const quiz = state.lab.quiz;
  if (!quiz) return;
  const selected = String(answerValue);
  const correct =
    quiz.kind === "degree" ? Number(selected) === quiz.degree : selected === String(quiz.answer);
  state.lab.quizAnswer = selected;
  state.lab.quizAnswered = true;
  state.lab.quizCorrect = correct;
  const stats = state.lab.quizStats?.[state.lab.earMode] || newQuizStats();
  stats.answered += 1;
  if (correct) {
    stats.correct += 1;
    stats.streak += 1;
    stats.bestStreak = Math.max(stats.bestStreak, stats.streak);
  } else {
    stats.streak = 0;
  }
  if (!state.lab.quizStats) state.lab.quizStats = {};
  state.lab.quizStats[state.lab.earMode] = stats;
  renderLabStage();
}

function playLabPreview() {
  if (state.routeKind !== "lab" || state.phase !== "prep" || state.lab.tab === "ear") return;
  const mode = state.lab.pitchMode;
  if (mode === "range") return;
  const notes = targetNotesForLabMode(mode, noteIdToMidi(state.labRoot), {});
  if (!notes.length) return;
  state.tones.stop();
  state.tones.stopClip();
  if (mode === "vibrato") {
    state.tones.playReference(notes[0].hz, 1.6);
    return;
  }
  state.tones.playSequence(
    notes.map((note) => note.hz),
    {
      noteDuration: 0.58,
      gap: 0.16,
      volume: 0.12,
      harmonics: [1, 0.22, 0.08],
    }
  );
}

function playReferenceTone(noteId) {
  if (state.phase !== "prep" || state.routeKind !== "train") return;
  const note = NOTE_MAP[noteId] || NOTE_MAP[state.pitchTarget] || NOTE_MAP.C4;
  state.tones.stop();
  if (state.referenceTimer) clearTimeout(state.referenceTimer);
  state.tones.playReference(note.hz, 1.6);
  const button = view.querySelector('[data-action="reference-tone"]');
  if (button) {
    button.innerHTML = `${icon("volume", 17)} 正在播放…`;
    button.setAttribute("aria-busy", "true");
  }
  state.referenceTimer = setTimeout(() => {
    state.referenceTimer = null;
    if (state.routeKind !== "train" || state.phase !== "prep") return;
    const current = view.querySelector('[data-action="reference-tone"]');
    if (current) {
      current.innerHTML = `${icon("volume", 17)} 试听参考音`;
      current.removeAttribute("aria-busy");
    }
  }, 1680);
}

function stopReferenceTone() {
  state.tones.stop();
  if (state.referenceTimer) {
    clearTimeout(state.referenceTimer);
    state.referenceTimer = null;
  }
  if (state.phase === "prep") {
    const button = view?.querySelector('[data-action="reference-tone"]');
    if (button) {
      button.innerHTML = `${icon("volume", 17)} 试听参考音`;
      button.removeAttribute("aria-busy");
    }
  }
}

/* ------------------------------------------------------------- take / export */

function writeAscii(view, offset, text) {
  for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
}

function encodeWavBlob(samples, sampleRate) {
  const bytesPerSample = 2;
  const dataBytes = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const rate = Math.round(sampleRate);
  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataBytes, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, value < 0 ? value * 0x8000 : value * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buffer], { type: "audio/wav" });
}

function makeTake(recording, meta = {}) {
  if (!recording || !recording.samples || !recording.samples.length) return null;
  if (state.take?.url) {
    try {
      URL.revokeObjectURL(state.take.url);
    } catch {
      // ignore
    }
  }
  const blob = encodeWavBlob(recording.samples, recording.sampleRate);
  const url = URL.createObjectURL(blob);
  state.take = {
    url,
    fileName: meta.fileName || "voxa-take.wav",
    label: meta.label || "本次录音",
    durationSec: recording.duration || recording.samples.length / recording.sampleRate,
  };
  return state.take;
}

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function csvCell(value) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

function downloadCurrentJson() {
  if (!state.result) return;
  const payload = {
    app: "VOXA 1.1",
    exportedAt: new Date().toISOString(),
    taskId: state.result.taskId || state.taskId || "unknown",
    result: state.result,
  };
  downloadBlob(
    new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
    `voxa-${state.result.taskId || "report"}-${Date.now()}.json`
  );
  showToast("报告 JSON 已导出", "success");
}

function downloadCurrentNotesCsv() {
  const result = state.result;
  const notes = result?.notes;
  if (!Array.isArray(notes) || !notes.length) {
    showToast("这次结果没有逐音明细", "warning");
    return;
  }
  const header = [
    "index",
    "start_sec",
    "end_sec",
    "target_midi",
    "target_name",
    "text",
    "line_index",
    "line_text",
    "median_cents",
    "spread_cents",
    "in_tune",
    "hit",
    "accuracy",
    "stability",
    "coverage",
    "score",
  ];
  const rows = notes.map((note) =>
    [
      note.index,
      Number(note.start).toFixed(3),
      Number(note.end).toFixed(3),
      note.midi,
      midiToName(note.midi),
      note.text || "",
      note.lineIndex,
      note.lineText || "",
      Number.isFinite(note.cents) ? note.cents : "",
      Number.isFinite(note.spreadCents) ? note.spreadCents : "",
      note.inTune ?? "",
      note.hit ? 1 : 0,
      note.accuracy ?? "",
      note.stability ?? "",
      note.coverage ?? "",
      note.score ?? "",
    ]
      .map(csvCell)
      .join(",")
  );
  const csv = `\ufeff${header.join(",")}\n${rows.join("\n")}`;
  downloadBlob(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
    `voxa-${result.taskId || "sequence"}-notes-${Date.now()}.csv`
  );
  showToast("逐音 CSV 已导出", "success");
}

function downloadCurrentTraceCsv() {
  const chart = state.result?.chart;
  if (!chart) {
    showToast("这次结果没有轨迹数据", "warning");
    return;
  }
  const xs = chart.kind === "roll" ? chart.points?.x : chart.x;
  const ys = chart.kind === "roll" ? chart.points?.y : chart.y;
  if (!Array.isArray(xs) || !xs.length || !Array.isArray(ys) || !ys.length) {
    showToast("这次结果没有可导出的轨迹", "warning");
    return;
  }
  const unit = chart.kind === "roll" ? "midi" : chart.unit || "";
  const rows = xs.map((x, index) => `${Number(x).toFixed(3)},${Number(ys[index]).toFixed(3)},${csvCell(unit)}`);
  const csv = `\ufefftime_sec,value,unit\n${rows.join("\n")}`;
  downloadBlob(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
    `voxa-${state.result?.taskId || "trace"}-trace-${Date.now()}.csv`
  );
  showToast("音高轨迹 CSV 已导出", "success");
}

/* ---------------------------------------------------------- song file import */

function decodeSongText(buffer) {
  const bytes = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  if (bytes.length === 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(buffer);
  }
  if (bytes.length === 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(buffer);
  }
  let text = new TextDecoder("utf-8").decode(buffer);
  if (text.includes("\uFFFD")) {
    try {
      const gbk = new TextDecoder("gb18030").decode(buffer);
      if (gbk && !gbk.includes("\uFFFD")) text = gbk;
    } catch {
      // GBK is optional; UTF-8 remains the best fallback.
    }
  }
  return text;
}

function selectedSongTrack() {
  const song = state.song;
  if (!song?.chart?.tracks?.length) return null;
  if (!Number.isInteger(song.trackIndex) || !song.chart.tracks[song.trackIndex]) {
    song.trackIndex = 0;
  }
  return song.chart.tracks[song.trackIndex];
}

function chartEndSec() {
  const track = selectedSongTrack();
  if (!track?.notes?.length) return 0;
  return track.notes.reduce((max, note) => Math.max(max, note.end), 0);
}

function rebuildSongSegment() {
  const song = state.song;
  const fallback = {
    targets: [],
    lines: [],
    noteCount: 0,
    lineCount: 0,
    maxDuration: 0,
  };
  const track = selectedSongTrack();
  if (!track) {
    song.segment = fallback;
    return fallback;
  }
  const startSec = Math.max(0, Number(song.startSec) || 0);
  const durationSec = song.durationSec === 30 ? 30 : 60;
  const windowEnd = startSec + durationSec;
  const lineTextByIndex = new Map();
  for (const line of track.lines || []) lineTextByIndex.set(line.index, line.text);
  const selected = [];
  for (const note of track.notes || []) {
    if (!note || note.end <= startSec || note.start >= windowEnd) continue;
    const shiftedStart = Math.max(0, note.start - startSec);
    const shiftedEnd = Math.min(durationSec, note.end - startSec);
    if (shiftedEnd - shiftedStart < 0.04) continue;
    selected.push({ ...note, shiftedStart, shiftedEnd });
  }
  selected.sort((a, b) => a.shiftedStart - b.shiftedStart || a.midi - b.midi);
  const groups = new Map();
  for (const note of selected) {
    const originalIndex = Number.isInteger(note.lineIndex) ? note.lineIndex : 0;
    if (!groups.has(originalIndex)) {
      groups.set(originalIndex, {
        text: lineTextByIndex.get(originalIndex) || "",
        notes: [],
      });
    }
    groups.get(originalIndex).notes.push(note);
  }
  const orderedGroups = [...groups.entries()]
    .map(([originalIndex, group]) => ({
      originalIndex,
      text: group.text,
      notes: group.notes.sort((a, b) => a.shiftedStart - b.shiftedStart || a.midi - b.midi),
    }))
    .sort((a, b) => a.notes[0].shiftedStart - b.notes[0].shiftedStart);
  const targets = [];
  const lines = [];
  orderedGroups.forEach((group, newIndex) => {
    const fallbackText =
      group.notes.map((note) => note.text || "").join("").trim() || `第 ${newIndex + 1} 句`;
    const lineText = group.text || fallbackText;
    group.notes.forEach((note) => {
      targets.push({
        start: Number(note.shiftedStart.toFixed(3)),
        end: Number(note.shiftedEnd.toFixed(3)),
        midi: Math.round(note.midi),
        text: note.text || "",
        lineIndex: newIndex,
        lineText,
      });
    });
    lines.push({
      index: newIndex,
      text: lineText,
      start: Number(group.notes[0].shiftedStart.toFixed(3)),
      end: Number(group.notes[group.notes.length - 1].shiftedEnd.toFixed(3)),
      noteCount: group.notes.length,
    });
  });
  targets.sort((a, b) => a.start - b.start || a.midi - b.midi);
  const lastEnd = targets.reduce((max, note) => Math.max(max, note.end), 0);
  const audioRemain = song.audioDuration ? Math.max(0, song.audioDuration - startSec) : null;
  let maxDuration = targets.length ? Math.min(durationSec, Math.max(1, lastEnd + 1.0)) : 0;
  if (audioRemain !== null) maxDuration = Math.min(maxDuration, audioRemain);
  song.segment = {
    targets,
    lines,
    noteCount: targets.length,
    lineCount: lines.length,
    maxDuration: Math.max(0, Number(maxDuration.toFixed(3))),
    startSec,
    durationSec,
  };
  return song.segment;
}

function chooseBestSongTrack(chart) {
  if (!chart?.tracks?.length) return 0;
  let bestIndex = 0;
  let bestCount = -1;
  chart.tracks.forEach((track, index) => {
    if (track.noteCount > bestCount) {
      bestCount = track.noteCount;
      bestIndex = index;
    }
  });
  return bestIndex;
}

async function handleSongNotesFile(file) {
  if (!file || state.routeKind !== "song" || state.phase !== "prep") return;
  const token = ++state.songParseToken;
  state.song.noteLoading = true;
  state.song.importError = null;
  renderSongStage();
  try {
    const buffer = await file.arrayBuffer();
    if (token !== state.songParseToken) return;
    const name = file.name || "notes";
    const lower = name.toLowerCase();
    let chart;
    if (lower.endsWith(".mid") || lower.endsWith(".midi") || file.type === "audio/midi") {
      chart = parseMidi(buffer, name);
    } else {
      chart = parseUltraStar(decodeSongText(buffer), name);
    }
    if (!chart.tracks || !chart.tracks.length) {
      throw new Error("这份文件里没有可用的演唱音符。");
    }
    if (token !== state.songParseToken) return;
    state.song.chart = chart;
    state.song.tracks = chart.tracks;
    state.song.trackIndex = chooseBestSongTrack(chart);
    state.song.noteFileName = file.name || "";
    state.song.startSec = 0;
    state.song.noteLoading = false;
    state.song.importError = null;
    const segment = rebuildSongSegment();
    if (state.routeKind === "song") renderSongStage();
    showToast(`已读取 ${segment.noteCount} 个目标音 · ${segment.lineCount} 句`, "success");
  } catch (error) {
    if (token !== state.songParseToken) return;
    state.song.noteLoading = false;
    state.song.importError = error?.message || "这份音符文件无法解析。";
    if (state.routeKind === "song") renderSongStage();
    showToast("音符文件没有读成功", "warning");
  }
}

async function handleSongAudioFile(file) {
  if (!file || state.routeKind !== "song" || state.phase !== "prep") return;
  const token = ++state.songAudioToken;
  state.song.audioLoading = true;
  state.song.importError = null;
  state.song.audioFileName = file.name || "";
  state.song.audioDuration = 0;
  state.tones.stop();
  state.tones.clearClip();
  renderSongStage();
  try {
    const buffer = await file.arrayBuffer();
    if (token !== state.songAudioToken) return;
    const duration = await state.tones.loadClip(buffer);
    if (token !== state.songAudioToken) return;
    state.song.audioDuration = Number(duration) || 0;
    state.song.audioLoading = false;
    state.song.importError = null;
    rebuildSongSegment();
    if (state.routeKind === "song") renderSongStage();
    showToast(`伴奏已载入 · ${Math.round(state.song.audioDuration)} 秒`, "success");
  } catch (error) {
    if (token !== state.songAudioToken) return;
    state.song.audioLoading = false;
    state.song.audioDuration = 0;
    state.song.importError =
      "这段音频无法解码。请换一个标准 mp3 / wav / m4a / ogg 文件，并确认它能正常播放。";
    state.tones.clearClip();
    if (state.routeKind === "song") renderSongStage();
    showToast("伴奏音频没有读成功", "warning");
  }
}

function handleSongTrackChange(value) {
  const index = Number(value);
  if (!Number.isInteger(index) || !state.song.tracks[index]) return;
  state.song.trackIndex = index;
  state.tones.stopClip();
  rebuildSongSegment();
  renderSongStage();
}

function handleSongOffsetChange(value) {
  const song = state.song;
  let next = Number(value);
  if (!Number.isFinite(next)) next = 0;
  next = Math.max(0, next);
  const limit = Math.max(chartEndSec(), song.audioDuration || 0);
  if (limit > 0) next = Math.min(next, Math.max(0, limit - 1));
  song.startSec = Number(next.toFixed(2));
  state.tones.stopClip();
  rebuildSongSegment();
  renderSongStage();
}

function handleSongDurationChange(value) {
  const duration = Number(value) === 30 ? 30 : 60;
  state.song.durationSec = duration;
  state.tones.stopClip();
  rebuildSongSegment();
  renderSongStage();
}

function previewSongAudio() {
  if (state.routeKind !== "song" || state.phase !== "prep") return;
  if (!state.song.audioDuration || !state.tones.hasClip()) {
    showToast("还没有载入伴奏音频", "warning");
    return;
  }
  const offset = Math.max(0, state.song.startSec);
  if (offset >= state.song.audioDuration - 0.1) {
    showToast("片段起点已经超过伴奏末尾", "warning");
    return;
  }
  const duration = Math.min(8, Math.max(0, state.song.audioDuration - offset));
  state.tones.stop();
  state.tones.playClip({ offset, duration });
  showToast("正在试听当前片段的开头 8 秒", "info");
}

function stopSongPreview() {
  state.tones.stopClip();
}

function micErrorCopy(error) {
  const code = error?.code || "MIC_ERROR";
  if (code === "PERMISSION_DENIED") {
    return {
      code,
      title: "麦克风权限被拒绝",
      message: error.message,
      tips: [
        "点击地址栏左侧的锁形图标，把“麦克风”改为“允许”",
        "改好后刷新页面，再点一次“开始训练”",
        "也可以先查看示例报告，了解整个流程",
      ],
    };
  }
  if (code === "UNSUPPORTED") {
    return {
      code,
      title: "当前环境无法录音",
      message: error.message,
      tips: [
        "使用新版 Chrome 或 Edge 浏览器",
        "通过本机 http://127.0.0.1 地址打开（例如 start.bat）",
        "不要直接双击 index.html",
      ],
    };
  }
  if (code === "MIC_BUSY" || code === "NO_DEVICE" || code === "MIC_CONSTRAINT") {
    return {
      code,
      title: "麦克风暂时不可用",
      message: error.message,
      tips: [
        "确认麦克风已经插好并被系统识别",
        "关闭正在占用麦克风的会议或录音软件",
        "在浏览器地址栏的网站设置里选择正确的输入设备",
      ],
    };
  }
  return {
    code,
    title: "麦克风没有准备好",
    message: error?.message || "请检查浏览器权限与麦克风设备后重试。",
    tips: ["刷新页面后再试一次", "确认浏览器已获得麦克风权限", "换一个输入设备试试"],
  };
}

function analysisErrorCopy(error) {
  const code = error?.code || "ANALYSIS_FAILED";
  if (code === "NO_AUDIO") {
    return {
      code,
      title: "没有录到足够的声音",
      message: error.message || "请靠近麦克风，用正常音量再试一次。",
      tips: [
        "离麦克风约一拳距离，不要对着麦克风侧面",
        "倒计时结束、看到“录音中”时立刻开始发声",
        "检查系统输入设备与麦克风音量是否静音",
      ],
    };
  }
  if (code === "NO_VOICE" || code === "NO_VOICE_DETECTED") {
    return {
      code,
      title: "没有听到清晰的嗓音",
      message: error.message || "请用“啊——”或“嗯——”持续发声。",
      tips: [
        "用“啊——”或“嗯——”唱出音高，不要只用气声",
        "靠近麦克风一些，但不要贴着它",
        "如果戴了耳机，确认系统输入设备选的是麦克风而不是耳机麦",
      ],
    };
  }
  return {
    code,
    title: "分析时出了一点问题",
    message: error?.message || "请再录一次试试。",
    tips: ["再录一次，看看是否能得到结果", "刷新页面后重试", "也可以先查看示例报告"],
  };
}

async function startRecordingFlow() {
  if (state.routeKind !== "train" || state.phase !== "prep") return;
  const task = currentTask();
  if (!task) return;
  const token = ++state.flowToken;
  state.error = null;
  state.result = null;
  state.demo = false;
  state.resultSavedAt = null;
  state.tones.unlock();
  state.tones.stop();
  setLeaveGuard(true);
  state.phase = "preparing";
  renderTrainStage();

  try {
    await state.mic.ensureReady();
  } catch (error) {
    if (token !== state.flowToken) {
      state.mic.dispose();
      return;
    }
    state.mic.dispose();
    state.error = micErrorCopy(error);
    if (error?.code === "PERMISSION_DENIED") state.permission = "denied";
    state.phase = "error";
    setLeaveGuard(false);
    renderTrainStage();
    return;
  }
  if (token !== state.flowToken) {
    state.mic.dispose();
    return;
  }
  state.permission = "granted";
  state.phase = "countdown";
  state.countdown = 3;
  renderTrainStage();

  for (let count = 3; count >= 1; count--) {
    if (token !== state.flowToken) {
      state.mic.dispose();
      return;
    }
    state.countdown = count;
    const number = document.getElementById("countdown-number");
    if (number) number.textContent = String(count);
    state.tones.tick(count === 1);
    await sleep(1000);
    if (token !== state.flowToken) {
      state.mic.dispose();
      return;
    }
  }

  state.phase = "recording";
  state.recordingStart = performance.now();
  state.liveBuffer = null;
  state.livePitch = null;
  state.mic.onChunk = task.id === "pitch" ? handleLiveChunk : null;
  state.mic.start();
  renderTrainStage();
}

async function stopRecording(reason = "manual") {
  if (state.phase !== "recording") return;
  const task = currentTask();
  if (!task) return;
  const token = state.flowToken;
  cancelAnimationFrame(state.raf);
  state.raf = 0;
  state.mic.onChunk = null;
  const recording = state.mic.stop();
  state.mic.dispose();
  state.tones.stop();
  if (state.referenceTimer) {
    clearTimeout(state.referenceTimer);
    state.referenceTimer = null;
  }
  state.error = null;
  state.result = null;
  state.demo = false;
  state.analysis = { ratio: 0.03, label: "录音完成，正在准备分析…" };
  state.phase = "analyzing";

  if (recording.samples.length < recording.sampleRate * 0.25) {
    state.phase = "error";
    state.error = {
      code: "NO_AUDIO",
      title: "录音太短了",
      message: "还没有录到足够的有效声音，请再完整做一次练习。",
      tips: ["看到“录音中”后立刻开始发声", "保持到至少 1 秒再结束", "检查麦克风权限与输入设备"],
    };
    setLeaveGuard(false);
    renderTrainStage();
    return;
  }
  makeTake(recording, {
    label: `${task.name} · 本次录音`,
    fileName: `voxa-${task.id}-${Date.now()}.wav`,
  });
  renderTrainStage();

  try {
    const result = await analyzeRecording(
      recording,
      task.id,
      state.pitchTarget,
      (progress) => {
        if (token !== state.flowToken || state.phase !== "analyzing") return;
        state.analysis = { ratio: progress.ratio, label: progress.label };
        updateAnalysisProgress(progress);
      }
    );
    if (token !== state.flowToken || state.phase !== "analyzing") return;
    state.phase = "result";
    state.result = result;
    state.demo = false;
    state.error = null;
    const saved = saveSession(result);
    state.sessions = loadSessions();
    state.resultSavedAt = saved ? saved.savedAt : null;
    setLeaveGuard(false);
    showReport(result, task, {
      demo: false,
      savedAt: state.resultSavedAt,
      back: { action: "retrain", taskId: task.id, label: "返回练习准备" },
      take: state.take,
    });
    setActiveNav("home");
    if (saved) showToast("已保存到声音档案", "success");
    else showToast("浏览器存储不可用，本次结果未能保存", "warning");
  } catch (error) {
    if (token !== state.flowToken || error?.code === "CANCELLED") return;
    state.phase = "error";
    state.error = analysisErrorCopy(error);
    setLeaveGuard(false);
    renderTrainStage();
  }
}

function updateAnalysisProgress(progress) {
  const bar = document.getElementById("analysis-bar");
  const label = document.getElementById("analysis-label");
  const percent = document.getElementById("analysis-percent");
  if (bar) bar.style.width = `${Math.round(clamp(progress.ratio) * 100)}%`;
  if (label) label.textContent = progress.label;
  if (percent) percent.textContent = `${Math.round(clamp(progress.ratio) * 100)}%`;
}

/* ------------------------------------------------------------ live visuals */

function setupRecordingVisuals(task) {
  const canvas = document.getElementById("live-canvas");
  if (!canvas) return;
  const context = canvas.getContext("2d");
  if (!context) return;
  const token = state.flowToken;
  const taskDefinition = task;
  state.raf = requestAnimationFrame(function frame() {
    if (token !== state.flowToken || state.phase !== "recording") return;
    const elapsed = Math.max(0, (performance.now() - state.recordingStart) / 1000);
    updateRecordingDom(taskDefinition, elapsed);
    drawLiveCanvas(canvas, context, taskDefinition);
    if (elapsed >= taskDefinition.maxSeconds) {
      stopRecording("auto");
      return;
    }
    state.raf = requestAnimationFrame(frame);
  });
}

function updateRecordingDom(task, elapsed) {
  const time = document.getElementById("rec-time");
  if (time) time.textContent = elapsed.toFixed(1);
  if (task.stopMode !== "auto") return;
  const fill = document.getElementById("rec-progress-fill");
  const left = document.getElementById("rec-progress-left");
  const status = document.getElementById("rec-progress-status");
  const progress = clamp(elapsed / task.targetSeconds, 0, 1);
  if (fill) fill.style.width = `${(progress * 100).toFixed(1)}%`;
  if (left) left.textContent = `${elapsed.toFixed(1)} 秒`;
  if (status) {
    if (elapsed >= task.targetSeconds) {
      status.textContent = "目标已达成，可以继续挑战";
      status.classList.add("is-ready");
    } else {
      status.classList.remove("is-ready");
      status.textContent =
        task.id === "breath"
          ? "保持均匀送气"
          : task.id === "closure"
            ? "音高与音量保持住"
            : "盯住目标音高";
    }
  }
}

function drawLiveCanvas(canvas, context, task) {
  const box = canvas.getBoundingClientRect();
  if (box.width < 4 || box.height < 4) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const width = Math.max(1, Math.floor(box.width * dpr));
  const height = Math.max(1, Math.floor(box.height * dpr));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  const w = box.width;
  const h = box.height;
  const rgb = task.accentRgb;
  context.clearRect(0, 0, w, h);

  const waveform = state.mic.getWaveform();
  const spectrum = state.mic.getSpectrum();
  const bars = 52;
  const barWidth = w / bars;
  for (let i = 0; i < bars; i++) {
    const ratio = i / (bars - 1);
    const bin = Math.min(
      spectrum.length - 1,
      Math.floor(Math.pow(ratio, 2.0) * spectrum.length * 0.5)
    );
    const value = (spectrum[bin] || 0) / 255;
    const barHeight = value * h * 0.42;
    context.fillStyle = `rgba(${rgb}, ${(0.06 + value * 0.18).toFixed(3)})`;
    context.fillRect(i * barWidth + barWidth * 0.2, h - barHeight - 2, Math.max(1, barWidth * 0.6), barHeight);
  }

  context.strokeStyle = "rgba(255,255,255,0.075)";
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(0, h / 2);
  context.lineTo(w, h / 2);
  context.stroke();

  if (waveform.length > 1) {
    let peak = 0;
    for (let i = 0; i < waveform.length; i++) peak = Math.max(peak, Math.abs(waveform[i]));
    const points = 150;
    const step = waveform.length / points;
    const scale = h * 0.36;
    const upper = [];
    const lower = [];
    for (let i = 0; i < points; i++) {
      const start = Math.floor(i * step);
      const end = Math.min(waveform.length, Math.max(start + 1, Math.floor((i + 1) * step)));
      let maxValue = -Infinity;
      let minValue = Infinity;
      for (let j = start; j < end; j++) {
        maxValue = Math.max(maxValue, waveform[j]);
        minValue = Math.min(minValue, waveform[j]);
      }
      const x = (i / (points - 1)) * w;
      upper.push([x, h / 2 - clamp(maxValue * 3.1, -1, 1) * scale]);
      lower.push([x, h / 2 - clamp(minValue * 3.1, -1, 1) * scale]);
    }
    const smooth = (line) =>
      line.map((point, index) => {
        const previous = line[Math.max(0, index - 1)];
        const next = line[Math.min(line.length - 1, index + 1)];
        return [point[0], (previous[1] + point[1] * 2 + next[1]) / 4];
      });
    const smoothUpper = smooth(upper);
    const smoothLower = smooth(lower);

    context.beginPath();
    smoothUpper.forEach(([x, y], index) => {
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    for (let i = smoothLower.length - 1; i >= 0; i--) {
      context.lineTo(smoothLower[i][0], smoothLower[i][1]);
    }
    context.closePath();
    context.fillStyle = `rgba(${rgb}, 0.12)`;
    context.fill();

    context.strokeStyle = `rgba(${rgb}, 0.92)`;
    context.lineWidth = 1.8;
    context.lineJoin = "round";
    context.lineCap = "round";
    context.shadowColor = `rgba(${rgb}, 0.55)`;
    context.shadowBlur = 14;
    for (const line of [smoothUpper, smoothLower]) {
      context.beginPath();
      line.forEach(([x, y], index) => {
        if (index === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      });
      context.stroke();
    }
    context.shadowBlur = 0;

    const db = 20 * Math.log10(Math.max(peak, 1e-4));
    const level = clamp((db + 58) / 42, 0, 1);
    const levelFill = document.getElementById("level-fill");
    if (levelFill) levelFill.style.width = `${(level * 100).toFixed(1)}%`;
  }
}

function handleLiveChunk(chunk) {
  if (state.phase !== "recording" || state.taskId !== "pitch") return;
  const task = currentTask();
  if (!task) return;
  const sampleRate = state.mic.sampleRate;
  const factor = Math.max(1, Math.round(sampleRate / 12000));
  const down = decimateAverage(chunk, factor);
  const previous = state.liveBuffer || new Float32Array(0);
  const merged = new Float32Array(previous.length + down.length);
  merged.set(previous);
  merged.set(down, previous.length);
  state.liveBuffer = merged.length > 1024 ? merged.slice(merged.length - 1024) : merged;
  if (state.liveBuffer.length < 640) return;

  const target = NOTE_MAP[state.pitchTarget] || NOTE_MAP.C4;
  const pitch = detectPitch(state.liveBuffer, sampleRate / factor);
  const noteEl = document.getElementById("live-pitch-note");
  const centsEl = document.getElementById("live-pitch-cents");
  const needle = document.getElementById("pitch-needle");
  const pitchLive = document.getElementById("pitch-live");
  if (!noteEl || !centsEl || !needle || !pitchLive) return;
  if (!pitch) {
    state.livePitch = null;
    pitchLive.dataset.tone = "idle";
    noteEl.textContent = "—";
    centsEl.textContent = "等待发声";
    needle.style.left = "50%";
    return;
  }
  state.livePitch = pitch;
  const cents = 1200 * Math.log2(pitch.hz / target.hz);
  const absCents = Math.abs(cents);
  const tone = absCents <= 20 ? "good" : absCents <= 50 ? "near" : "off";
  pitchLive.dataset.tone = tone;
  noteEl.textContent = nearestNoteName(pitch.hz);
  centsEl.textContent =
    Math.abs(cents) < 2 ? "正好" : `${cents > 0 ? "+" : "−"}${Math.round(absCents)} 音分`;
  needle.style.left = `${clamp(50 + clamp(cents, -100, 100) / 2, 0, 100).toFixed(1)}%`;
}

/* --------------------------------------------------------- practice lab / song */

function startCurrentFlow() {
  if (state.routeKind === "train") return startRecordingFlow();
  if (state.routeKind === "lab") return startLabFlow();
  if (state.routeKind === "song") return startSongFlow();
  return undefined;
}

function stopCurrentFlow(reason = "manual") {
  if (state.routeKind === "train") return stopRecording(reason);
  if (state.routeKind === "lab") return stopLabFlow(reason);
  if (state.routeKind === "song") return stopSongFlow(reason);
  return undefined;
}

function flowForLab(mode) {
  if (mode === "ear") {
    if (!Array.isArray(state.lab.earPattern) || !state.lab.earPattern.length) {
      regenerateEarPattern();
    }
    const targets = state.lab.earPattern;
    return {
      kind: "lab",
      mode,
      taskId: "lab-ear",
      targets,
      maxDuration: labMaxDuration("ear", targets),
      label: "旋律模唱",
    };
  }
  const targets = mode === "range" ? [] : targetNotesForLabMode(mode, noteIdToMidi(state.labRoot), {});
  const task = PRACTICE_TASKS[LAB_MODES[mode]?.taskId] || PRACTICE_TASKS["lab-scale"];
  return {
    kind: "lab",
    mode,
    taskId: task.id,
    targets,
    maxDuration: labMaxDuration(mode, targets),
    label: task.name,
  };
}

function songMetaForFlow() {
  const song = state.song;
  const chart = song.chart;
  const track = selectedSongTrack();
  return {
    title: chart?.title || song.noteFileName || "未命名歌曲",
    artist: chart?.artist || "",
    source: chart?.source || "",
    fileName: song.noteFileName || "",
    trackName: track?.name || "",
    segmentStartSec: song.startSec,
    durationSec: song.durationSec,
    audioFileName: song.audioFileName || "",
  };
}

async function runPracticeCountdown(token, renderStage) {
  state.phase = "countdown";
  state.countdown = 3;
  renderStage();
  for (let count = 3; count >= 1; count--) {
    if (token !== state.flowToken) return false;
    state.countdown = count;
    const number = document.getElementById("countdown-number");
    if (number) number.textContent = String(count);
    state.tones.tick(count === 1);
    await sleep(1000);
    if (token !== state.flowToken) return false;
  }
  return true;
}

async function startLabFlow() {
  if (state.routeKind !== "lab" || state.phase !== "prep") return;
  const tab = state.lab.tab === "ear" ? "ear" : "pitch";
  if (tab === "ear" && state.lab.earMode !== "singback") return;
  const mode = tab === "ear" ? "ear" : state.lab.pitchMode;
  if (tab !== "ear" && !LAB_MODES[mode]) return;
  const flow = flowForLab(mode);
  state.flow = flow;
  const token = ++state.flowToken;
  state.error = null;
  state.result = null;
  state.demo = false;
  state.resultSavedAt = null;
  state.tones.unlock();
  state.tones.stop();
  state.tones.stopClip();
  setLeaveGuard(true);
  state.phase = "preparing";
  renderLabStage();

  try {
    await state.mic.ensureReady();
  } catch (error) {
    if (token !== state.flowToken) {
      state.mic.dispose();
      return;
    }
    state.mic.dispose();
    state.error = micErrorCopy(error);
    if (error?.code === "PERMISSION_DENIED") state.permission = "denied";
    state.phase = "error";
    setLeaveGuard(false);
    renderLabStage();
    return;
  }
  if (token !== state.flowToken) {
    state.mic.dispose();
    return;
  }
  state.permission = "granted";
  const ready = await runPracticeCountdown(token, renderLabStage);
  if (!ready) return;
  state.phase = "recording";
  state.recordingStart = performance.now();
  state.liveBuffer = null;
  state.livePitch = null;
  state.practiceLivePoints = [];
  state.mic.onChunk = handlePracticeLiveChunk;
  state.mic.start();
  renderLabStage();
}

async function startSongFlow() {
  if (state.routeKind !== "song" || state.phase !== "prep") return;
  if (state.song.noteLoading || state.song.audioLoading) {
    showToast("文件还在读取中，请稍等", "warning");
    return;
  }
  const segment = state.song.segment;
  if (!segment?.targets?.length || segment.maxDuration <= 0.2) {
    showToast("这个片段里没有可跟唱的目标音", "warning");
    return;
  }
  if (state.song.audioDuration && state.song.startSec >= state.song.audioDuration - 0.1) {
    showToast("片段起点已经超过伴奏末尾", "warning");
    return;
  }
  const flow = {
    kind: "song",
    mode: "song",
    taskId: "song",
    targets: segment.targets,
    lines: segment.lines,
    maxDuration: segment.maxDuration,
    label: state.song.chart?.title || state.song.noteFileName || "歌曲跟练",
    startSec: state.song.startSec,
    audio: state.song.audioDuration > 0,
    songMeta: songMetaForFlow(),
  };
  state.flow = flow;
  const token = ++state.flowToken;
  state.error = null;
  state.result = null;
  state.demo = false;
  state.resultSavedAt = null;
  state.tones.unlock();
  state.tones.stop();
  state.tones.stopClip();
  setLeaveGuard(true);
  state.phase = "preparing";
  renderSongStage();

  try {
    await state.mic.ensureReady();
  } catch (error) {
    if (token !== state.flowToken) {
      state.mic.dispose();
      return;
    }
    state.mic.dispose();
    state.error = micErrorCopy(error);
    if (error?.code === "PERMISSION_DENIED") state.permission = "denied";
    state.phase = "error";
    setLeaveGuard(false);
    renderSongStage();
    return;
  }
  if (token !== state.flowToken) {
    state.mic.dispose();
    return;
  }
  state.permission = "granted";
  const ready = await runPracticeCountdown(token, renderSongStage);
  if (!ready) return;
  state.phase = "recording";
  state.recordingStart = performance.now();
  state.liveBuffer = null;
  state.livePitch = null;
  state.practiceLivePoints = [];
  state.mic.onChunk = handlePracticeLiveChunk;
  state.mic.start();
  if (flow.audio) {
    try {
      state.tones.playClip({
        offset: flow.startSec || 0,
        duration: flow.maxDuration,
      });
    } catch {
      showToast("伴奏暂时无法播放，本次先按音符轨道清唱", "warning");
    }
  }
  renderSongStage();
}

async function finishPracticeRecording(recording, flow, token, kind) {
  if (token !== state.flowToken) return;
  if (recording.samples.length < recording.sampleRate * 0.25) {
    state.phase = "error";
    state.error = {
      code: "NO_AUDIO",
      title: "录音太短了",
      message: "还没有录到足够的有效声音，请再完整做一次练习。",
      tips: ["看到“录音中”后立刻开始发声", "保持至少 1 秒再结束", "检查麦克风权限与输入设备"],
    };
    setLeaveGuard(false);
    if (kind === "song") renderSongStage();
    else renderLabStage();
    return;
  }
  const isSong = kind === "song";
  const task = PRACTICE_TASKS[flow.taskId] || PRACTICE_TASKS.song;
  makeTake(recording, {
    label: isSong ? `${flow.label} · 跟唱录音` : `${task?.name || "练习"} · 本次录音`,
    fileName: `voxa-${flow.taskId || "practice"}-${Date.now()}.wav`,
  });
  state.result = null;
  state.demo = false;
  state.error = null;
  state.analysis = { ratio: 0.03, label: "录音完成，正在准备分析…" };
  state.phase = "analyzing";
  if (isSong) renderSongStage();
  else renderLabStage();

  const onProgress = (progress) => {
    if (token !== state.flowToken || state.phase !== "analyzing") return;
    state.analysis = { ratio: progress.ratio, label: progress.label };
    updateAnalysisProgress(progress);
  };
  try {
    let result;
    if (kind === "song") {
      result = await analyzePracticeRecording(
        {
          kind: "sequence",
          purpose: "song",
          taskId: "song",
          notes: flow.targets,
          songMeta: flow.songMeta,
          options: { octaveEquivalent: true, includeVoiceQuality: true, hopSec: 0.02 },
        },
        recording,
        onProgress
      );
    } else if (flow.mode === "vibrato") {
      const target = flow.targets[0];
      result = await analyzePracticeRecording(
        {
          kind: "vibrato",
          taskId: "lab-vibrato",
          targetMidi: target.midi,
          start: target.start + 0.3,
          end: Math.max(target.start + 1.5, target.end - 0.15),
          options: { includeVoiceQuality: true },
        },
        recording,
        onProgress
      );
    } else if (flow.mode === "range") {
      result = await analyzePracticeRecording(
        {
          kind: "range",
          taskId: "lab-range",
        },
        recording,
        onProgress
      );
      result.taskId = "lab-range";
    } else {
      result = await analyzePracticeRecording(
        {
          kind: "sequence",
          purpose: "lab",
          taskId: flow.taskId,
          notes: flow.targets,
          options: { octaveEquivalent: true, includeVoiceQuality: false },
        },
        recording,
        onProgress
      );
    }
    if (token !== state.flowToken || state.phase !== "analyzing") return;
    state.phase = "result";
    state.result = result;
    state.demo = false;
    state.error = null;
    state.resultSavedAt = null;
    setLeaveGuard(false);
    if (kind === "song") renderSongStage();
    else renderLabStage();
  } catch (error) {
    if (token !== state.flowToken || error?.code === "CANCELLED") return;
    state.phase = "error";
    state.error = analysisErrorCopy(error);
    setLeaveGuard(false);
    if (kind === "song") renderSongStage();
    else renderLabStage();
  }
}

async function stopLabFlow(reason = "manual") {
  if (state.phase !== "recording" || !state.flow) return;
  const token = state.flowToken;
  const flow = state.flow;
  cancelAnimationFrame(state.raf);
  state.raf = 0;
  state.mic.onChunk = null;
  const recording = state.mic.stop();
  state.mic.dispose();
  state.tones.stop();
  state.tones.stopClip();
  await finishPracticeRecording(recording, flow, token, "lab");
}

async function stopSongFlow(reason = "manual") {
  if (state.phase !== "recording" || !state.flow) return;
  const token = state.flowToken;
  const flow = state.flow;
  cancelAnimationFrame(state.raf);
  state.raf = 0;
  state.mic.onChunk = null;
  const recording = state.mic.stop();
  state.mic.dispose();
  state.tones.stop();
  state.tones.stopClip();
  await finishPracticeRecording(recording, flow, token, "song");
}

function analyzePracticeRecording(payload, recording, onProgress) {
  return new Promise((resolve, reject) => {
    let worker;
    try {
      worker = getWorker();
    } catch (error) {
      reject(error);
      return;
    }
    const id = ++state.analysisSeq;
    state.pending.set(id, { resolve, reject, onProgress });
    try {
      worker.postMessage(
        {
          type: "analyze-practice",
          id,
          samples: recording.samples,
          sampleRate: recording.sampleRate,
          ...payload,
        },
        [recording.samples.buffer]
      );
      state.liveBuffer = null;
      state.livePitch = null;
    } catch (error) {
      state.pending.delete(id);
      reject(error);
    }
  });
}

function renderLabStage() {
  if (state.routeKind !== "lab") return;
  if (state.phase === "result" && state.result) {
    setActiveNav("lab");
    if (state.result.kind === "range") {
      view.innerHTML = labRangeView(state.result, { take: state.take });
      document.title = "音域滑梯 · VOXA";
      scrollTopNow();
    } else {
      const task = PRACTICE_TASKS[state.result.taskId] || PRACTICE_TASKS["lab-scale"];
      showReport(state.result, task, {
        demo: false,
        savedAt: null,
        back: { action: "retrain", taskId: state.result.taskId, label: "返回练习准备" },
        take: state.take,
      });
    }
    return;
  }
  ensureLabViewState();
  view.innerHTML = labView(state);
  setActiveNav("lab");
  document.title = "进阶练习 · VOXA";
  if (state.phase === "recording") setupPracticeVisuals();
}

function renderSongStage() {
  if (state.routeKind !== "song") return;
  if (state.phase === "result" && state.result) {
    setActiveNav("songs");
    showReport(state.result, PRACTICE_TASKS.song, {
      demo: false,
      savedAt: null,
      back: { action: "retrain", taskId: "song", label: "返回练习准备" },
      take: state.take,
    });
    return;
  }
  view.innerHTML = songView(state);
  setActiveNav("songs");
  document.title = "歌曲跟练 · VOXA";
  if (state.phase === "recording") setupPracticeVisuals();
}

function handlePracticeLiveChunk(chunk) {
  if (state.phase !== "recording" || !state.flow) return;
  const sampleRate = state.mic.sampleRate;
  const factor = Math.max(1, Math.round(sampleRate / 12000));
  const down = decimateAverage(chunk, factor);
  const previous = state.liveBuffer || new Float32Array(0);
  const merged = new Float32Array(previous.length + down.length);
  merged.set(previous);
  merged.set(down, previous.length);
  state.liveBuffer = merged.length > 1024 ? merged.slice(merged.length - 1024) : merged;
  if (state.liveBuffer.length < 640) return;
  const pitch = detectPitch(state.liveBuffer, sampleRate / factor);
  state.livePitch = pitch || null;
  if (!pitch) return;
  const t = Math.max(0, (performance.now() - state.recordingStart) / 1000);
  state.practiceLivePoints.push({ t, hz: pitch.hz });
  if (state.practiceLivePoints.length > 1600) {
    state.practiceLivePoints.splice(0, state.practiceLivePoints.length - 1600);
  }
}

function activeTargetNote(elapsed) {
  const targets = state.flow?.targets || [];
  for (const note of targets) {
    if (elapsed >= note.start && elapsed <= note.end) return note;
  }
  return null;
}

function upcomingTargetNote(elapsed, horizon = 1.15) {
  const targets = state.flow?.targets || [];
  let best = null;
  for (const note of targets) {
    if (note.start > elapsed && note.start - elapsed <= horizon) {
      if (!best || note.start < best.start) best = note;
    }
  }
  return best;
}

function activeLineFor(elapsed, lines = []) {
  for (const line of lines) {
    if (elapsed >= line.start && elapsed <= line.end) return line;
    if (line.start > elapsed) return line;
  }
  return null;
}

function targetCaption(note) {
  if (!note) return "";
  const name = midiToName(note.midi);
  return note.text ? `${name} · ${note.text}` : name;
}

function updatePracticeRecordingDom(elapsed) {
  const flow = state.flow;
  if (!flow) return;
  const time = document.getElementById("practice-time");
  if (time) time.textContent = elapsed.toFixed(1);
  const maxDuration = Math.max(0.1, Number(flow.maxDuration) || 6);
  const fill = document.getElementById("practice-progress-fill");
  if (fill) fill.style.width = `${Math.min(100, (elapsed / maxDuration) * 100).toFixed(1)}%`;
  const left = document.getElementById("practice-progress-left");
  if (left) left.textContent = `${elapsed.toFixed(1)} / ${maxDuration.toFixed(1)} 秒`;

  const isRange = flow.mode === "range";
  const active = activeTargetNote(elapsed);
  const upcoming = active ? null : upcomingTargetNote(elapsed);
  const targetEl = document.getElementById("practice-current-target");
  if (targetEl) {
    if (isRange) targetEl.textContent = "低音 → 高音";
    else if (active) targetEl.textContent = targetCaption(active);
    else if (upcoming) targetEl.textContent = `准备 · ${targetCaption(upcoming)}`;
    else targetEl.textContent = "—";
  }

  const liveNoteEl = document.getElementById("practice-live-note");
  const liveCentsEl = document.getElementById("practice-live-cents");
  const pitch = state.livePitch;
  if (!pitch) {
    if (liveNoteEl) liveNoteEl.textContent = "—";
    if (liveCentsEl) liveCentsEl.textContent = "等待发声";
  } else {
    if (liveNoteEl) liveNoteEl.textContent = nearestNoteName(pitch.hz);
    if (liveCentsEl) {
      if (isRange) {
        liveCentsEl.textContent = `${pitch.hz.toFixed(0)} Hz`;
      } else if (active) {
        const cents = 1200 * Math.log2(pitch.hz / midiToHz(active.midi));
        liveCentsEl.textContent =
          Math.abs(cents) < 2 ? "正好" : `${cents > 0 ? "+" : "−"}${Math.round(Math.abs(cents))} 音分`;
      } else {
        liveCentsEl.textContent = `${pitch.hz.toFixed(0)} Hz`;
      }
    }
  }

  const lineEl = document.getElementById("practice-current-line");
  if (lineEl) {
    const line = activeLineFor(elapsed, flow.lines || []);
    if (!line) {
      if (lineEl.textContent !== "间奏 / 等待下一句…") lineEl.textContent = "间奏 / 等待下一句…";
    } else {
      const prefix = line.start > elapsed ? "下一句：" : "";
      const text = `${prefix}${line.text || "未命名乐句"}`;
      if (lineEl.textContent !== text) lineEl.textContent = text;
    }
  }
}

function practiceAccentRgb(flow) {
  const task = PRACTICE_TASKS[flow?.taskId] || PRACTICE_TASKS.song;
  return task.accentRgb || "255, 158, 122";
}

function drawPracticeLane(canvas, context, elapsed) {
  const flow = state.flow;
  if (!flow) return;
  const box = canvas.getBoundingClientRect();
  if (box.width < 4 || box.height < 4) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const width = Math.max(1, Math.floor(box.width * dpr));
  const height = Math.max(1, Math.floor(box.height * dpr));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  const w = box.width;
  const h = box.height;
  const rgb = practiceAccentRgb(flow);
  const isRange = flow.mode === "range";
  const margin = { left: 34, right: 8, top: 9, bottom: 9 };
  const plotW = Math.max(1, w - margin.left - margin.right);
  const plotH = Math.max(1, h - margin.top - margin.bottom);
  context.clearRect(0, 0, w, h);

  const targets = flow.targets || [];
  const points = state.practiceLivePoints || [];
  const yValues = [];
  for (const note of targets) yValues.push(note.midi);
  if (isRange) {
    for (const point of points) yValues.push(69 + 12 * Math.log2(point.hz / 440));
  }
  if (state.livePitch) {
    yValues.push(69 + 12 * Math.log2(state.livePitch.hz / 440));
  }
  let yMin;
  let yMax;
  if (yValues.length) {
    yMin = Math.floor(Math.min(...yValues) - 1.2);
    yMax = Math.ceil(Math.max(...yValues) + 1.2);
  } else {
    yMin = 57;
    yMax = 69;
  }
  if (yMax - yMin < 10) {
    const mid = (yMax + yMin) / 2;
    yMin = Math.floor(mid - 5);
    yMax = Math.ceil(mid + 5);
  }
  const spanY = Math.max(1, yMax - yMin);
  const xMin = isRange ? 0 : elapsed - 0.85;
  const xMax = isRange ? Math.max(1, Number(flow.maxDuration) || 1) : elapsed + 4.2;
  const spanX = Math.max(0.1, xMax - xMin);
  const px = (value) => margin.left + ((value - xMin) / spanX) * plotW;
  const py = (midi) => margin.top + ((yMax - midi) / spanY) * plotH;

  context.save();
  context.beginPath();
  context.rect(margin.left, margin.top, plotW, plotH);
  context.clip();

  for (let midi = Math.ceil(yMin); midi <= Math.floor(yMax); midi++) {
    const y = py(midi);
    const isC = ((midi % 12) + 12) % 12 === 0;
    context.strokeStyle = isC ? "rgba(255,255,255,0.11)" : "rgba(255,255,255,0.035)";
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(margin.left, y);
    context.lineTo(w - margin.right, y);
    context.stroke();
  }

  for (const note of targets) {
    if (note.end < xMin || note.start > xMax) continue;
    const x1 = px(Math.max(xMin, note.start));
    const x2 = px(Math.min(xMax, note.end));
    const blockW = Math.max(2, x2 - x1);
    const y = py(note.midi);
    const blockH = Math.max(5, Math.abs(py(note.midi - 0.35) - py(note.midi + 0.35)));
    const isActive = elapsed >= note.start && elapsed <= note.end;
    const isPast = elapsed > note.end;
    const alpha = isActive ? 0.62 : isPast ? 0.16 : 0.34;
    context.fillStyle = `rgba(${rgb}, ${alpha})`;
    context.fillRect(x1, y - blockH / 2, blockW, blockH);
    if (isActive) {
      context.strokeStyle = `rgba(${rgb}, 0.95)`;
      context.lineWidth = 1;
      context.strokeRect(x1 + 0.5, y - blockH / 2 + 0.5, Math.max(1, blockW - 1), blockH - 1);
    }
  }

  if (points.length) {
    context.strokeStyle = isRange ? `rgba(${rgb}, 0.95)` : "rgba(244, 251, 255, 0.9)";
    context.lineWidth = 2;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.shadowColor = `rgba(${rgb}, 0.5)`;
    context.shadowBlur = 8;
    let segmentOpen = false;
    let previousTime = -Infinity;
    for (const point of points) {
      if (point.t < xMin - 0.2 || point.t > xMax + 0.2) continue;
      const midi = 69 + 12 * Math.log2(point.hz / 440);
      const x = px(point.t);
      const y = py(midi);
      if (!segmentOpen || point.t - previousTime > 0.24) {
        context.beginPath();
        context.moveTo(x, y);
        segmentOpen = true;
      } else {
        context.lineTo(x, y);
      }
      previousTime = point.t;
    }
    if (segmentOpen) context.stroke();
    context.shadowBlur = 0;
  }

  const playheadX = px(elapsed);
  if (playheadX >= margin.left && playheadX <= w - margin.right) {
    context.strokeStyle = "rgba(255,255,255,0.18)";
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(playheadX, margin.top);
    context.lineTo(playheadX, margin.top + plotH);
    context.stroke();
  }

  context.restore();

  context.save();
  context.font = "10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
  context.textAlign = "right";
  context.textBaseline = "middle";
  for (let midi = Math.ceil(yMin); midi <= Math.floor(yMax); midi++) {
    const isC = ((midi % 12) + 12) % 12 === 0;
    if (!isC) continue;
    const y = py(midi);
    if (y < margin.top || y > margin.top + plotH) continue;
    context.fillStyle = "rgba(223, 235, 244, 0.42)";
    context.fillText(midiToName(midi), margin.left - 6, y);
  }
  context.restore();

  const pitch = state.livePitch;
  if (pitch) {
    const pointTime = (performance.now() - state.recordingStart) / 1000;
    const x = px(pointTime);
    const midi = 69 + 12 * Math.log2(pitch.hz / 440);
    const y = py(midi);
    const active = activeTargetNote(elapsed);
    const cents = active ? 1200 * Math.log2(pitch.hz / midiToHz(active.midi)) : null;
    const onPitch = active && Math.abs(cents) <= 50;
    context.save();
    context.beginPath();
    context.arc(x, y, 4.5, 0, Math.PI * 2);
    context.fillStyle = onPitch ? "#7fdc99" : `rgb(${rgb})`;
    context.shadowColor = onPitch ? "rgba(127,220,153,0.75)" : `rgba(${rgb}, 0.75)`;
    context.shadowBlur = 10;
    context.fill();
    context.restore();
  }
}

function setupPracticeVisuals() {
  const canvas = document.getElementById("practice-canvas");
  if (!canvas) return;
  const context = canvas.getContext("2d");
  if (!context) return;
  cancelAnimationFrame(state.raf);
  const token = state.flowToken;
  state.raf = requestAnimationFrame(function frame() {
    if (token !== state.flowToken || state.phase !== "recording") return;
    const elapsed = Math.max(0, (performance.now() - state.recordingStart) / 1000);
    updatePracticeRecordingDom(elapsed);
    drawPracticeLane(canvas, context, elapsed);
    if (elapsed >= (state.flow?.maxDuration || 6)) {
      stopCurrentFlow("auto");
      return;
    }
    state.raf = requestAnimationFrame(frame);
  });
}

/* ------------------------------------------------------------------- worker */

function getWorker() {
  if (state.worker) return state.worker;
  if (typeof Worker === "undefined") {
    const error = new Error("当前浏览器不支持 Web Worker。请使用新版 Chrome 或 Edge。");
    error.code = "WORKER_UNAVAILABLE";
    throw error;
  }
  const worker = new Worker(new URL("./js/analysis-worker.js", import.meta.url), {
    type: "module",
  });
  worker.onmessage = (event) => {
    const message = event.data || {};
    const pending = state.pending.get(message.id);
    if (!pending) return;
    if (message.type === "progress") {
      pending.onProgress?.(message);
    } else if (message.type === "result") {
      state.pending.delete(message.id);
      pending.resolve(message.result);
    } else if (message.type === "error") {
      state.pending.delete(message.id);
      const error = new Error(message.message || "分析时出了点问题。");
      error.code = message.code || "ANALYSIS_FAILED";
      pending.reject(error);
    }
  };
  worker.onerror = () => {
    for (const pending of state.pending.values()) {
      const error = new Error("分析线程意外停止了，请刷新页面后再试。");
      error.code = "WORKER_ERROR";
      try {
        pending.reject(error);
      } catch {
        // ignore
      }
    }
    state.pending.clear();
    try {
      worker.terminate();
    } catch {
      // ignore
    }
    state.worker = null;
  };
  state.worker = worker;
  return worker;
}

function analyzeRecording(recording, taskId, targetNote, onProgress) {
  return new Promise((resolve, reject) => {
    let worker;
    try {
      worker = getWorker();
    } catch (error) {
      reject(error);
      return;
    }
    const id = ++state.analysisSeq;
    state.pending.set(id, { resolve, reject, onProgress });
    try {
      worker.postMessage(
        {
          type: "analyze",
          id,
          taskId,
          samples: recording.samples,
          sampleRate: recording.sampleRate,
          targetNote,
        },
        [recording.samples.buffer]
      );
      state.liveBuffer = null;
      state.livePitch = null;
    } catch (error) {
      state.pending.delete(id);
      reject(error);
    }
  });
}

/* ------------------------------------------------------------------ routing */

function parseRoute() {
  let raw;
  try {
    raw = decodeURIComponent(location.hash || "");
  } catch {
    raw = location.hash || "";
  }
  raw = raw.replace(/^#\/?/, "");
  const parts = raw.split("/").filter(Boolean);
  if (!parts.length || parts[0] === "home") return { kind: "home" };
  if (parts[0] === "history") return { kind: "history" };
  if (parts[0] === "model") return { kind: "model" };
  if (parts[0] === "lab") return { kind: "lab" };
  if (parts[0] === "songs") return { kind: "song" };
  if (parts[0] === "train" && parts[1] && TASK_MAP[parts[1]]) {
    return { kind: "train", taskId: parts[1] };
  }
  if (parts[0] === "report" && parts[1]) return { kind: "report", id: parts[1] };
  return { kind: "notfound" };
}

function renderRoute({ preserveScroll = false } = {}) {
  cleanupView();
  const route = parseRoute();
  state.sessions = loadSessions();
  state.routeKind = route.kind;
  state.reportId = route.id || null;

  if (route.kind === "home") {
    state.taskId = null;
    state.phase = "prep";
    renderHomePage();
  } else if (route.kind === "history") {
    state.taskId = null;
    state.phase = "prep";
    renderHistoryPage();
  } else if (route.kind === "model") {
    state.taskId = null;
    state.phase = "prep";
    renderModelPage();
  } else if (route.kind === "train") {
    state.taskId = route.taskId;
    state.phase = "prep";
    state.error = null;
    renderTrainStage();
    setActiveNav("home");
    document.title = `${TASK_MAP[route.taskId].name} · VOXA`;
  } else if (route.kind === "lab") {
    state.taskId = null;
    state.phase = "prep";
    state.error = null;
    renderLabStage();
  } else if (route.kind === "song") {
    state.taskId = null;
    state.phase = "prep";
    state.error = null;
    renderSongStage();
  } else if (route.kind === "report") {
    const session = getSession(route.id);
    if (session) {
      const task = TASK_MAP[session.taskId] || TASKS[0];
      state.taskId = session.taskId;
      state.phase = "result";
      state.result = session.result;
      state.demo = false;
      state.resultSavedAt = session.savedAt;
      showReport(session.result, task, {
        demo: false,
        savedAt: session.savedAt,
        back: { href: "#/history", label: "返回声音档案" },
      });
      setActiveNav("history");
    } else {
      state.taskId = null;
      state.phase = "prep";
      view.innerHTML = notFoundView();
      document.title = "找不到页面 · VOXA";
      setActiveNav("");
    }
  } else {
    state.taskId = null;
    state.phase = "prep";
    view.innerHTML = notFoundView();
    document.title = "找不到页面 · VOXA";
    setActiveNav("");
  }

  if (!preserveScroll) scrollTopNow();
  if (view) view.focus({ preventScroll: true });
}

function handleAction(element, event) {
  const action = element.dataset.action;
  switch (action) {
    case "demo":
      openDemo(element.dataset.task);
      break;
    case "start-recording":
      startCurrentFlow();
      break;
    case "stop-recording":
      stopCurrentFlow("manual");
      break;
    case "cancel-flow":
      cancelCurrentFlow();
      break;
    case "reset-prep":
      resetTrainingToPrep();
      break;
    case "retrain":
      retrainTask(element.dataset.task || state.taskId);
      break;
    case "reference-tone":
      playReferenceTone(element.dataset.note);
      break;
    case "lab-tab": {
      const tab = element.dataset.tab === "ear" ? "ear" : "pitch";
      if (state.routeKind === "lab" && state.phase === "prep") {
        state.lab.tab = tab;
        state.tones.stop();
        renderLabStage();
      }
      break;
    }
    case "lab-mode": {
      const mode = element.dataset.mode;
      if (state.routeKind === "lab" && state.phase === "prep" && LAB_MODES[mode]) {
        state.lab.pitchMode = mode;
        state.tones.stop();
        renderLabStage();
      }
      break;
    }
    case "lab-preview":
      playLabPreview();
      break;
    case "ear-mode": {
      const mode = element.dataset.mode;
      if (state.routeKind === "lab" && state.phase === "prep" && EAR_QUESTION_TYPES[mode]) {
        state.lab.earMode = mode;
        state.tones.stop();
        if (mode === "singback") {
          if (!Array.isArray(state.lab.earPattern) || !state.lab.earPattern.length) regenerateEarPattern();
        } else {
          newEarQuestion({ play: false });
        }
        renderLabStage();
      }
      break;
    }
    case "ear-question-play": {
      if (!state.lab.quiz || state.lab.quiz.kind !== state.lab.earMode) {
        newEarQuestion({ play: false });
        renderLabStage();
      }
      playEarQuestion();
      break;
    }
    case "ear-question-next": {
      newEarQuestion({ play: false });
      renderLabStage();
      playEarQuestion();
      break;
    }
    case "ear-answer":
      handleEarAnswer(element.dataset.answer);
      break;
    case "ear-pattern-new":
      regenerateEarPattern();
      state.tones.stop();
      renderLabStage();
      break;
    case "ear-pattern-play":
      playEarPattern();
      break;
    case "song-preview":
      previewSongAudio();
      break;
    case "song-stop-preview":
      stopSongPreview();
      break;
    case "export-json":
      downloadCurrentJson();
      break;
    case "export-csv":
      downloadCurrentNotesCsv();
      break;
    case "export-trace":
      downloadCurrentTraceCsv();
      break;
    case "history-filter":
      if (HISTORY_FILTER_IDS.includes(element.dataset.filter)) {
        state.historyFilter = element.dataset.filter;
        if (state.routeKind === "history") renderHistoryPage({ preserveScroll: true });
      }
      break;
    case "clear-history":
      openConfirmModal({
        title: "清空全部声音档案？",
        message: "这会删除这台设备上保存的所有练习记录，删除后无法恢复。",
        confirmLabel: "清空记录",
        onConfirm: () => {
          clearSessions();
          state.sessions = [];
          state.historyFilter = "all";
          if (state.routeKind === "history") {
            renderHistoryPage();
            showToast("声音档案已清空", "info");
          } else {
            location.hash = "#/history";
          }
        },
      });
      break;
    case "modal-cancel":
      closeModal();
      break;
    case "modal-confirm": {
      const callback = state.modalConfirm;
      closeModal();
      if (typeof callback === "function") callback();
      break;
    }
    default:
      break;
  }
}

document.addEventListener("click", (event) => {
  if (event.defaultPrevented || event.button !== 0) return;
  const called = event.target.closest("[data-action]");
  if (!called) return;
  if (called.disabled) return;
  event.preventDefault();
  handleAction(called, event);
});

document.addEventListener("click", (event) => {
  if (event.defaultPrevented || event.button !== 0) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const anchor = event.target.closest("a[href]");
  if (!anchor) return;
  const href = anchor.getAttribute("href");
  if (!href || !href.startsWith("#/")) return;
  if (href === location.hash) {
    event.preventDefault();
    renderRoute();
  }
});

document.addEventListener("change", (event) => {
  const control = event.target.closest?.("[data-change]");
  if (!control) return;
  const change = control.dataset.change;
  if (change === "pitch-note") {
    if (!(control instanceof HTMLSelectElement)) return;
    const noteId = control.value;
    if (!NOTE_MAP[noteId]) return;
    state.pitchTarget = noteId;
    savePitchTarget(noteId);
    stopReferenceTone();
    const orbTarget = view?.querySelector(".prep-stage .studio-orb .orb-core strong");
    if (orbTarget) orbTarget.textContent = NOTE_MAP[noteId].name;
    const button = view?.querySelector('[data-action="reference-tone"]');
    if (button) button.dataset.note = noteId;
    return;
  }
  if (change === "lab-root") {
    if (state.routeKind !== "lab" || state.phase !== "prep") return;
    const noteId = control.value;
    if (!NOTE_MAP[noteId]) return;
    state.labRoot = noteId;
    saveLabRoot(noteId);
    state.tones.stop();
    renderLabStage();
    return;
  }
  if (change === "song-notes") {
    if (!(control instanceof HTMLInputElement)) return;
    const file = control.files?.[0];
    if (file) handleSongNotesFile(file);
    return;
  }
  if (change === "song-audio") {
    if (!(control instanceof HTMLInputElement)) return;
    const file = control.files?.[0];
    if (file) handleSongAudioFile(file);
    return;
  }
  if (change === "song-track") {
    if (state.routeKind !== "song" || state.phase !== "prep") return;
    handleSongTrackChange(control.value);
    return;
  }
  if (change === "song-offset") {
    if (state.routeKind !== "song" || state.phase !== "prep") return;
    handleSongOffsetChange(control.value);
    return;
  }
  if (change === "song-duration") {
    if (state.routeKind !== "song" || state.phase !== "prep") return;
    handleSongDurationChange(control.value);
  }
});

window.addEventListener("hashchange", () => {
  renderRoute();
});

/* --------------------------------------------------------------------- boot */

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  if (!["http:", "https:"].includes(location.protocol)) return;
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

async function boot() {
  const [permission, meta] = await Promise.all([
    readMicPermission().catch(() => "unknown"),
    fetchModelMeta(),
  ]);
  state.permission = permission;
  state.modelMeta = meta;
  state.sessions = loadSessions();
  app.innerHTML = shellHtml();
  view = document.getElementById("view");
  if (!location.hash || location.hash === "#" || location.hash === "#/") {
    history.replaceState(null, "", "#/home");
  }
  renderRoute();
  registerServiceWorker();
}

boot().catch((error) => {
  console.error(error);
  if (view) {
    view.innerHTML = notFoundView();
  } else if (app) {
    app.innerHTML = `<div class="boot-screen"><div class="boot-card"><strong>VOXA 没有顺利启动</strong><p>请刷新页面，或使用 start.bat 通过本机地址打开。</p></div></div>`;
  }
});
