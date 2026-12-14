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
  if (state.referenceTimer) {
    clearTimeout(state.referenceTimer);
    state.referenceTimer = null;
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
  state.recordingStart = 0;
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
  renderTrainStage();
  scrollTopNow();
}

function cancelCurrentFlow() {
  if (!["preparing", "countdown", "recording"].includes(state.phase)) return;
  cleanupFlowInPlace();
  renderTrainStage();
}

function retrainTask(taskId) {
  const id = TASK_MAP[taskId] ? taskId : state.taskId;
  if (!id) return;
  const targetHash = `#/train/${id}`;
  if (location.hash === targetHash && state.routeKind === "train") {
    resetTrainingToPrep();
  } else {
    location.hash = targetHash;
  }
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
      startRecordingFlow();
      break;
    case "stop-recording":
      stopRecording("manual");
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
  const select = event.target.closest('select[data-change="pitch-note"]');
  if (!select) return;
  const noteId = select.value;
  if (!NOTE_MAP[noteId]) return;
  state.pitchTarget = noteId;
  savePitchTarget(noteId);
  stopReferenceTone();
  const orbTarget = view?.querySelector(".prep-stage .studio-orb .orb-core strong");
  if (orbTarget) orbTarget.textContent = NOTE_MAP[noteId].name;
  const button = view?.querySelector('[data-action="reference-tone"]');
  if (button) button.dataset.note = noteId;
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
