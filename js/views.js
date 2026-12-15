/**
 * HTML templates for the whole app. Event wiring lives in app.js; these
 * functions are pure string builders driven by state objects.
 */

import {
  TASKS,
  TASK_MAP,
  NOTE_OPTIONS,
  NOTE_MAP,
} from "./exercises.js";
import { icon, logoMark } from "./icons.js";
import {
  radarSvg,
  sparklineSvg,
  scoreRingHtml,
  chartSvg,
  chartHint,
  vibratoBarsHtml,
  weekStripHtml,
  escapeHtml,
} from "./charts.js";
import {
  formatDateLabel,
  formatClock,
  formatDateTime,
} from "./store.js";

const NAV_ITEMS = [
  { nav: "home", href: "#/home", label: "训练台", icon: "home" },
  { nav: "lab", href: "#/lab", label: "进阶练习", icon: "target" },
  { nav: "songs", href: "#/songs", label: "歌曲跟练", icon: "music" },
  { nav: "history", href: "#/history", label: "声音档案", icon: "history" },
  { nav: "model", href: "#/model", label: "模型说明", icon: "cpu" },
];

const FILTERS = [
  { id: "all", label: "全部" },
  { id: "breath", label: "气息" },
  { id: "resonance", label: "共鸣咬字" },
  { id: "closure", label: "闭合" },
  { id: "pitch", label: "音调" },
];

const PERMISSION_COPY = {
  granted: { label: "麦克风已就绪", className: "is-ready" },
  denied: { label: "麦克风未授权", className: "is-error" },
  prompt: { label: "开始训练时请求权限", className: "is-idle" },
  unknown: { label: "开始训练时请求权限", className: "is-idle" },
};

const FALLBACK_MODEL_META = {
  name: "Vibrato v2.2 quality backbone",
  source: "Vibrato-ai/vibrato-v2",
  version: "2.2",
  license: "Apache-2.0",
  paramCount: 167365,
  windowSeconds: 0.25,
  sampleRate: 16000,
  validation: {
    quality_r2: {
      brightness: 0.787,
      breathiness: 0.643,
      strain: 0.377,
      power: 0.973,
      stability: 0.05,
    },
    technique_macro_f1: 0.463,
    vowel_accuracy: 0.747,
  },
  trainingHeadReportedValidation: { meanQualityR2: 0.566 },
};

function navLink(item, mobile = false) {
  return `<a class="nav-link" href="${item.href}" data-nav="${item.nav}">
    ${icon(item.icon, mobile ? 21 : 19)}
    <span>${item.label}</span>
  </a>`;
}

export function shellHtml() {
  return `
  <div class="app-shell">
    <aside class="sidebar">
      <a class="brand" href="#/home" aria-label="VOXA 训练台">
        ${logoMark(40)}
        <span class="brand-copy">
          <strong>VOXA</strong>
          <small>POP VOCAL STUDIO</small>
        </span>
      </a>
      <div class="sidebar-kicker">练习室</div>
      <nav class="side-nav" aria-label="主导航">
        ${NAV_ITEMS.map((item) => navLink(item)).join("")}
      </nav>
      <div class="sidebar-spacer"></div>
      <div class="privacy-card">
        <span class="privacy-icon">${icon("shield", 19)}</span>
        <div>
          <strong>本地分析</strong>
          <p>录音与分数只留在这台设备，音频不会上传。</p>
        </div>
      </div>
      <div class="sidebar-foot">
        <span>VoxCoach 1.1</span>
        <span class="foot-dot"></span>
        <span>Powered by Vibrato</span>
      </div>
    </aside>
    <main class="main">
      <header class="mobile-topbar">
        <a class="mobile-brand" href="#/home">
          <span class="mobile-brand-mark">${icon("wave", 18)}</span>
          <span>VOXA</span>
        </a>
        <span class="mobile-privacy">${icon("shield", 14)} 本地分析</span>
      </header>
      <div id="view" class="view" tabindex="-1"></div>
    </main>
    <nav class="bottom-nav" aria-label="移动端导航">
      ${NAV_ITEMS.map((item) => navLink(item, true)).join("")}
    </nav>
  </div>
  `;
}

export function pageFooter() {
  return `<footer class="page-footer">
    <span>VOXA · 你的流行声乐练习室</span>
    <span class="footer-sep"></span>
    <a href="#/model">Vibrato v2.2 · Apache-2.0</a>
    <span class="footer-sep"></span>
    <span>本地运行</span>
  </footer>`;
}

function orbTargetFor(task, pitchTarget = "C4") {
  if (task.id === "breath" || task.id === "closure") return `${task.targetSeconds}″`;
  if (task.id === "resonance") return `${task.phrase.length} 字`;
  if (task.id === "pitch") return NOTE_MAP[pitchTarget]?.name || "C4";
  return task.targetLabel;
}

function sparklineForTask(stats, taskId) {
  const scores = stats.byTask[taskId]?.scores || [];
  return scores.slice().reverse().slice(-8);
}

function taskCard(task, latest, stats) {
  const session = latest.get(task.id);
  const score = session ? session.result.score : null;
  const color = session?.result.grade?.color || task.accent;
  const values = sparklineForTask(stats, task.id);
  return `<a class="task-card card ${session ? "is-trained" : ""}" href="#/train/${task.id}"
      style="--accent:${task.accent};--accent-rgb:${task.accentRgb};--card-score:${color}">
    <span class="task-watermark">0${task.order}</span>
    <div class="task-card-top">
      <span class="task-icon">${icon(task.icon, 23)}</span>
      <span class="task-level">${task.level} · ${task.minutes} 分钟</span>
    </div>
    <div class="task-card-copy">
      <h3>${task.name}</h3>
      <p>${task.tagline}</p>
    </div>
    <div class="task-card-foot">
      ${
        session
          ? `<span class="task-score-wrap">
              <span class="task-score-value">${score}</span><span class="task-score-unit">分</span>
              ${sparklineSvg(values, color)}
            </span>`
          : `<span class="task-not-started">尚未开始</span>`
      }
      <span class="task-go">${session ? "继续" : "开始"} ${icon("arrowRight", 16)}</span>
    </div>
  </a>`;
}

export function homeView(data) {
  const { greeting, dateLabel, stats, latest, focus, sessions, pitchTarget } = data;
  const focusTask = TASK_MAP[focus.taskId] || TASKS[0];
  const hasAny = sessions.length > 0;
  const radarScores = {};
  for (const task of TASKS) {
    const entry = latest.get(task.id);
    radarScores[task.id] = entry ? entry.result.score : null;
  }
  const recent = sessions.slice(0, 3);
  const heroTarget = orbTargetFor(focusTask, pitchTarget);
  const title = hasAny ? `${greeting}，今天也来开嗓` : `${greeting}，让第一声，从这里开始`;
  const avg = stats.avgScore === null ? "—" : Math.round(stats.avgScore);

  return `<div class="page home-page">
    <header class="page-head home-head">
      <div>
        <div class="eyebrow">${dateLabel} <span class="dot-sep"></span> POP VOCAL STUDIO</div>
        <h1>${title}</h1>
        <p class="page-sub">不用等到完美才开口。挑一项，花一分钟，把注意力放回呼吸和声音。</p>
      </div>
      <div class="head-aside">
        <span class="quiet-chip">${icon("shield", 15)} 本地分析</span>
        <span class="quiet-chip">${icon("flame", 15)} 连续 ${stats.streak} 天</span>
      </div>
    </header>

    <section class="home-hero">
      <article class="hero-card card" style="--accent:${focusTask.accent};--accent-rgb:${focusTask.accentRgb}">
        <div class="hero-copy">
          <div class="eyebrow light">TODAY'S FOCUS</div>
          <h2>${focus.title}</h2>
          <p>${focus.description}</p>
          <div class="hero-actions">
            <a class="btn btn-accent" href="#/train/${focusTask.id}">${icon("play", 16)} ${focus.cta}</a>
            <button class="btn btn-ghost" type="button" data-action="demo" data-task="${focusTask.id}">${icon("eye", 17)} 看看示例报告</button>
          </div>
          <div class="hero-stats">
            <div><strong>${stats.todayCount}</strong><span>今日练习</span></div>
            <div><strong>${stats.streak}</strong><span>连续天数</span></div>
            <div><strong>${avg}</strong><span>平均分</span></div>
          </div>
        </div>
        <div class="hero-art" aria-hidden="true">
          <div class="orbit orbit-one"></div>
          <div class="orbit orbit-two"></div>
          <div class="orbit orbit-three"></div>
          <span class="orbit-spark spark-one"></span>
          <span class="orbit-spark spark-two"></span>
          <span class="orbit-spark spark-three"></span>
          <div class="hero-disc">
            <span class="hero-disc-kicker">${focusTask.code}</span>
            <strong>${heroTarget}</strong>
            <span class="hero-disc-caption">${escapeHtml(focusTask.targetLabel)}</span>
          </div>
          <div class="hero-eq" aria-hidden="true">
            ${Array.from({ length: 26 }, (_, i) => {
              const value = 24 + Math.round(Math.sin(i * 0.57) * 20 + Math.sin(i * 0.21) * 16) + ((i * 7) % 11);
              return `<span style="height:${Math.max(8, value)}%"></span>`;
            }).join("")}
          </div>
        </div>
      </article>

      <article class="radar-card card">
        <div class="card-heading">
          <div>
            <span class="eyebrow">VOICE MAP</span>
            <h3>声音四维</h3>
          </div>
          <span class="mini-label">最近一次</span>
        </div>
        <div class="radar-wrap">${radarSvg(radarScores)}</div>
        <p class="radar-caption">${hasAny ? "每次训练后，这里会重新长出你的声音形状。" : "完成任一项训练后，这里会长出你的声音形状。"}</p>
      </article>
    </section>

    <section class="section-block">
      <div class="section-head">
        <div>
          <span class="eyebrow">TRAINING LAB</span>
          <h2>四项训练</h2>
        </div>
        <p class="section-description">一次只练一个重点。别急，声音会记住做对的次数。</p>
      </div>
      <div class="task-grid">
        ${TASKS.map((task) => taskCard(task, latest, stats)).join("")}
      </div>
    </section>

    <section class="section-block advanced-entry">
      <div class="section-head">
        <div>
          <span class="eyebrow">GO FURTHER</span>
          <h2>进阶练习</h2>
        </div>
        <p class="section-description">当四项基础训练已经熟悉，把音阶、听辨和整首歌接进来。</p>
      </div>
      <div class="advanced-grid">
        <a class="advanced-card advanced-lab card" href="#/lab">
          <span class="advanced-icon">${icon("target", 24)}</span>
          <span class="advanced-copy">
            <small>PITCH LAB · EAR TRAINING</small>
            <strong>音高实验室与练耳</strong>
            <p>五声音阶、琶音、长音颤音、音域滑梯，还有音程与级数听辨。</p>
          </span>
          <span class="advanced-go">${icon("arrowRight", 18)}</span>
        </a>
        <a class="advanced-card advanced-songs card" href="#/songs">
          <span class="advanced-icon">${icon("music", 24)}</span>
          <span class="advanced-copy">
            <small>BRING YOUR OWN MUSIC</small>
            <strong>歌曲跟练</strong>
            <p>导入自己的音频和 UltraStar/MIDI 音符文件，逐句看音准，再叠加声音状态。</p>
          </span>
          <span class="advanced-go">${icon("arrowRight", 18)}</span>
        </a>
      </div>
    </section>

    <section class="home-lower">
      <article class="recent-card card">
        <div class="card-heading">
          <div>
            <span class="eyebrow">RECENT SESSIONS</span>
            <h3>最近的练习</h3>
          </div>
          <a class="text-link" href="#/history">全部档案 ${icon("arrowRight", 14)}</a>
        </div>
        ${
          recent.length
            ? `<div class="recent-list">
                ${recent
                  .map((session) => {
                    const task = TASK_MAP[session.taskId] || TASKS[0];
                    const firstIssue = session.result.issues?.[0];
                    return `<a class="recent-row" href="#/report/${encodeURIComponent(session.id)}" style="--accent:${task.accent};--accent-rgb:${task.accentRgb}">
                      <span class="row-icon">${icon(task.icon, 18)}</span>
                      <span class="row-copy">
                        <strong>${task.name}</strong>
                        <small>${formatDateLabel(session.savedAt)} · ${formatClock(session.savedAt)} · ${firstIssue ? escapeHtml(firstIssue.title) : "状态在线"}</small>
                      </span>
                      <span class="row-score" style="color:${session.result.grade.color}">${session.result.score}</span>
                      ${icon("chevronRight", 17)}
                    </a>`;
                  })
                  .join("")}
              </div>`
            : `<div class="empty-inline">
                <span class="empty-inline-icon">${icon("wave", 22)}</span>
                <div><strong>还没有录音</strong><p>第一次开口，比想象中更值得记录。</p></div>
              </div>`
        }
      </article>

      <article class="tip-card card">
        <div class="card-heading">
          <div>
            <span class="eyebrow">COACH'S CUE</span>
            <h3>今天的口令</h3>
          </div>
          <span class="quote-badge">${icon("quote", 16)}</span>
        </div>
        <p class="tip-quote">${focusTask.cue}</p>
        <div class="order-path">
          <span class="path-label">新手建议顺序</span>
          <div class="path-items">
            ${TASKS.map((task, i) => `<a href="#/train/${task.id}" class="path-item" style="--accent:${task.accent}"><span>0${i + 1}</span>${task.name}</a>${i < TASKS.length - 1 ? `<span class="path-arrow">→</span>` : ""}`).join("")}
          </div>
        </div>
      </article>
    </section>

    ${pageFooter()}
  </div>`;
}

export function micStatusChip(permission) {
  const copy = PERMISSION_COPY[permission] || PERMISSION_COPY.unknown;
  return `<span class="status-chip ${copy.className}"><span class="status-dot"></span>${copy.label}</span>`;
}

function trainingHeader(task) {
  return `<div class="back-row">
      <a class="back-link" href="#/home">${icon("arrowLeft", 16)} 训练台</a>
      <span class="header-step">TRAINING ${String(task.order).padStart(2, "0")} / 04</span>
    </div>
    <header class="train-head">
      <div class="train-title">
        <span class="icon-tile" style="--accent:${task.accent};--accent-rgb:${task.accentRgb}">${icon(task.icon, 25)}</span>
        <div>
          <div class="eyebrow">${task.english} <span class="dot-sep"></span> ${task.level}</div>
          <h1>${task.name}</h1>
          <p>${task.tagline}</p>
        </div>
      </div>
      <div class="train-meta">
        <span class="meta-chip">${icon("target", 16)} ${task.targetLabel}</span>
        <span class="meta-chip">${icon("timer", 16)} 约 ${task.minutes} 分钟</span>
      </div>
    </header>`;
}

function guideHtml(task) {
  return `<aside class="train-guide">
    <div class="guide-card card">
      <span class="eyebrow">HOW TO</span>
      <h2>训练要点</h2>
      <div class="guide-steps">
        ${task.steps
          .map(
            (step, index) => `<div class="guide-step">
              <span class="guide-index">0${index + 1}</span>
              <div>
                <div class="guide-step-head"><h3>${step.title}</h3><span class="cue-chip">${step.cue}</span></div>
                <p>${step.text}</p>
              </div>
            </div>`
          )
          .join("")}
      </div>
    </div>
    <div class="coach-quote card">
      <span class="quote-icon">${icon("quote", 20)}</span>
      <span class="eyebrow">COACH'S CUE</span>
      <p>${task.cue}</p>
    </div>
    <div class="safety-note">
      <span>${icon("shield", 18)}</span>
      <p>${task.safety}</p>
    </div>
  </aside>`;
}

function studioOrb(target, label, kicker = "TARGET", accent = "#ffb15c") {
  return `<div class="studio-orb" style="--accent:${accent}">
    <span class="orb-ring orb-ring-one"></span>
    <span class="orb-ring orb-ring-two"></span>
    <span class="orb-ring orb-ring-three"></span>
    <div class="orb-core">
      <span class="orb-kicker">${kicker}</span>
      <strong>${target}</strong>
      <span class="orb-label">${label}</span>
    </div>
  </div>`;
}

function studioShell(task, title, kicker, statusHtml, inner, extraClass = "") {
  return `<section class="studio-col">
    <article class="studio-card card ${extraClass}" style="--accent:${task.accent};--accent-rgb:${task.accentRgb}">
      <div class="studio-head">
        <div>
          <span class="eyebrow">${kicker}</span>
          <h2>${title}</h2>
        </div>
        ${statusHtml}
      </div>
      ${inner}
    </article>
  </section>`;
}

function permissionAlert() {
  return `<div class="studio-alert">
    <span>${icon("micOff", 19)}</span>
    <div>
      <strong>麦克风还没有获得授权</strong>
      <p>点击地址栏左侧的锁形图标，把“麦克风”改为“允许”，然后刷新页面。也可以先看示例报告。</p>
    </div>
  </div>`;
}

function pitchPicker(task, state) {
  const current = NOTE_MAP[state.pitchTarget] || NOTE_MAP.C4;
  return `<div class="pitch-picker">
    <div class="field">
      <label for="note-select">目标音</label>
      <div class="select-wrap">
        <select id="note-select" data-change="pitch-note">
          ${NOTE_OPTIONS.map(
            (note) =>
              `<option value="${note.id}" ${note.id === current.id ? "selected" : ""}>${note.name} · ${note.solfege} · ${note.hz.toFixed(1)} Hz</option>`
          ).join("")}
        </select>
        ${icon("chevronDown", 16)}
      </div>
    </div>
    <button class="btn btn-soft" type="button" data-action="reference-tone" data-note="${current.id}">
      ${icon("volume", 17)} 试听参考音
    </button>
  </div>
  <p class="field-hint">建议戴耳机听参考音；男声可从 C3–A3 开始，女声可从 G3–G4 开始，舒服比高更重要。</p>`;
}

function prepInner(task, state) {
  const target = orbTargetFor(task, state.pitchTarget);
  return `
    ${task.id === "pitch" ? pitchPicker(task, state) : ""}
    ${
      task.id === "resonance"
        ? `<div class="phrase-preview">
            ${task.phrase.map((character) => `<span>${character}</span>`).join("")}
          </div>`
        : ""
    }
    ${state.permission === "denied" ? permissionAlert() : ""}
    <div class="studio-stage prep-stage">
      ${studioOrb(target, task.targetLabel, "TARGET", task.accent)}
      <div class="prep-copy">
        <h3>${task.headline}</h3>
        <p>${task.intro}</p>
      </div>
      <div class="prep-actions">
        <button class="btn btn-accent btn-lg" type="button" data-action="start-recording">
          ${icon("mic", 20)} 开始训练
        </button>
        <button class="btn btn-ghost" type="button" data-action="demo" data-task="${task.id}">
          ${icon("eye", 17)} 查看示例报告
        </button>
      </div>
      <p class="studio-note">${icon("info", 14)} 点击后会先倒计时 3 秒；音频只在本机分析，不会上传。</p>
    </div>
    <div class="studio-foot-row">
      <span>${icon("timer", 15)} 约 ${task.minutes} 分钟</span>
      <span class="foot-sep"></span>
      <span>${icon("shield", 15)} 本机计算</span>
      <span class="foot-sep"></span>
      <span>${icon("wave", 15)} ${task.id === "pitch" ? "YIN 音高追踪" : "实时波形"}</span>
    </div>`;
}

function preparingInner(task) {
  return `<div class="studio-stage center-stage">
    <div class="loading-orb" style="--accent:${task.accent}">
      <span class="orb-ring orb-ring-one"></span><span class="orb-ring orb-ring-two"></span>
      <div class="orb-core"><span class="spinner"></span><strong>请允许麦克风</strong><span class="orb-label">浏览器可能弹出权限提示</span></div>
    </div>
    <h3>正在开启麦克风</h3>
    <p>点击“允许”，我们马上开始倒计时。录音不会离开这台设备。</p>
    <button class="btn btn-ghost" type="button" data-action="cancel-flow">取消</button>
  </div>`;
}

function countdownInner(task, state) {
  const count = state.countdown || 3;
  return `<div class="studio-stage center-stage countdown-stage">
    <div class="countdown-orb" style="--accent:${task.accent}">
      <span class="orb-ring orb-ring-one"></span><span class="orb-ring orb-ring-two"></span><span class="orb-ring orb-ring-three"></span>
      <div class="orb-core">
        <span class="orb-kicker">${task.id === "breath" ? "吸气，准备" : "准备发声"}</span>
        <strong id="countdown-number">${count}</strong>
        <span class="orb-label">秒后开始</span>
      </div>
    </div>
    <p class="countdown-cue">${task.countdownCue}</p>
    <button class="btn btn-ghost" type="button" data-action="cancel-flow">取消</button>
  </div>`;
}

function recordingInner(task, state) {
  const currentNote = NOTE_MAP[state.pitchTarget] || NOTE_MAP.C4;
  return `
    <div class="recording-top">
      <span class="rec-status"><span class="rec-dot"></span>录音中</span>
      <div class="rec-timer"><strong id="rec-time">0.0</strong><span>秒</span></div>
      <span class="rec-target">${task.targetLabel}</span>
    </div>
    ${
      task.stopMode === "auto"
        ? `<div class="rec-progress">
            <div class="rec-progress-head"><span id="rec-progress-left">0.0 秒</span><span>目标 ${task.targetSeconds} 秒</span></div>
            <div class="rec-progress-track"><div class="rec-progress-fill" id="rec-progress-fill"></div></div>
            <div class="rec-progress-foot"><span id="rec-progress-status">保持放松，稳稳发声</span><span>${task.maxSeconds} 秒后自动结束</span></div>
          </div>`
        : `<div class="rec-manual-hint">
            <span class="manual-chip">${icon("sparkles", 15)} 读完六个字</span>
            <span class="manual-chip">${icon("mic", 15)} 字头 · 字腹 · 字尾</span>
            <span class="manual-chip">${icon("timer", 15)} 最长 ${task.maxSeconds} 秒</span>
          </div>`
    }
    ${
      task.id === "resonance"
        ? `<div class="phrase-strip live-phrase">${task.phrase.map((c) => `<span>${c}</span>`).join("")}</div>`
        : ""
    }
    ${
      task.id === "pitch"
        ? `<div class="pitch-live" id="pitch-live">
            <div class="pitch-live-head">
              <div><span>目标音</span><strong>${currentNote.name}</strong></div>
              <div class="pitch-reading"><span>检测到</span><strong id="live-pitch-note">—</strong><small id="live-pitch-cents">等待发声</small></div>
            </div>
            <div class="pitch-bar">
              <span>偏低</span>
              <div class="pitch-track"><span class="pitch-center"></span><span class="pitch-needle" id="pitch-needle"></span></div>
              <span>偏高</span>
            </div>
          </div>`
        : ""
    }
    <div class="live-stage">
      <canvas id="live-canvas" class="live-canvas" aria-label="实时声音波形"></canvas>
      <div class="live-badge">${icon("wave", 14)} 实时声波</div>
      <div class="level-meter" aria-hidden="true"><span id="level-fill"></span></div>
    </div>
    <div class="recording-cue">${icon("quote", 15)} ${task.recordingCue}</div>
    <div class="recording-actions">
      <button class="btn btn-ghost" type="button" data-action="cancel-flow">取消本次</button>
      <button class="btn btn-accent" type="button" data-action="stop-recording">
        ${icon("check", 18)} ${task.stopMode === "manual" ? "读完了，开始分析" : "提前结束并分析"}
      </button>
    </div>`;
}

function analyzingInner(task, state) {
  const progress = state.analysis || { ratio: 0.02, label: "正在准备分析…" };
  return `<div class="studio-stage center-stage analyzing-stage">
    <div class="loading-orb" style="--accent:${task.accent}">
      <span class="orb-ring orb-ring-one"></span><span class="orb-ring orb-ring-two"></span><span class="orb-ring orb-ring-three"></span>
      <div class="orb-core"><span class="orb-kicker">ANALYZING</span><strong class="orb-wave">${icon("wave", 40)}</strong><span class="orb-label">本机声学模型</span></div>
    </div>
    <h3>正在听这一遍</h3>
    <p>Vibrato 声学模型和本机 DSP 正在计算，音频不会上传。</p>
    <div class="analysis-progress">
      <div class="analysis-progress-head"><span id="analysis-label">${escapeHtml(progress.label)}</span><strong id="analysis-percent">${Math.round(progress.ratio * 100)}%</strong></div>
      <div class="analysis-progress-track"><div id="analysis-bar" style="width:${(progress.ratio * 100).toFixed(0)}%"></div></div>
    </div>
    <div class="analysis-steps">
      <span>${icon("pulse", 14)} 音高</span>
      <span>${icon("wave", 14)} 包络</span>
      <span>${icon("sparkles", 14)} 共鸣</span>
      <span>${icon("cpu", 14)} 音色模型</span>
    </div>
  </div>`;
}

function errorInner(task, state) {
  const error = state.error || {
    title: "这次没有拿到有效结果",
    message: "可能是录音太短或声音被麦克风漏掉了。",
    tips: ["离麦克风约一拳距离", "用正常说话的音量再试一次", "在安静一点的环境里录音"],
  };
  return `<div class="studio-stage error-stage">
    <div class="error-icon">${icon("micOff", 30)}</div>
    <h3>${escapeHtml(error.title)}</h3>
    <p>${escapeHtml(error.message)}</p>
    ${
      error.tips?.length
        ? `<ul class="error-tips">${error.tips.map((tip) => `<li>${icon("check", 14)} ${escapeHtml(tip)}</li>`).join("")}</ul>`
        : ""
    }
    <div class="prep-actions">
      <button class="btn btn-accent" type="button" data-action="reset-prep">${icon("refresh", 17)} 再试一次</button>
      <button class="btn btn-ghost" type="button" data-action="demo" data-task="${task.id}">${icon("eye", 17)} 查看示例报告</button>
    </div>
  </div>`;
}

export function trainView(task, state) {
  let studioMarkup;
  if (state.phase === "prep") {
    studioMarkup = studioShell(
      task,
      "准备开始",
      "TRAINING STUDIO",
      micStatusChip(state.permission),
      prepInner(task, state)
    );
  } else if (state.phase === "preparing") {
    studioMarkup = studioShell(
      task,
      "开启麦克风",
      "MIC CHECK",
      `<span class="status-chip is-idle"><span class="status-dot"></span>等待权限</span>`,
      preparingInner(task)
    );
  } else if (state.phase === "countdown") {
    studioMarkup = studioShell(
      task,
      "准备发声",
      "GET READY",
      `<span class="status-chip is-ready"><span class="status-dot"></span>麦克风已开启</span>`,
      countdownInner(task, state)
    );
  } else if (state.phase === "recording") {
    studioMarkup = studioShell(
      task,
      "正在录音",
      "LIVE TAKE",
      `<span class="status-chip is-recording"><span class="rec-dot"></span>录音中</span>`,
      recordingInner(task, state),
      "is-recording"
    );
  } else if (state.phase === "analyzing") {
    studioMarkup = studioShell(
      task,
      "正在分析",
      "ANALYZING",
      `<span class="status-chip is-idle">${icon("cpu", 14)} 本机计算</span>`,
      analyzingInner(task, state),
      "is-analyzing"
    );
  } else {
    studioMarkup = studioShell(
      task,
      "重新来一次",
      "NO RESULT",
      `<span class="status-chip is-error"><span class="status-dot"></span>未保存</span>`,
      errorInner(task, state)
    );
  }

  return `<div class="page train-page" style="--accent:${task.accent};--accent-rgb:${task.accentRgb}">
    ${trainingHeader(task)}
    <div class="train-layout">
      ${guideHtml(task)}
      ${studioMarkup}
    </div>
    ${pageFooter()}
  </div>`;
}

export function backControl(back) {
  if (!back) {
    return `<a class="back-link" href="#/home">${icon("arrowLeft", 16)} 训练台</a>`;
  }
  if (back.action) {
    return `<button class="back-link as-button" type="button" data-action="${back.action}" data-task="${back.taskId || ""}">
      ${icon("arrowLeft", 16)} ${back.label}
    </button>`;
  }
  return `<a class="back-link" href="${back.href || "#/home"}">${icon("arrowLeft", 16)} ${back.label || "返回"}</a>`;
}

/**
 * Full session report, shared by live results and history.
 * @param {object} result scored result
 * @param {object} task task definition
 * @param {{demo?:boolean, savedAt?:string, back?:{href?:string,label?:string,action?:string,taskId?:string}, timestampLabel?:string}} [options]
 */
export function reportView(result, task, options = {}) {
  const { demo = false, savedAt = null, back = null } = options;
  const issues = result.issues || [];
  const strengths = result.strengths || [];
  const vibratoUsed = Boolean(result.vibrato && result.vibrato.used);
  const title = demo ? "先看一份示例报告" : "这一遍，先抓住一个重点";
  const subtitle = demo
    ? "示例使用与真实录音相同的评分与教练规则，方便你先感受完整流程。"
    : "先看总分，再看这一轮最值得改的一个动作。下一次，只带着一个重点开口。";
  const metaChips = [];
  if (demo) metaChips.push(`<span class="tag tag-demo">${icon("eye", 14)} 示例数据</span>`);
  if (savedAt) {
    metaChips.push(`<span class="meta-chip">${icon("history", 14)} ${formatDateTime(savedAt)}</span>`);
  }
  metaChips.push(
    `<span class="meta-chip">${icon("cpu", 14)} ${result.vibrato?.used ? "Vibrato v2.2" : "VoxCoach DSP"}</span>`
  );

  return `<div class="page report-page" style="--accent:${task.accent};--accent-rgb:${task.accentRgb}">
    <div class="report-topbar">
      ${backControl(back)}
      <div class="report-meta">${metaChips.join("")}</div>
    </div>
    <header class="report-heading">
      <div class="eyebrow">${demo ? "SAMPLE REPORT" : "SESSION REPORT"} <span class="dot-sep"></span> ${task.english}</div>
      <h1>${title}</h1>
      <p>${subtitle}</p>
    </header>
    ${
      demo
        ? `<div class="notice notice-demo">${icon("info", 18)}<p><strong>这是示例，不会写进声音档案。</strong> 数据和声学画像由模拟样本生成，评分与建议的走法与真实练习一致。</p></div>`
        : ""
    }
    ${
      result.engineWarning
        ? `<div class="notice notice-warning">${icon("info", 18)}<p><strong>${escapeHtml(result.engineWarning)}</strong> 本次没有使用 Vibrato 的音色指数，结果仅基于本机 DSP。</p></div>`
        : ""
    }

    <article class="report-hero card" style="--accent:${task.accent};--accent-rgb:${task.accentRgb}">
      <div class="report-score">
        ${scoreRingHtml(result.score, result.grade.color, `总得分 ${result.score} / 100`)}
        <span class="grade-badge" style="--grade-color:${result.grade.color}">${result.grade.label}</span>
      </div>
      <div class="report-summary">
        <div class="eyebrow">COACH'S NOTE</div>
        <h2>${result.summary}</h2>
        <p class="grade-message">${result.grade.message}</p>
        <div class="summary-tags">
          ${strengths.slice(0, 2).map((strength) => `<span class="summary-tag">${escapeHtml(strength)}</span>`).join("")}
          <span class="summary-tag is-focus">${icon("target", 14)} 本轮重点：${escapeHtml(result.focus)}</span>
        </div>
        ${
          result.summaryDetail
            ? `<p class="summary-detail">${icon("info", 14)} ${escapeHtml(result.summaryDetail)}</p>`
            : ""
        }
        <div class="subscore-row">
          ${result.subscores
            .map(
              (item) => `<div class="subscore">
                <div class="subscore-head"><span>${escapeHtml(item.label)}</span><strong>${item.display}</strong></div>
                <div class="subscore-track"><span style="width:${Math.max(2, item.display)}%"></span></div>
              </div>`
            )
            .join("")}
        </div>
        <div class="report-actions">
          <button class="btn btn-accent" type="button" data-action="retrain" data-task="${task.id}">${icon("refresh", 17)} 再练一遍</button>
          <a class="btn btn-ghost" href="#/model">${icon("cpu", 17)} 了解评分模型</a>
        </div>
      </div>
    </article>

    ${options.take ? takePanelHtml(options.take, result) : ""}

    <section class="metric-grid" aria-label="本次关键指标">
      ${result.metrics
        .map(
          (metric) => `<article class="metric-tile card">
            <span class="metric-label">${escapeHtml(metric.label)}</span>
            <div class="metric-value"><strong>${escapeHtml(metric.value)}</strong><span>${escapeHtml(metric.unit)}</span></div>
            <small>${escapeHtml(metric.hint)}</small>
          </article>`
        )
        .join("")}
    </section>

    ${
      result.kind === "song" && Array.isArray(result.lines) && result.lines.length
        ? songLineSectionHtml(result)
        : ""
    }
    ${
      result.kind === "sequence" && Array.isArray(result.notes) && result.notes.length
        ? sequenceNoteSectionHtml(result)
        : ""
    }

    <div class="report-grid">
      <div class="report-col-main">
        <section class="report-section">
          <div class="section-heading compact">
            <div>
              <span class="eyebrow">DIAGNOSIS</span>
              <h2>发现的问题</h2>
            </div>
            <span class="mini-label">${issues.length ? "按优先顺序" : "本轮记录"}</span>
          </div>
          ${
            issues.length
              ? `<div class="issue-list">
                  ${issues
                    .map((issue, index) => {
                      return `<article class="issue-card card issue-${issue.severity.tone}" style="--accent:${task.accent}">
                        <div class="issue-head">
                          <span class="severity-badge ${issue.severity.tone}">${issue.severity.label}</span>
                          <span class="issue-index">0${index + 1}</span>
                          <h3>${escapeHtml(issue.title)}</h3>
                        </div>
                        <div class="issue-risk" aria-label="风险程度 ${Math.round(issue.risk * 100)}%"><span style="width:${Math.max(4, issue.risk * 100).toFixed(0)}%"></span></div>
                        <p class="issue-evidence">${escapeHtml(issue.evidence)}</p>
                        <div class="issue-drill">
                          <span class="drill-label">${icon("target", 15)} 马上这样练</span>
                          <p>${escapeHtml(issue.drill)}</p>
                        </div>
                      </article>`;
                    })
                    .join("")}
                </div>`
              : `<div class="all-clear card">
                  <span class="all-clear-icon">${icon("check", 26)}</span>
                  <div>
                    <h3>没有发现明显问题</h3>
                    <p>这一遍的关键动作都在线。下一步是让它更稳定，而不是加更多力气。</p>
                  </div>
                </div>`
          }
        </section>

        <section class="report-section plan-section">
          <div class="section-heading compact">
            <div>
              <span class="eyebrow">NEXT TAKE</span>
              <h2>下一遍这样练</h2>
            </div>
            <span class="mini-label">只改一个变量</span>
          </div>
          <div class="plan-card card">
            ${result.plan
              .map(
                (item, index) => `<div class="plan-item">
                  <span class="plan-number">${index + 1}</span>
                  <div>
                    <h3>${escapeHtml(item.title)}</h3>
                    <p>${escapeHtml(item.detail)}</p>
                  </div>
                </div>`
              )
              .join("")}
          </div>
        </section>
      </div>

      <div class="report-col-side">
        <section class="chart-card card">
          <div class="card-heading">
            <div>
              <span class="eyebrow">SOUND TRACE</span>
              <h3>声音轨迹</h3>
            </div>
            <span class="mini-label">本次录音</span>
          </div>
          <div class="chart-wrap">${chartSvg(result.chart, task.accent)}</div>
          <p class="chart-caption">${icon("info", 14)} ${chartHint(result.chart)}</p>
        </section>

        <section class="vibrato-card card">
          <div class="card-heading">
            <div>
              <span class="eyebrow">VIBRATO ACOUSTICS</span>
              <h3>声学画像</h3>
            </div>
            <span class="model-badge">v2.2</span>
          </div>
          ${
            vibratoUsed
              ? `<div class="vibrato-bars-wrap">${vibratoBarsHtml(result.vibrato)}</div>
                  <p class="vibrato-caption">来自 ${result.vibrato.crops} 个 0.25 秒发声片段；数值为相对音色指数（0–100），不是绝对音量。</p>
                  <p class="vibrato-note">${escapeHtml(task.vibratoNote)}</p>`
              : `<div class="vibrato-off">
                  <span class="vibrato-off-icon">${icon("wind", 24)}</span>
                  <p>${escapeHtml(task.vibratoNote)}</p>
                </div>`
          }
          <a class="text-link" href="#/model">这个模型看到了什么 ${icon("arrowRight", 14)}</a>
        </section>
        ${
          result.advanced
            ? `<section class="acoustic-card card">
                <div class="card-heading">
                  <div>
                    <span class="eyebrow">ACOUSTIC DETAILS</span>
                    <h3>声学细项</h3>
                  </div>
                  <span class="mini-label">补充观察</span>
                </div>
                ${advancedRowsHtml(result.advanced)}
              </section>`
            : ""
        }
      </div>
    </div>

    <div class="report-disclaimer">
      ${icon("shield", 17)}
      <p>${escapeHtml(result.disclaimer)}</p>
    </div>
    ${pageFooter()}
  </div>`;
}

function midiNoteName(midi) {
  const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const value = Math.round(Number(midi));
  if (!Number.isFinite(value)) return "—";
  return `${names[((value % 12) + 12) % 12]}${Math.floor(value / 12) - 1}`;
}

export function advancedRowsHtml(advanced) {
  if (!advanced) return "";
  const rows = [];
  if (advanced.formants?.f1 || advanced.formants?.f2) {
    rows.push([
      "共振峰 F1 / F2",
      `${advanced.formants.f1 ? `${Math.round(advanced.formants.f1)} Hz` : "—"} / ${
        advanced.formants.f2 ? `${Math.round(advanced.formants.f2)} Hz` : "—"
      }`,
    ]);
  }
  if (Number.isFinite(advanced.perturbation?.jitterPercent)) {
    rows.push(["周期扰动 Jitter", `${advanced.perturbation.jitterPercent.toFixed(2)}%`]);
  }
  if (Number.isFinite(advanced.perturbation?.shimmerPercent)) {
    rows.push(["振幅扰动 Shimmer", `${advanced.perturbation.shimmerPercent.toFixed(2)}%`]);
  }
  if (Number.isFinite(advanced.cppsDb)) {
    rows.push(["倒谱突出度 CPPS", `${advanced.cppsDb.toFixed(1)} dB`]);
  }
  if (!rows.length) return `<p class="field-hint">这一遍没有足够稳定的嗓音来计算细项。</p>`;
  return `<div class="acoustic-rows">${rows
    .map(
      ([label, value]) =>
        `<div class="acoustic-row"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`
    )
    .join("")}</div>
    <p class="field-hint">这些是本机估算的补充指标，不参与主评分，也不代表医学测量。</p>`;
}

/**
 * Replay/download panel for the current browser-session take. Blob URLs are
 * deliberately not persisted; the audio is gone once the page reloads.
 */
export function takePanelHtml(take, result) {
  if (!take || !take.url) return "";
  const exportCsv = Array.isArray(result?.notes) && result.notes.length;
  const exportTrace = Boolean(result?.chart);
  return `<section class="take-panel card" aria-label="本次录音">
    <div class="card-heading">
      <div>
        <span class="eyebrow">THIS TAKE</span>
        <h3>本次录音</h3>
      </div>
      <span class="mini-label">${escapeHtml(take.label || "只保留在当前页面")}</span>
    </div>
    <div class="take-panel-row">
      <audio controls preload="metadata" src="${escapeHtml(take.url)}"></audio>
      <div class="take-actions">
        <a class="btn btn-ghost btn-sm" href="${escapeHtml(take.url)}" download="${escapeHtml(
          take.fileName || "voxa-take.wav"
        )}">${icon("download", 15)} 下载 WAV</a>
        <button class="btn btn-ghost btn-sm" type="button" data-action="export-json">${icon("book", 15)} 导出报告 JSON</button>
        ${
          exportCsv
            ? `<button class="btn btn-ghost btn-sm" type="button" data-action="export-csv">${icon("trend", 15)} 导出逐音 CSV</button>`
            : ""
        }
        ${
          exportTrace
            ? `<button class="btn btn-ghost btn-sm" type="button" data-action="export-trace">${icon("wave", 15)} 导出轨迹 CSV</button>`
            : ""
        }
      </div>
    </div>
    <p class="field-hint">${icon("info", 14)} 录音只保留在当前页面，刷新或离开后会清除。想回听或做校准，请先下载。</p>
  </section>`;
}

function songLineSectionHtml(result) {
  const lines = [...result.lines].sort((a, b) => a.index - b.index);
  const rows = lines
    .map((line, index) => {
      const score = Math.max(0, Math.min(100, line.score));
      const label = score >= 82 ? "稳" : score >= 66 ? "接近" : "要练";
      const tone = score >= 82 ? "great" : score >= 66 ? "good" : "low";
      const text = line.text || `第 ${index + 1} 句`;
      return `<div class="line-report-row">
        <span class="line-report-index">${String(index + 1).padStart(2, "0")}</span>
        <div class="line-report-copy">
          <strong>${escapeHtml(text)}</strong>
          <small>${line.hitCount}/${line.noteCount} 个音命中${
            Number.isFinite(line.medianCents) ? ` · 偏差 ${line.medianCents > 0 ? "+" : ""}${Math.round(line.medianCents)} 音分` : ""
          }</small>
          <div class="line-report-track"><span style="width:${Math.max(3, score)}%"></span></div>
        </div>
        <span class="line-report-score is-${tone}"><strong>${Math.round(score)}</strong><small>${label}</small></span>
      </div>`;
    })
    .join("");
  return `<section class="line-report-section">
    <div class="section-heading compact">
      <div>
        <span class="eyebrow">LINE BY LINE</span>
        <h2>逐句音准</h2>
      </div>
      <span class="mini-label">${lines.length} 句 · 只列出有目标音的乐句</span>
    </div>
    <div class="line-report-list card">${rows}</div>
  </section>`;
}

function sequenceNoteSectionHtml(result) {
  const notes = result.notes.slice(0, 30);
  return `<section class="note-report-section">
    <div class="section-heading compact">
      <div>
        <span class="eyebrow">NOTE BY NOTE</span>
        <h2>逐音落点</h2>
      </div>
      <span class="mini-label">${result.notes.length} 个目标音</span>
    </div>
    <div class="note-result-grid card">
      ${notes
        .map(
          (note) => `<span class="note-result ${note.hit ? "is-hit" : "is-miss"}">
            <strong>${escapeHtml(note.text || midiNoteName(note.midi))}</strong>
            <small>${Number.isFinite(note.cents) ? `${note.cents > 0 ? "+" : ""}${Math.round(note.cents)} 音分` : "未检测到"}</small>
          </span>`
        )
        .join("")}
    </div>
  </section>`;
}

function statTile(iconName, value, suffix, label) {
  return `<article class="stat-tile card">
    <span class="stat-icon">${icon(iconName, 20)}</span>
    <div class="stat-value">${escapeHtml(String(value))}<span>${suffix}</span></div>
    <span class="stat-label">${label}</span>
  </article>`;
}

function averageRows(stats) {
  return TASKS.map((task) => {
    const taskStats = stats.byTask[task.id];
    const average = taskStats.count ? Math.round(taskStats.avg) : null;
    return `<div class="avg-row" style="--accent:${task.accent};--accent-rgb:${task.accentRgb}">
      <span class="avg-icon">${icon(task.icon, 18)}</span>
      <span class="avg-name"><strong>${task.name}</strong><small>${taskStats.count ? `${taskStats.count} 次练习 · 最高 ${Math.round(taskStats.best)}` : "还没练过"}</small></span>
      <span class="avg-value">${average === null ? "—" : average}<small>${average === null ? "" : "分"}</small></span>
      <span class="avg-bar"><span style="width:${average === null ? 0 : Math.max(4, average)}%"></span></span>
    </div>`;
  }).join("");
}

function sessionRow(session) {
  const task = TASK_MAP[session.taskId] || TASKS[0];
  const firstIssue = session.result.issues?.[0] || null;
  return `<a class="session-row" href="#/report/${encodeURIComponent(session.id)}" style="--accent:${task.accent};--accent-rgb:${task.accentRgb}">
    <span class="session-icon">${icon(task.icon, 20)}</span>
    <span class="session-copy">
      <strong>${task.name}</strong>
      <small>${formatDateLabel(session.savedAt)} · ${formatClock(session.savedAt)} <span class="dot-sep"></span> ${firstIssue ? escapeHtml(firstIssue.title) : "状态在线"}</small>
    </span>
    <span class="session-score" style="--score-color:${session.result.grade.color}">${session.result.score}</span>
    ${icon("chevronRight", 18)}
  </a>`;
}

/**
 * @param {{allSessions:Array, sessions:Array, stats:object, filter:string,
 *          latest:Map, filterBusy?:boolean}} data
 */
export function historyView(data) {
  const { allSessions, sessions, stats, filter, latest } = data;
  if (!allSessions.length) {
    return `<div class="page history-page">
      <header class="page-head">
        <div>
          <div class="eyebrow">VOICE JOURNAL</div>
          <h1>声音档案</h1>
          <p class="page-sub">每一次发声都会留下轨迹。看得见的进步，比闷头苦练更有力量。</p>
        </div>
        <div class="head-aside"><span class="quiet-chip">${icon("shield", 15)} 只保存在本机</span></div>
      </header>
      <section class="empty-state card">
        <div class="empty-orbit" aria-hidden="true"><span></span><span></span><span></span><div>${icon("wave", 34)}</div></div>
        <span class="eyebrow">YOUR FIRST TAKE</span>
        <h2>你的声音档案，还在等第一声</h2>
        <p>完成任意一项训练后，这里会出现分数、声音轨迹和每次的进步。第一次，只需要一分钟。</p>
        <div class="empty-actions">
          <a class="btn btn-accent" href="#/train/breath">${icon("mic", 18)} 开始第一次训练</a>
          <button class="btn btn-ghost" type="button" data-action="demo" data-task="breath">${icon("eye", 17)} 查看示例报告</button>
        </div>
        <span class="empty-note">${icon("shield", 14)} 不注册、不上传，所有记录留在当前浏览器。</span>
      </section>
      ${pageFooter()}
    </div>`;
  }

  const radarScores = {};
  for (const task of TASKS) radarScores[task.id] = latest.get(task.id)?.result.score ?? null;
  const weekTotal = stats.weekDays.reduce((sum, day) => sum + day.count, 0);
  const filtersMarkup = FILTERS.map(
    (item) =>
      `<button class="filter-chip ${filter === item.id ? "is-active" : ""}" type="button" data-action="history-filter" data-filter="${item.id}">${item.label}</button>`
  ).join("");

  return `<div class="page history-page">
    <header class="page-head">
      <div>
        <div class="eyebrow">VOICE JOURNAL</div>
        <h1>声音档案</h1>
        <p class="page-sub">每一次发声都会留下轨迹。看得见的进步，比闷头苦练更有力量。</p>
      </div>
      <div class="head-aside"><span class="quiet-chip">${icon("shield", 15)} 只保存在本机</span></div>
    </header>

    <section class="stat-grid">
      ${statTile("wave", stats.total, "次", "全部练习")}
      ${statTile("flame", stats.streak, "天", "连续练习")}
      ${statTile("trend", stats.avgScore === null ? "—" : Math.round(stats.avgScore), "分", "平均得分")}
      ${statTile("timer", weekTotal, "次", "最近 7 天")}
    </section>

    <div class="history-top">
      <article class="radar-card history-radar card">
        <div class="card-heading">
          <div>
            <span class="eyebrow">CURRENT SHAPE</span>
            <h3>当前声音画像</h3>
          </div>
          <span class="mini-label">各项目最近一次</span>
        </div>
        <div class="radar-wrap">${radarSvg(radarScores)}</div>
        <p class="radar-caption">不打分的地方，也会诚实地空着。把四项都练起来，形状才完整。</p>
      </article>
      <article class="overview-card card">
        <div class="card-heading">
          <div>
            <span class="eyebrow">BY TRAINING</span>
            <h3>各项目平均</h3>
          </div>
          <span class="mini-label">${stats.practiceDays} 天有练习</span>
        </div>
        <div class="avg-list">${averageRows(stats)}</div>
        <div class="week-block">
          <div class="week-head"><span>最近 7 天</span><small>${weekTotal} 次练习</small></div>
          ${weekStripHtml(stats.weekDays)}
        </div>
      </article>
    </div>

    <section class="records-card card">
      <div class="records-head">
        <div>
          <span class="eyebrow">LOG</span>
          <h2>练习记录</h2>
        </div>
        <button class="btn btn-ghost btn-sm danger-btn" type="button" data-action="clear-history">${icon("trash", 15)} 清空记录</button>
      </div>
      <div class="filter-row" role="group" aria-label="按训练筛选">${filtersMarkup}</div>
      ${
        sessions.length
          ? `<div class="session-list">${sessions.map((session) => sessionRow(session)).join("")}</div>`
          : `<div class="filter-empty">
              <span>${icon("wave", 22)}</span>
              <p>这个项目还没有记录。</p>
              <button class="text-link as-button" type="button" data-action="history-filter" data-filter="all">查看全部记录 ${icon("arrowRight", 14)}</button>
            </div>`
      }
      <div class="records-foot">${icon("info", 14)} 记录只保存在当前浏览器，换设备或清除站点数据后会丢失。</div>
    </section>
    ${pageFooter()}
  </div>`;
}

function modelMetricRows(metrics) {
  const rows = [
    { key: "brightness", label: "明亮度", note: "用于共鸣判断" },
    { key: "breathiness", label: "气息感", note: "用于闭合与气息判断" },
    { key: "strain", label: "紧张度", note: "用于挤压风险提示" },
    { key: "power", label: "支撑力", note: "用于闭合支撑" },
    { key: "stability", label: "稳定性", note: "R² 0.05 · 不用于评分", disabled: true },
  ];
  return rows
    .map((row) => {
      const value = Math.max(0, Math.min(1, Number(metrics[row.key] ?? 0)));
      return `<div class="r2-row ${row.disabled ? "is-disabled" : ""}">
        <div class="r2-head"><span>${row.label}</span><strong>${value.toFixed(2)}</strong></div>
        <div class="r2-track"><span style="width:${(value * 100).toFixed(0)}%"></span></div>
        <small>${row.note}</small>
      </div>`;
    })
    .join("");
}

export function modelView(meta = null) {
  const model = meta || FALLBACK_MODEL_META;
  const r2 = model.validation?.quality_r2 || FALLBACK_MODEL_META.validation.quality_r2;
  const localParams = Number(model.paramCount || 167365).toLocaleString("en-US");
  const windowMs = Math.round((model.windowSeconds || 0.25) * 1000);
  return `<div class="page model-page">
    <header class="page-head model-head">
      <div>
        <div class="eyebrow">INSIDE THE STUDIO</div>
        <h1>把声乐教练，装进浏览器</h1>
        <p class="page-sub">VOXA 把一台为歌声训练的轻量声学模型，和本机的音高、包络、起音分析放在一起。每一句反馈，都能讲清楚它从哪里来。</p>
      </div>
      <div class="head-aside">
        <span class="quiet-chip">${icon("cpu", 15)} 本地推理</span>
        <span class="quiet-chip">${icon("shield", 15)} 音频不上传</span>
      </div>
    </header>

    <article class="model-hero card">
      <div class="model-hero-copy">
        <div class="model-badges">
          <span class="model-badge">Vibrato v${escapeHtml(model.version || "2.2")}</span>
          <span class="tag tag-license">Apache-2.0</span>
          <span class="tag">开放权重</span>
        </div>
        <h2>一个为歌声训练的<br/><span>专用声学模型</span></h2>
        <p>Vibrato 是一个多任务 1D 卷积网络，在 20 位歌手的 8.8 小时 VocalSet 录音上训练。VOXA 只取它的共享编码器<strong>和音色回归头</strong>，把 0.25 秒的声音片段变成五个相对音色指数。</p>
        <div class="model-facts">
          <div><strong>269,464</strong><span>原始模型参数</span></div>
          <div><strong>${localParams}</strong><span>本机推理参数</span></div>
          <div><strong>${windowMs} ms</strong><span>分析窗口 @ 16 kHz</span></div>
          <div><strong>8.8 h</strong><span>VocalSet 训练时长</span></div>
        </div>
        <div class="model-links">
          <a class="btn btn-ghost btn-sm" href="https://huggingface.co/Vibrato-ai/vibrato-v2" target="_blank" rel="noopener noreferrer">${icon("book", 16)} 在 Hugging Face 查看模型</a>
        </div>
      </div>
      <div class="model-hero-art" aria-hidden="true">
        <div class="model-art-caption">RAW AUDIO <span>→</span> QUALITY HEAD</div>
        <div class="model-wave">
          ${Array.from({ length: 32 }, (_, i) => {
            const value = 16 + Math.round(Math.abs(Math.sin(i * 0.47)) * 48 + ((i * 13) % 17));
            return `<span style="height:${Math.min(96, value)}%"></span>`;
          }).join("")}
        </div>
        <div class="model-art-dims">
          ${["明亮", "气息", "支撑", "紧张"].map((label, i) => `<span><i style="--i:${i}"></i>${label}</span>`).join("")}
        </div>
        <div class="model-art-foot">${icon("wave", 14)} 0.25 s · 4,000 samples · 16 kHz</div>
      </div>
    </article>

    <div class="model-grid">
      <section class="r2-card card">
        <div class="card-heading">
          <div>
            <span class="eyebrow">HELD-OUT SINGERS</span>
            <h3>它在哪些维度靠谱</h3>
          </div>
          <span class="mini-label">测试集 R²</span>
        </div>
        <div class="r2-list">${modelMetricRows(r2)}</div>
        <p class="card-note">数值越接近 1，模型对声学测量的预测越稳。稳定性输出在测试中只有 0.05，所以 VOXA 不用它给分，改用直接的音高离散度。整体音色 R² 约为 ${Number(model.validation?.mean_quality_r2 ?? 0.566).toFixed(2)}。</p>
      </section>

      <section class="flow-card card">
        <div class="card-heading">
          <div>
            <span class="eyebrow">HOW A TAKE BECOMES FEEDBACK</span>
            <h3>从声音到建议的四步</h3>
          </div>
        </div>
        <ol class="flow-list">
          <li><span class="flow-number">01</span><div><strong>本机采集</strong><p>关闭回声消除、降噪与自动增益，保留原始麦克风波形。</p></div></li>
          <li><span class="flow-number">02</span><div><strong>切出声音</strong><p>重采样到 16 kHz，选出最多 5 个 0.25 秒的有声片段。</p></div></li>
          <li><span class="flow-number">03</span><div><strong>Vibrato 读音色</strong><p>共享编码器 + 音色回归头，输出明亮度、气息感、紧张度与支撑力。</p></div></li>
          <li><span class="flow-number">04</span><div><strong>VOXA 算分数与建议</strong><p>加入 YIN 音高、HNR、包络与起音指标，按每项训练的规则生成问题与下一步。</p></div></li>
        </ol>
      </section>
    </div>

    <section class="scope-grid">
      <article class="scope-card card scope-used">
        <div class="scope-head"><span class="scope-icon">${icon("check", 19)}</span><h3>实际用到的</h3></div>
        <ul>
          <li><strong>明亮度、气息感、紧张度、支撑力</strong>：进入共鸣咬字与声带闭合的评分；音调训练只把它当音色参考。</li>
          <li><strong>YIN 音高追踪</strong>：直接测量音准、音高离散度与尾音偏移。</li>
          <li><strong>本机 DSP</strong>：气流包络、HNR 估算、音节峰、起音速度与持续时长。</li>
          <li><strong>进阶练习与歌曲跟练</strong>：音阶/琶音/长音按音高逐音比对，歌曲跟练按音符轨道逐句报告，并叠加 Vibrato 的音色观察；跟唱得分以音高和完成度为主。</li>
          <li><strong>声学细项</strong>：F1/F2 共振峰、Jitter/Shimmer 与 CPPS 类似值只作补充观察，不进入主评分。</li>
        </ul>
      </article>
      <article class="scope-card card scope-unused">
        <div class="scope-head"><span class="scope-icon">${icon("close", 19)}</span><h3>刻意不用的</h3></div>
        <ul>
          <li><strong>稳定性输出</strong>：R² 仅 0.05，改用直接的音高离散度。</li>
          <li><strong>声型 / 音区、技术分类与元音分类头</strong>：部分类别训练样本不足，对新手声音也缺少验证；不把它们变成“结论”。</li>
          <li><strong>歌词对错</strong>：咬字反馈只基于声学起音与音节峰，不核对具体汉字。</li>
          <li><strong>自动旋律提取、歌词 ASR、节奏/情绪识别</strong>：歌曲跟练需要音符文件，这些能力暂未做，避免把未经验证的输出包装成结论。</li>
        </ul>
      </article>
    </section>

    <section class="model-bottom-grid">
      <article class="limits-card card">
        <div class="card-heading">
          <div>
            <span class="eyebrow">HONEST LIMITS</span>
            <h3>它还不能做什么</h3>
          </div>
        </div>
        <ul class="limit-list">
          <li>训练集是 20 位专业歌手（VocalSet），对初学者与业余声音的泛化没有被验证。</li>
          <li>音色指数是训练语料内的相对值，不是绝对声压，也不是医学指标。</li>
          <li>评分规则由本应用设计，用来提供练习方向，不是听力测试的金标准。</li>
          <li>不能替代声乐老师，也不能诊断声带疾病。持续沙哑、疼痛时请先看医生。</li>
          <li>尚未招募真实声乐老师完成盲评校准；<code>tools/calibration</code> 工具包描述的是待执行流程。</li>
        </ul>
      </article>
      <article class="privacy-large card">
        <div class="card-heading">
          <div>
            <span class="eyebrow">PRIVATE BY DESIGN</span>
            <h3>你的声音，留在你这里</h3>
          </div>
        </div>
        <div class="privacy-large-icon">${icon("shield", 36)}</div>
        <p>录音只会被送到本机的分析线程。模型权重由本地静态文件提供，音频、特征与结果都不会发往任何服务器。</p>
        <div class="privacy-tags">
          <span>${icon("check", 14)} 无上传</span>
          <span>${icon("check", 14)} 无账号</span>
          <span>${icon("check", 14)} 无追踪</span>
        </div>
      </article>
    </section>

    <section class="attribution card">
      <div>
        <span class="eyebrow">CREDITS</span>
        <p><strong>Vibrato v2.2</strong> · Vibrato-ai / Anycompany LLC · Apache-2.0。训练数据：VocalSet（Wilkins et al., ISMIR 2018，CC BY 4.0）。本应用的 DSP 与评分规则为独立实现。</p>
      </div>
      <div class="attribution-links">
        <a class="text-link" href="https://huggingface.co/Vibrato-ai/vibrato-v2" target="_blank" rel="noopener noreferrer">模型仓库 ${icon("arrowRight", 14)}</a>
        <a class="text-link" href="https://zenodo.org/records/1492453" target="_blank" rel="noopener noreferrer">VocalSet ${icon("arrowRight", 14)}</a>
      </div>
    </section>
    ${pageFooter()}
  </div>`;
}

export function notFoundView() {
  return `<div class="page not-found-page">
    <div class="not-found-card card">
      <span class="not-found-icon">${icon("info", 30)}</span>
      <span class="eyebrow">LOST IN THE ROOM</span>
      <h1>这条声音轨迹没找到</h1>
      <p>可能链接已经失效，或者这份记录已被清空。</p>
      <div class="empty-actions">
        <a class="btn btn-accent" href="#/home">${icon("home", 17)} 回到训练台</a>
        <a class="btn btn-ghost" href="#/history">${icon("history", 17)} 打开声音档案</a>
      </div>
    </div>
  </div>`;
}
