/**
 * Views for Practice Lab (pitch exercises + ear training) and Song Practice.
 * Event wiring lives in app.js; these builders are pure string templates.
 */

import { icon } from "./icons.js";
import { NOTE_OPTIONS } from "./exercises.js";
import { escapeHtml, chartSvg } from "./charts.js";
import {
  LAB_MODES,
  PRACTICE_TASKS,
  EAR_QUESTION_TYPES,
  targetNotesForLabMode,
  noteIdToMidi,
  buildEarPatternTargets,
} from "./practice.js";
import {
  backControl,
  micStatusChip,
  pageFooter,
  takePanelHtml,
} from "./views.js";

const MODE_START_LABELS = {
  scale: "开始跟唱",
  arpeggio: "开始跳唱",
  vibrato: "开始长音",
  range: "开始音域滑梯",
};

const EAR_PROMPTS = {
  interval: "听两个音，判断它们之间的音程。",
  degree: "先听一段 C 大调音阶，再听目标音；判断它属于第几级。",
};

function formatSeconds(value) {
  const total = Math.max(0, Math.round(Number(value) || 0));
  const minutes = Math.floor(total / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function phaseLabel(phase) {
  if (phase === "preparing") return "正在开启麦克风";
  if (phase === "countdown") return "准备开始";
  if (phase === "recording") return "正在录音";
  if (phase === "analyzing") return "正在分析";
  if (phase === "error") return "这次没有拿到结果";
  return "练习";
}

function taskForLabMode(mode, lab) {
  if (mode === "ear") return PRACTICE_TASKS["lab-ear"];
  return PRACTICE_TASKS[LAB_MODES[mode]?.taskId || "lab-scale"] || PRACTICE_TASKS["lab-scale"];
}

function labModeForFlow(state) {
  if (state.flow?.mode) return state.flow.mode;
  return state.lab?.tab === "ear" ? "ear" : state.lab?.pitchMode || "scale";
}

function practiceTaskForState(state) {
  if (state.flow?.kind === "song") return PRACTICE_TASKS.song;
  return taskForLabMode(labModeForFlow(state), state.lab);
}

/* --------------------------------------------------------------- page header */

function labHeader() {
  return `<div class="back-row">
      <a class="back-link" href="#/home">${icon("arrowLeft", 16)} 训练台</a>
      <span class="header-step">VOICE LAB</span>
    </div>
    <header class="page-head">
      <div>
        <div class="eyebrow">ADVANCED PRACTICE <span class="dot-sep"></span> LISTEN · SING · EXPLORE</div>
        <h1>进阶练习</h1>
        <p class="page-sub">从单个音出发，走到音阶、颤音、听辨和整首歌。每一样都只多走半步。</p>
      </div>
      <div class="head-aside">
        <span class="quiet-chip">${icon("shield", 15)} 本地分析</span>
        <span class="quiet-chip">${icon("headphones", 15)} 建议戴耳机</span>
      </div>
    </header>`;
}

function songHeader() {
  return `<div class="back-row">
      <a class="back-link" href="#/home">${icon("arrowLeft", 16)} 训练台</a>
      <span class="header-step">SONG PRACTICE</span>
    </div>
    <header class="page-head">
      <div>
        <div class="eyebrow">SONG PRACTICE <span class="dot-sep"></span> IMPORT · SING · REVIEW</div>
        <h1>歌曲跟练</h1>
        <p class="page-sub">用你自己的音频和音符文件练习。逐句看音准，再把声音状态叠回歌声里。</p>
      </div>
      <div class="head-aside">
        <span class="quiet-chip">${icon("shield", 15)} 文件不上传</span>
        <span class="quiet-chip">${icon("headphones", 15)} 请戴耳机</span>
      </div>
    </header>`;
}

/* ---------------------------------------------------------------- lab tabs */

function labTabs(lab) {
  const pitchActive = lab.tab !== "ear";
  return `<div class="lab-tabs" role="tablist" aria-label="进阶练习分类">
    <button class="lab-tab ${pitchActive ? "is-active" : ""}" type="button" role="tab"
      aria-selected="${pitchActive}" data-action="lab-tab" data-tab="pitch">
      ${icon("tuning", 17)} 音高实验室
    </button>
    <button class="lab-tab ${!pitchActive ? "is-active" : ""}" type="button" role="tab"
      aria-selected="${!pitchActive}" data-action="lab-tab" data-tab="ear">
      ${icon("music", 17)} 练耳
    </button>
  </div>`;
}

/* ------------------------------------------------------------- pitch lab prep */

function targetPillsForPitchLab(mode, rootId) {
  if (mode === "range") {
    return `<div class="practice-target-pills">
      <span class="note-pill">低音</span>
      <span class="pill-arrow">${icon("arrowRight", 15)}</span>
      <span class="note-pill">高音</span>
    </div>`;
  }
  const notes = targetNotesForLabMode(mode, noteIdToMidi(rootId), {});
  return `<div class="practice-target-pills">
    ${notes
      .map(
        (note, index) =>
          `<span class="note-pill ${mode === "vibrato" ? "is-long" : ""}" style="--pill-index:${index}">
            <strong>${escapeHtml(note.text || "")}</strong><small>${escapeHtml(midiName(note.midi))}</small>
          </span>`
      )
      .join("")}
  </div>`;
}

function midiName(midi) {
  const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const value = Math.round(Number(midi));
  if (!Number.isFinite(value)) return "—";
  return `${names[((value % 12) + 12) % 12]}${Math.floor(value / 12) - 1}`;
}

function modeButtons(lab) {
  const current = lab.pitchMode;
  return `<div class="lab-mode-row" role="tablist" aria-label="音高练习方式">
    ${Object.values(LAB_MODES)
      .map((mode) => {
        const task = PRACTICE_TASKS[mode.taskId];
        const active = current === mode.id;
        return `<button class="lab-mode-btn ${active ? "is-active" : ""}" type="button" role="tab"
          aria-selected="${active}" data-action="lab-mode" data-mode="${mode.id}"
          style="--accent:${task.accent};--accent-rgb:${task.accentRgb}">
          ${icon(task.icon, 17)} <span>${mode.short}</span>
        </button>`;
      })
      .join("")}
  </div>`;
}

function rootPicker(state) {
  const current = NOTE_OPTIONS.find((note) => note.id === state.labRoot) || NOTE_OPTIONS[4];
  return `<div class="field">
    <label for="lab-root-select">根音</label>
    <div class="select-wrap">
      <select id="lab-root-select" data-change="lab-root">
        ${NOTE_OPTIONS.map(
          (note) =>
            `<option value="${note.id}" ${note.id === current.id ? "selected" : ""}>${note.name} · ${note.solfege} · ${note.hz.toFixed(1)} Hz</option>`
        ).join("")}
      </select>
      ${icon("chevronDown", 16)}
    </div>
  </div>`;
}

function labPitchPrep(state) {
  const lab = state.lab;
  const mode = LAB_MODES[lab.pitchMode] || LAB_MODES.scale;
  const task = PRACTICE_TASKS[mode.taskId];
  const isRange = mode.id === "range";
  return `
    ${modeButtons(lab)}
    <div class="practice-workbench">
      <aside class="practice-guide card">
        <span class="eyebrow">HOW TO</span>
        <h2>${escapeHtml(mode.name)}</h2>
        <p class="practice-guide-desc">${escapeHtml(mode.description)}</p>
        <div class="practice-guide-steps">
          ${mode.guide
            .map(
              (step, index) => `<div class="practice-guide-step">
                <span>0${index + 1}</span><p>${escapeHtml(step)}</p>
              </div>`
            )
            .join("")}
        </div>
        <div class="safety-note">
          <span>${icon("shield", 18)}</span>
          <p>任何练习都以不疼、不紧为前提。如果喉咙疼痛、说话变哑或高音明显吃力，请立刻停下来休息。</p>
        </div>
      </aside>
      <article class="practice-card card" style="--accent:${task.accent};--accent-rgb:${task.accentRgb}">
        <div class="studio-head">
          <div>
            <span class="eyebrow">${escapeHtml(mode.english)}</span>
            <h2>${escapeHtml(mode.name)}</h2>
          </div>
          ${micStatusChip(state.permission)}
        </div>
        <div class="practice-target-box">
          <span class="eyebrow light">TARGETS</span>
          ${targetPillsForPitchLab(mode.id, state.labRoot)}
          <p class="field-hint">${isRange ? "这是一次近似音域测试，不是“高音考试”。" : "先听一遍目标旋律，再开始跟唱。"}</p>
        </div>
        ${
          state.permission === "denied"
            ? `<div class="studio-alert">
                <span>${icon("micOff", 19)}</span>
                <div><strong>麦克风还没有获得授权</strong><p>点击地址栏左侧的锁形图标，把“麦克风”改为“允许”，然后刷新页面。</p></div>
              </div>`
            : ""
        }
        <div class="practice-controls">
          ${isRange ? "" : rootPicker(state)}
          ${
            isRange
              ? `<div class="practice-control-note">${icon("wave", 16)} 从舒服的低音滑到高音，再滑回来；最长 8 秒</div>`
              : `<button class="btn btn-soft" type="button" data-action="lab-preview">${icon("volume", 17)} ${
                  mode.id === "vibrato" ? "试听参考音" : "试听旋律"
                }</button>`
          }
          <button class="btn btn-accent btn-lg" type="button" data-action="start-recording">
            ${icon("mic", 20)} ${MODE_START_LABELS[mode.id] || "开始跟唱"}
          </button>
        </div>
        <p class="studio-note">${icon("info", 14)} 点击后会先倒计时 3 秒；音频只在本机分析，不会上传。</p>
        <div class="studio-foot-row">
          <span>${icon("timer", 15)} 最长 ${Math.round(mode.maxDuration || 6.5)} 秒</span>
          <span class="foot-sep"></span>
          <span>${icon("shield", 15)} 本机计算</span>
          <span class="foot-sep"></span>
          <span>${icon("wave", 15)} YIN 音高追踪</span>
        </div>
      </article>
    </div>`;
}

/* ------------------------------------------------------------------- ear tab */

function earModeButtons(lab) {
  const current = lab.earMode;
  return `<div class="lab-mode-row ear-mode-row" role="tablist" aria-label="练耳方式">
    ${Object.values(EAR_QUESTION_TYPES)
      .map(
        (mode) => `<button class="lab-mode-btn ${current === mode.id ? "is-active" : ""}" type="button"
          role="tab" aria-selected="${current === mode.id}" data-action="ear-mode" data-mode="${mode.id}">
          ${icon(mode.id === "interval" ? "pulse" : mode.id === "degree" ? "tuning" : "music", 17)}
          <span>${mode.name}</span>
        </button>`
      )
      .join("")}
  </div>`;
}

function quizStats(lab, mode) {
  const stats = lab.quizStats?.[mode] || { answered: 0, correct: 0, streak: 0, bestStreak: 0 };
  return `<div class="quiz-stats">
    <span><strong>${stats.answered}</strong> 已答</span>
    <span><strong>${stats.correct}</strong> 正确</span>
    <span><strong>${stats.streak}</strong> 连对</span>
    <span><strong>${stats.bestStreak}</strong> 最佳</span>
  </div>`;
}

function earQuizContent(lab) {
  const mode = lab.earMode;
  const quiz = lab.quiz;
  const answered = Boolean(lab.quizAnswered);
  const selected = lab.quizAnswer == null ? null : String(lab.quizAnswer);
  const correct = Boolean(lab.quizCorrect);
  if (!quiz) {
    return `<article class="practice-card card practice-ear-card">
      <div class="studio-head">
        <div><span class="eyebrow">${escapeHtml(EAR_QUESTION_TYPES[mode].english)}</span><h2>${escapeHtml(EAR_QUESTION_TYPES[mode].name)}</h2></div>
        <span class="status-chip is-idle">${icon("headphones", 14)} 听觉练习</span>
      </div>
      <div class="quiz-empty">
        <span class="quiz-big-icon">${icon("headphones", 34)}</span>
        <h3>准备听一道题</h3>
        <p>用耳机听会更清楚；不需要麦克风。</p>
        <button class="btn btn-accent" type="button" data-action="ear-question-play">${icon("play", 17)} 播放题目</button>
      </div>
    </article>`;
  }
  const options = quiz.kind === "degree"
    ? quiz.options.map((value, index) => ({ value: String(value), label: quiz.optionLabels?.[index] || String(value) }))
    : quiz.options.map((value) => ({ value: String(value), label: String(value) }));
  const answerDisplay = quiz.kind === "degree"
    ? quiz.answerLabel || `${quiz.answer} ${quiz.degree}`
    : `${quiz.answer}（${quiz.interval.semitones} 个半音）`;
  return `<article class="practice-card card practice-ear-card">
    <div class="studio-head">
      <div>
        <span class="eyebrow">${escapeHtml(EAR_QUESTION_TYPES[mode].english)}</span>
        <h2>${escapeHtml(EAR_QUESTION_TYPES[mode].name)}</h2>
      </div>
      <span class="status-chip is-idle">${icon("headphones", 14)} 听觉练习</span>
    </div>
    ${quizStats(lab, mode)}
    <div class="quiz-prompt">
      <span class="quiz-round">听辨</span>
      <h3>${escapeHtml(EAR_PROMPTS[mode] || "")}</h3>
      <button class="btn btn-soft quiz-play-btn" type="button" data-action="ear-question-play">
        ${icon("volume", 18)} 播放题目
      </button>
    </div>
    ${
      quiz.kind === "degree"
        ? `<div class="quiz-degree-hint">${icon("info", 14)} 音阶从 Do 开始；目标音是 C 大调里的一个音。</div>`
        : ""
    }
    <div class="quiz-options ${quiz.kind === "degree" ? "is-degree" : ""}">
      ${options
        .map((option) => {
          const isAnswer = answered && option.value === String(quiz.answer);
          const isPicked = answered && selected === option.value;
          const classes = [
            "quiz-option",
            isAnswer ? "is-correct" : "",
            isPicked && !isAnswer ? "is-wrong" : "",
          ]
            .filter(Boolean)
            .join(" ");
          return `<button class="${classes}" type="button" data-action="ear-answer" data-answer="${escapeHtml(option.value)}" ${
            answered ? "disabled" : ""
          }>
            <span>${escapeHtml(option.label)}</span>
            ${isAnswer ? icon("check", 15) : ""}
            ${isPicked && !isAnswer ? icon("close", 15) : ""}
          </button>`;
        })
        .join("")}
    </div>
    ${
      answered
        ? `<div class="quiz-feedback ${correct ? "is-correct" : "is-wrong"}">
            <span class="quiz-feedback-icon">${icon(correct ? "check" : "info", 23)}</span>
            <div>
              <strong>${correct ? "答对了" : "这题先记下来"}</strong>
              <p>正确答案：${escapeHtml(answerDisplay)}。${correct ? "耳朵已经抓到这个关系了。" : "再听一遍，注意两个音之间的距离。"}</p>
            </div>
          </div>
          <div class="quiz-actions">
            <button class="btn btn-accent" type="button" data-action="ear-question-next">${icon("arrowRight", 17)} 下一题</button>
            <button class="btn btn-ghost" type="button" data-action="ear-question-play">${icon("volume", 16)} 再听一遍</button>
          </div>`
        : `<div class="quiz-actions">
            <span class="quiz-hint">${icon("info", 14)} 先听，再选；不需要唱出来。</span>
          </div>`
    }
  </article>`;
}

function earSingbackContent(lab, state) {
  const pattern = lab.earPattern?.length
    ? lab.earPattern
    : buildEarPatternTargets(noteIdToMidi(state.labRoot));
  return `<article class="practice-card card practice-ear-card">
    <div class="studio-head">
      <div>
        <span class="eyebrow">SING-BACK</span>
        <h2>旋律模唱</h2>
      </div>
      ${micStatusChip(state.permission)}
    </div>
    <p class="practice-guide-desc">系统生成 4 个音。先听两遍，再用“啊——”或唱名把它们按顺序唱回来。</p>
    <div class="practice-target-box ear-target-box">
      <span class="eyebrow light">LISTEN, THEN SING</span>
      <div class="practice-target-pills">
        ${pattern
          .map(
            (note) => `<span class="note-pill"><strong>${escapeHtml(note.text || "")}</strong><small>${escapeHtml(midiName(note.midi))}</small></span>`
          )
          .join("")}
      </div>
    </div>
    <div class="practice-controls">
      <button class="btn btn-soft" type="button" data-action="ear-pattern-play">${icon("volume", 17)} 试听旋律</button>
      <button class="btn btn-ghost" type="button" data-action="ear-pattern-new">${icon("refresh", 16)} 换一条</button>
      <button class="btn btn-accent btn-lg" type="button" data-action="start-recording">${icon("mic", 20)} 开始模唱</button>
    </div>
    <p class="studio-note">${icon("info", 14)} 建议戴耳机。录音、音高和结果都只在本机处理。</p>
  </article>`;
}

function labEarPrep(state) {
  const lab = state.lab;
  const mode = lab.earMode || "interval";
  const modeCopy =
    mode === "singback"
      ? {
          title: "旋律模唱",
          english: "SING-BACK",
          description: "听一条短旋律，再把它唱回来。练习的是耳朵记住旋律方向，而不是音色或音量。",
          guide: [
            "先试听整条旋律，注意它往上还是往下走。",
            "开始后先用“啊——”模唱，不需要歌词。",
            "如果只唱对了前两个音，先练前两个音，再连起来。",
          ],
        }
      : {
          title: EAR_QUESTION_TYPES[mode].name,
          english: EAR_QUESTION_TYPES[mode].english,
          description:
            mode === "interval"
              ? "不用唱，只用听。辨认两个音之间是大二度、大三度、纯五度还是八度。"
              : "先听 C 大调音阶，再听目标音，判断它是第几级。级数就是它在音阶里的位置。",
          guide: [
            "戴上耳机，先完整听一遍题目。",
            "音程题听两个音的高低距离；级数题先记住音阶的起点 Do。",
            "答完马上再听一遍，把正确答案的声音记下来。",
          ],
        };
  return `
    ${earModeButtons(lab)}
    <div class="practice-workbench">
      <aside class="practice-guide card">
        <span class="eyebrow">EARS ON</span>
        <h2>${escapeHtml(modeCopy.title)}</h2>
        <p class="practice-guide-desc">${escapeHtml(modeCopy.description)}</p>
        <div class="practice-guide-steps">
          ${modeCopy.guide
            .map(
              (step, index) => `<div class="practice-guide-step"><span>0${index + 1}</span><p>${escapeHtml(step)}</p></div>`
            )
            .join("")}
        </div>
        <span class="quiet-chip">${icon("shield", 15)} 不需要麦克风</span>
      </aside>
      ${mode === "singback" ? earSingbackContent(lab, state) : earQuizContent(lab)}
    </div>`;
}

/* ------------------------------------------------------------ recording stage */

function countdownCueFor(task, state) {
  if (state.flow?.kind === "song") return "戴好耳机，准备跟唱";
  if (state.flow?.mode === "range") return "从舒服的低音开始，准备往上滑";
  if (state.flow?.mode === "vibrato") return "选好一个舒服的音，准备发“啊——”";
  if (state.flow?.mode === "ear") return "把刚才的旋律记在心里，准备模唱";
  return "听好目标音，准备开口";
}

function stageStatusChip(phase) {
  if (phase === "recording") {
    return `<span class="status-chip is-recording"><span class="rec-dot"></span>录音中</span>`;
  }
  if (phase === "analyzing") {
    return `<span class="status-chip is-idle">${icon("cpu", 14)} 本机计算</span>`;
  }
  if (phase === "preparing") {
    return `<span class="status-chip is-idle"><span class="status-dot"></span>等待权限</span>`;
  }
  if (phase === "countdown") {
    return `<span class="status-chip is-ready"><span class="status-dot"></span>麦克风已开启</span>`;
  }
  return `<span class="status-chip is-error"><span class="status-dot"></span>未保存</span>`;
}

function stageInner(task, state, isSong) {
  const phase = state.phase;
  if (phase === "preparing") {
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
  if (phase === "countdown") {
    return `<div class="studio-stage center-stage countdown-stage">
      <div class="countdown-orb" style="--accent:${task.accent}">
        <span class="orb-ring orb-ring-one"></span><span class="orb-ring orb-ring-two"></span><span class="orb-ring orb-ring-three"></span>
        <div class="orb-core">
          <span class="orb-kicker">GET READY</span>
          <strong id="countdown-number">${state.countdown || 3}</strong>
          <span class="orb-label">秒后开始</span>
        </div>
      </div>
      <p class="countdown-cue">${escapeHtml(countdownCueFor(task, state))}</p>
      <button class="btn btn-ghost" type="button" data-action="cancel-flow">取消</button>
    </div>`;
  }
  if (phase === "recording") {
    const flow = state.flow || {};
    const maxDuration = Math.max(0.1, Number(flow.maxDuration) || 6);
    const isRange = flow.mode === "range";
    return `<div class="recording-top">
        <span class="rec-status"><span class="rec-dot"></span>${isSong ? "跟唱中" : "录音中"}</span>
        <div class="rec-timer"><strong id="practice-time">0.0</strong><span>秒</span></div>
        <span class="rec-target">${escapeHtml(flow.label || task.name)}</span>
      </div>
      <div class="rec-progress">
        <div class="rec-progress-head"><span id="practice-progress-left">0.0 秒</span><span>最长 ${maxDuration.toFixed(0)} 秒</span></div>
        <div class="rec-progress-track"><div class="rec-progress-fill" id="practice-progress-fill"></div></div>
        <div class="rec-progress-foot"><span id="practice-progress-status">${isRange ? "轻轻滑动，保持放松" : "跟着音高轨道，稳住每个落点"}</span><span>${Math.round(maxDuration)} 秒后自动结束</span></div>
      </div>
      ${
        isSong
          ? `<div class="practice-current-line" id="practice-current-line">准备跟唱…</div>`
          : ""
      }
      <div class="practice-lane-wrap">
        <canvas id="practice-canvas" class="practice-canvas" aria-label="实时音高轨道"></canvas>
        <div class="live-badge">${icon("wave", 14)} 实时音高</div>
      </div>
      <div class="practice-readout">
        <div><span>当前目标</span><strong id="practice-current-target">—</strong></div>
        <div><span>检测到</span><strong id="practice-live-note">—</strong><small id="practice-live-cents">等待发声</small></div>
      </div>
      <div class="recording-cue">${icon("quote", 15)} ${
        isRange
          ? "从低到高，滑到舒服的高音就停；不要硬顶。"
          : isSong
            ? "耳机里是伴奏，注意力放在自己的音高和每句最后一个音。"
            : "先唱稳，再考虑音量；每个音都提前想好落点。"
      }</div>
      <div class="recording-actions">
        <button class="btn btn-ghost" type="button" data-action="cancel-flow">取消本次</button>
        <button class="btn btn-accent" type="button" data-action="stop-recording">${icon("check", 18)} 结束并分析</button>
      </div>`;
  }
  if (phase === "analyzing") {
    const progress = state.analysis || { ratio: 0.02, label: "正在准备分析…" };
    return `<div class="studio-stage center-stage analyzing-stage">
      <div class="loading-orb" style="--accent:${task.accent}">
        <span class="orb-ring orb-ring-one"></span><span class="orb-ring orb-ring-two"></span><span class="orb-ring orb-ring-three"></span>
        <div class="orb-core"><span class="orb-kicker">ANALYZING</span><strong class="orb-wave">${icon("wave", 40)}</strong><span class="orb-label">本机声学模型</span></div>
      </div>
      <h3>正在听这一遍</h3>
      <p>音高、音色和逐句结果正在本机计算；音频不会上传。</p>
      <div class="analysis-progress">
        <div class="analysis-progress-head"><span id="analysis-label">${escapeHtml(progress.label)}</span><strong id="analysis-percent">${Math.round(progress.ratio * 100)}%</strong></div>
        <div class="analysis-progress-track"><div id="analysis-bar" style="width:${(progress.ratio * 100).toFixed(0)}%"></div></div>
      </div>
      <div class="analysis-steps">
        <span>${icon("pulse", 14)} 音高</span>
        <span>${icon("wave", 14)} 逐句</span>
        <span>${icon("sparkles", 14)} 共鸣</span>
        <span>${icon("cpu", 14)} 音色模型</span>
      </div>
    </div>`;
  }
  const error = state.error || {
    title: "这次没有拿到有效结果",
    message: "可能是录音太短，或者没有检测到稳定的嗓音。",
    tips: ["离麦克风约一拳距离", "用正常音量再试一次", "在安静一点的环境里录音"],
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
    </div>
  </div>`;
}

function practiceStageView(task, state, isSong) {
  return `<div class="page practice-page" style="--accent:${task.accent};--accent-rgb:${task.accentRgb}">
    <div class="back-row">
      <button class="back-link as-button" type="button" data-action="cancel-flow">${icon("arrowLeft", 16)} 取消并返回</button>
      <span class="header-step">${isSong ? "SONG PRACTICE" : "VOICE LAB"}</span>
    </div>
    <div class="practice-stage-wrap">
      <article class="practice-stage-card card" style="--accent:${task.accent};--accent-rgb:${task.accentRgb}">
        <div class="studio-head">
          <div>
            <span class="eyebrow">${escapeHtml(task.english)} <span class="dot-sep"></span> ${phaseLabel(state.phase)}</span>
            <h2>${state.phase === "error" ? "重新来一次" : task.name}</h2>
          </div>
          ${stageStatusChip(state.phase)}
        </div>
        ${stageInner(task, state, isSong)}
      </article>
    </div>
    ${pageFooter()}
  </div>`;
}

/* ------------------------------------------------------------- lab range view */

export function labRangeView(result, options = {}) {
  const task = PRACTICE_TASKS["lab-range"] || {
    accent: "#7fb8ff",
    accentRgb: "127, 184, 255",
    name: "音域滑梯",
  };
  const advanced = result.advanced;
  const take = options.take || null;
  return `<div class="page range-page" style="--accent:${task.accent};--accent-rgb:${task.accentRgb}">
    <div class="report-topbar">
      ${backControl({ action: "retrain", taskId: "lab-range", label: "返回练习准备" })}
      <div class="report-meta">
        <span class="meta-chip">${icon("history", 14)} 本次测量</span>
        <span class="meta-chip">${icon("shield", 14)} 不分高下</span>
      </div>
    </div>
    <header class="page-head">
      <div>
        <div class="eyebrow">RANGE RESULT <span class="dot-sep"></span> ${escapeHtml(task.english || "RANGE GLISSANDO")}</div>
        <h1>这一次，声音走到了哪里</h1>
        <p class="page-sub">这只是当前能够稳定触达的近似音域，不是“高音能力”的评判，更不是声音价值的排序。</p>
      </div>
    </header>
    <section class="range-hero card">
      <div class="range-endpoint">
        <span>低音端</span>
        <strong>${escapeHtml(result.lowName || "—")}</strong>
        <small>${Number.isFinite(result.lowHz) ? `${result.lowHz.toFixed(1)} Hz` : ""}</small>
      </div>
      <div class="range-middle">
        <span class="eyebrow light">APPROXIMATE RANGE</span>
        <strong>${escapeHtml(String(result.rangeOctaves ?? "—"))}<small> 个八度</small></strong>
        <span>${escapeHtml(String(result.rangeSemitones ?? "—"))} 个半音</span>
      </div>
      <div class="range-endpoint">
        <span>高音端</span>
        <strong>${escapeHtml(result.highName || "—")}</strong>
        <small>${Number.isFinite(result.highHz) ? `${result.highHz.toFixed(1)} Hz` : ""}</small>
      </div>
    </section>
    <div class="report-grid">
      <div class="report-col-main">
        <section class="chart-card card">
          <div class="card-heading">
            <div><span class="eyebrow">VOICE TRACE</span><h3>这一次的音高轨迹</h3></div>
            <span class="mini-label">滑梯录音</span>
          </div>
          <div class="chart-wrap">${chartSvg(result.chart, task.accent)}</div>
          <p class="chart-caption">${icon("info", 14)} 曲线越高代表音越高；只取稳定发声的部分估计大致范围。</p>
        </section>
        <section class="report-section">
          <div class="section-heading compact">
            <div><span class="eyebrow">NEXT TIME</span><h2>下一次这样测</h2></div>
            <span class="mini-label">不追求更高</span>
          </div>
          <div class="plan-card card">
            ${[
              {
                title: "保持同样的起点",
                detail: "每次从同一个舒服的低音开始，再用同样的“呜”或“啊”滑动，结果才方便比较。",
              },
              {
                title: "只到舒服的上限",
                detail: "碰到挤压、疼痛或明显费力的音就停。音域测试属于频繁练习，最多一周测一次。",
              },
              {
                title: "把范围带进练习",
                detail: "优先练习音域中间那段最稳定的区域；高音和低音都从两端慢慢向外扩，不要一次拉到底。",
              },
            ]
              .map(
                (item, index) => `<div class="plan-item">
                  <span class="plan-number">${index + 1}</span>
                  <div><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.detail)}</p></div>
                </div>`
              )
              .join("")}
          </div>
        </section>
      </div>
      <div class="report-col-side">
        ${
          advanced
            ? `<section class="acoustic-card card">
                <div class="card-heading">
                  <div><span class="eyebrow">ACOUSTIC DETAILS</span><h3>声学细项</h3></div>
                  <span class="mini-label">补充观察</span>
                </div>
                ${advancedRowsHtml(advanced)}
              </section>`
            : ""
        }
        <section class="range-note-card card">
          <span class="eyebrow">A LITTLE REMINDER</span>
          <h3>音域不是一个分数</h3>
          <p>它随当天状态、睡眠、嗓子开合和测量方法变化。你不需要为了数字更大，去唱不舒服的音。</p>
          <button class="btn btn-accent" type="button" data-action="retrain" data-task="lab-range">${icon("refresh", 17)} 再测一次</button>
        </section>
      </div>
    </div>
    ${take ? `<div class="report-disclaimer">${icon("info", 17)}<p>本次录音和结果只在当前页面保留。需要留存时，请先下载录音和报告。</p></div>` : ""}
    ${take ? `<div class="take-panel-wrap">${takePanelHtml(take, result)}</div>` : ""}
    ${pageFooter()}
  </div>`;
}

function advancedRowsHtml(advanced) {
  const rows = [];
  if (advanced.formants?.f1 || advanced.formants?.f2) {
    rows.push(["共振峰 F1 / F2", `${advanced.formants.f1 ? `${Math.round(advanced.formants.f1)} Hz` : "—"} / ${advanced.formants.f2 ? `${Math.round(advanced.formants.f2)} Hz` : "—"}`]);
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
      ([label, value]) => `<div class="acoustic-row"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`
    )
    .join("")}</div>
    <p class="field-hint">这些是本机估算的补充指标，不代表医学测量，也不参与本次音域范围。</p>`;
}

/* ----------------------------------------------------------------- song prep */

function formatSongMeta(song) {
  const chart = song.chart;
  if (!chart) return { title: "还没有导入歌曲", artist: "" };
  return {
    title: chart.title || chart.fileName || "未命名歌曲",
    artist: chart.artist || "",
  };
}

function fileUploadMarkup({ id, kind, title, hint, accept, fileName, busy }) {
  return `<label class="file-drop" for="${id}">
    <span class="file-drop-icon">${icon(kind === "notes" ? "music" : "headphones", 22)}</span>
    <span class="file-drop-copy">
      <strong>${escapeHtml(title)}</strong>
      <small>${escapeHtml(hint)}</small>
      <span class="file-name">${busy ? "正在读取…" : escapeHtml(fileName || "尚未选择文件")}</span>
    </span>
    <span class="file-drop-action">${icon("plus", 16)} 选择</span>
    <input id="${id}" type="file" accept="${escapeHtml(accept)}" data-change="song-${kind}" />
  </label>`;
}

function songImportCard(state) {
  const song = state.song || {};
  const chart = song.chart;
  const meta = formatSongMeta(song);
  const trackCount = song.tracks?.length || 0;
  const trackSelect =
    trackCount > 1
      ? `<div class="field">
          <label for="song-track-select">MIDI 轨道</label>
          <div class="select-wrap">
            <select id="song-track-select" data-change="song-track">
              ${song.tracks
                .map(
                  (track, index) =>
                    `<option value="${index}" ${index === song.trackIndex ? "selected" : ""}>${escapeHtml(
                      track.name || `轨道 ${index + 1}`
                    )} · ${track.noteCount} 个音</option>`
                )
                .join("")}
            </select>
            ${icon("chevronDown", 16)}
          </div>
        </div>`
      : "";
  const segment = song.segment || { noteCount: 0, lineCount: 0, targets: [] };
  const audioReady = Boolean(song.audioDuration);
  return `<article class="card song-import-card">
    <div class="card-heading">
      <div>
        <span class="eyebrow">LOCAL FILES</span>
        <h3>导入你的练习材料</h3>
      </div>
      <span class="mini-label">${icon("shield", 14)} 只在本机读取</span>
    </div>
    <div class="file-grid">
      ${fileUploadMarkup({
        id: "song-notes-input",
        kind: "notes",
        title: "音符文件",
        hint: "UltraStar .txt / MIDI .mid / .midi",
        accept: ".txt,.mid,.midi,text/plain,audio/midi",
        fileName: song.noteFileName || "",
        busy: Boolean(song.noteLoading),
      })}
      ${fileUploadMarkup({
        id: "song-audio-file",
        kind: "audio",
        title: "伴奏音频（可选）",
        hint: "mp3 / wav / m4a / ogg",
        accept: "audio/*,.mp3,.wav,.m4a,.ogg",
        fileName: song.audioFileName || "",
        busy: Boolean(song.audioLoading),
      })}
    </div>
    ${
      song.importError
        ? `<div class="studio-alert"><span>${icon("info", 19)}</span><div><strong>这份文件没有读成功</strong><p>${escapeHtml(song.importError)}</p></div></div>`
        : ""
    }
    ${
      chart
        ? `<div class="song-meta-row">
            <div>
              <span class="eyebrow">NOW LOADED</span>
              <h2>${escapeHtml(meta.title)}</h2>
              <p>${meta.artist ? `${escapeHtml(meta.artist)} · ` : ""}${chart.source === "midi" ? "MIDI" : "UltraStar"}${chart.bpm ? ` · ${Number(chart.bpm).toFixed(0)} BPM` : ""}</p>
            </div>
            <span class="quiet-chip">${icon("music", 15)} ${chart.tracks?.[0]?.noteCount || 0} 个音</span>
          </div>
          ${chart.warnings?.length ? `<p class="field-hint">${icon("info", 14)} ${escapeHtml(chart.warnings[0])}</p>` : ""}
          <div class="song-controls">${trackSelect}
            <div class="field">
              <label for="song-offset">片段起点（秒）</label>
              <input id="song-offset" class="text-input" type="number" min="0" step="1" value="${escapeHtml(String(song.startSec ?? 0))}" data-change="song-offset" />
            </div>
            <div class="field">
              <label for="song-duration">分析时长</label>
              <div class="select-wrap">
                <select id="song-duration" data-change="song-duration">
                  <option value="30" ${song.durationSec === 30 ? "selected" : ""}>30 秒</option>
                  <option value="60" ${song.durationSec === 60 ? "selected" : ""}>60 秒</option>
                </select>
                ${icon("chevronDown", 16)}
              </div>
            </div>
          </div>
          <div class="segment-summary">
            <span>${icon("timer", 15)} 片段 ${formatSeconds(song.startSec)}–${formatSeconds(Number(song.startSec) + Number(song.durationSec))}</span>
            <span class="foot-sep"></span>
            <span>${segment.noteCount} 个目标音 · ${segment.lineCount} 句</span>
            ${
              audioReady
                ? `<span class="foot-sep"></span><span>${icon("headphones", 15)} 伴奏 ${formatSeconds(song.audioDuration)}</span>`
                : ""
            }
          </div>
          ${
            audioReady
              ? `<div class="song-audio-row">
                  <span class="audio-file-label">${icon("volume", 15)} ${escapeHtml(song.audioFileName || "伴奏已载入")}</span>
                  <button class="btn btn-ghost btn-sm" type="button" data-action="song-preview">${icon("play", 15)} 试听 8 秒</button>
                  <button class="btn btn-ghost btn-sm" type="button" data-action="song-stop-preview">${icon("stop", 14)} 停止</button>
                </div>`
              : `<p class="field-hint">${icon("info", 14)} 没有伴奏也可以清唱跟谱；导入音频后会自动与本机分析对齐。请戴耳机，避免伴奏串进麦克风。</p>`
          }
          <div class="song-start-row">
            <button class="btn btn-accent btn-lg" type="button" data-action="start-recording" ${
              segment.targets?.length ? "" : "disabled"
            }>${icon("mic", 20)} 开始跟练</button>
            <span class="studio-note">${icon("info", 14)} 每段最多 60 秒；长歌请用片段起点分段练习。</span>
          </div>
          ${
            segment.targets?.length
              ? `<p class="song-target-preview">目标第一句：${escapeHtml((segment.lines?.[0]?.text || "未命名乐句").slice(0, 60))}</p>`
              : `<div class="studio-alert"><span>${icon("info", 19)}</span><div><strong>这个片段里没有目标音</strong><p>换一个片段起点，或导入另一份音符文件。</p></div></div>`
          }`
        : `<div class="song-empty">
            <span class="empty-inline-icon">${icon("music", 26)}</span>
            <div><strong>先选一份音符文件</strong><p>音符文件决定目标旋律和逐句报告。音频是可选的，只负责伴奏。</p></div>
          </div>`
    }
    <p class="field-hint">${icon("shield", 14)} 请只导入你有权使用的音频与音符文件。文件不会上传，分析过程只在本机完成。</p>
  </article>`;
}

function songGuideCard() {
  return `<aside class="practice-guide card song-guide">
    <span class="eyebrow">BEFORE YOU SING</span>
    <h2>把一首歌，拆成一句</h2>
    <p class="practice-guide-desc">歌曲模式不做整首歌唱片评分。先挑 30–60 秒，跟着音符轨道把一句唱稳，再看逐句结果。</p>
    <div class="practice-guide-steps">
      ${[
        "音符文件给目标和乐句；音频给伴奏和速度。可以先只用音符文件清唱。",
        "戴耳机，让伴奏只进入耳朵，不进入麦克风。",
        "长歌从片段起点切开练；不要一上来就冲整首。",
      ]
        .map(
          (step, index) => `<div class="practice-guide-step"><span>0${index + 1}</span><p>${escapeHtml(step)}</p></div>`
        )
        .join("")}
    </div>
    <div class="safety-note"><span>${icon("shield", 18)}</span><p>如果唱歌时喉咙疼痛、明显沙哑或高音越来越紧，请停止并休息。声乐练习的底线是舒服。</p></div>
    <div class="guide-file-format">
      <span class="eyebrow">FORMATS</span>
      <strong>UltraStar .txt</strong>
      <p>一组 startBeat / length / pitch / lyric 的文稿，本机会换算成秒。</p>
      <strong>Standard MIDI .mid</strong>
      <p>支持 format 0/1，会自动忽略第 10 通道打击乐。</p>
      <p class="field-hint">${icon("info", 14)} 没有 UltraStar 谱面？可以用 <a class="text-link" href="https://github.com/rakuri255/UltraSinger" target="_blank" rel="noreferrer">UltraSinger</a> 从歌曲生成，或让音序器导出 MIDI。请只使用你有权使用的音乐。</p>
    </div>
  </aside>`;
}

function songPrep(state) {
  return `<div class="song-layout">
    ${songImportCard(state)}
    ${songGuideCard()}
  </div>`;
}

/* --------------------------------------------------------------------- exports */

export function labView(state) {
  const phase = state.phase || "prep";
  if (phase !== "prep") {
    const task = practiceTaskForState(state);
    return practiceStageView(task, state, false);
  }
  const lab = state.lab || {};
  const tab = lab.tab === "ear" ? "ear" : "pitch";
  return `<div class="page practice-page">
    ${labHeader()}
    ${labTabs(lab)}
    ${tab === "ear" ? labEarPrep(state) : labPitchPrep(state)}
    ${pageFooter()}
  </div>`;
}

export function songView(state) {
  const phase = state.phase || "prep";
  if (phase !== "prep") {
    const task = PRACTICE_TASKS.song;
    return practiceStageView(task, state, true);
  }
  return `<div class="page song-page">
    ${songHeader()}
    ${songPrep(state)}
    ${pageFooter()}
  </div>`;
}
