/** Self-contained SVG chart helpers (no charting library, no network). */

import { TASK_MAP, GRADE_COLORS } from "./exercises.js";

export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function number(value) {
  return Number.isFinite(value) ? value : 0;
}

export function radarSvg(rawScores = {}) {
  const cx = 160;
  const cy = 150;
  const radius = 86;
  const order = [
    { id: "breath", label: "气息", anchor: "middle" },
    { id: "resonance", label: "共鸣", anchor: "start" },
    { id: "closure", label: "闭合", anchor: "middle" },
    { id: "pitch", label: "音调", anchor: "end" },
  ];
  const scores = order.map((item) => {
    const value = rawScores[item.id];
    return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : null;
  });
  const hasData = scores.some((value) => value !== null);
  const pointAt = (index, fraction) => {
    const angle = -Math.PI / 2 + (index * Math.PI) / 2;
    return [
      cx + Math.cos(angle) * radius * fraction,
      cy + Math.sin(angle) * radius * fraction,
    ];
  };
  const polygon = (fraction) =>
    [0, 1, 2, 3].map((index) => pointAt(index, fraction).map((n) => n.toFixed(1)).join(",")).join(" ");

  const grid = [0.25, 0.5, 0.75, 1]
    .map(
      (fraction) =>
        `<polygon points="${polygon(fraction)}" class="radar-grid" />`
    )
    .join("");
  const axes = [0, 1, 2, 3]
    .map((index) => {
      const [x, y] = pointAt(index, 1);
      return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" class="radar-axis" />`;
    })
    .join("");
  const shapePoints = scores
    .map((value, index) => pointAt(index, (value ?? 0) / 100).map((n) => n.toFixed(1)).join(","))
    .join(" ");

  const labelMarkup = order
    .map((item, index) => {
      const value = scores[index];
      const valueText = value === null ? "—" : String(Math.round(value));
      if (index === 0) {
        return `<text x="${cx}" y="20" text-anchor="middle" class="radar-value">${valueText}</text>
          <text x="${cx}" y="39" text-anchor="middle" class="radar-label">${item.label}</text>`;
      }
      if (index === 2) {
        return `<text x="${cx}" y="${cy + radius + 27}" text-anchor="middle" class="radar-label">${item.label}</text>
          <text x="${cx}" y="${cy + radius + 45}" text-anchor="middle" class="radar-value">${valueText}</text>`;
      }
      if (index === 1) {
        return `<text x="${cx + radius + 14}" y="${cy - 2}" text-anchor="start" class="radar-label">${item.label}</text>
          <text x="${cx + radius + 14}" y="${cy + 16}" text-anchor="start" class="radar-value">${valueText}</text>`;
      }
      return `<text x="${cx - radius - 14}" y="${cy - 2}" text-anchor="end" class="radar-label">${item.label}</text>
        <text x="${cx - radius - 14}" y="${cy + 16}" text-anchor="end" class="radar-value">${valueText}</text>`;
    })
    .join("");

  const centerNote = hasData
    ? ""
    : `<text x="${cx}" y="${cy + 5}" text-anchor="middle" class="radar-empty">等待首次测评</text>`;

  return `<svg class="radar-svg" viewBox="0 0 320 300" role="img" aria-label="气息、共鸣、闭合、音调四维声音画像">
    <defs>
      <linearGradient id="radarFillGradient" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#61b9ff" stop-opacity=".5"/>
        <stop offset="100%" stop-color="#7fdc99" stop-opacity=".4"/>
      </linearGradient>
    </defs>
    ${grid}
    ${axes}
    ${hasData ? `<polygon points="${shapePoints}" fill="url(#radarFillGradient)" stroke="#ffe2bd" stroke-width="2" stroke-linejoin="round" />` : ""}
    ${scores
      .map((value, index) => {
        if (value === null) return "";
        const [x, y] = pointAt(index, value / 100);
        return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.2" fill="#fff3df" stroke="#101a22" stroke-width="1.5" />`;
      })
      .join("")}
    ${labelMarkup}
    ${centerNote}
  </svg>`;
}

export function sparklineSvg(values, accent = "#ffb15c") {
  const clean = (values || []).filter(Number.isFinite);
  if (!clean.length) {
    return `<svg class="sparkline" viewBox="0 0 120 34" aria-hidden="true"><line x1="3" y1="20" x2="117" y2="20" stroke="rgba(255,255,255,.14)" stroke-width="2" stroke-linecap="round" stroke-dasharray="2 6"/></svg>`;
  }
  const data = clean.length === 1 ? [clean[0], clean[0]] : clean;
  const width = 120;
  const height = 34;
  const min = Math.min(...data) - 4;
  const max = Math.max(...data) + 4;
  const points = data.map((value, index) => {
    const x = 4 + (index * (width - 8)) / (data.length - 1);
    const y = height - 4 - ((value - min) / Math.max(1, max - min)) * (height - 8);
    return [x, y];
  });
  const line = points
    .map((p, index) => `${index === 0 ? "M" : "L"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`)
    .join(" ");
  const area = `${line} L${points[points.length - 1][0].toFixed(1)} ${height} L${points[0][0].toFixed(1)} ${height} Z`;
  return `<svg class="sparkline" viewBox="0 0 120 34" preserveAspectRatio="none" aria-hidden="true">
    <path d="${area}" fill="${accent}" opacity=".10" />
    <path d="${line}" fill="none" stroke="${accent}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
    <circle cx="${points[points.length - 1][0].toFixed(1)}" cy="${points[points.length - 1][1].toFixed(1)}" r="2.8" fill="${accent}" stroke="#0b1319" stroke-width="1.4" />
  </svg>`;
}

export function scoreRingHtml(score, color, label = "") {
  const safeScore = Math.max(0, Math.min(100, Math.round(score)));
  return `<div class="score-ring" style="--ring-color:${color}">
    <svg viewBox="0 0 120 120" role="img" aria-label="${escapeHtml(label || `得分 ${safeScore} / 100`)}">
      <circle cx="60" cy="60" r="48" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="9" />
      <circle cx="60" cy="60" r="48" fill="none" stroke="var(--ring-color)" stroke-width="9" stroke-linecap="round"
        pathLength="100" stroke-dasharray="${safeScore} 100" transform="rotate(-90 60 60)" class="score-ring-progress" />
    </svg>
    <div class="score-ring-copy">
      <strong>${safeScore}</strong>
      <span>/ 100</span>
    </div>
  </div>`;
}

function niceStep(span, target = 4) {
  if (!(span > 0)) return 1;
  const rough = span / target;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rough)));
  const residual = rough / magnitude;
  if (residual >= 5) return 10 * magnitude;
  if (residual >= 2) return 5 * magnitude;
  if (residual >= 1) return 2 * magnitude;
  return magnitude;
}

function tickLabel(value, span) {
  if (Math.abs(value) >= 100 || span >= 50) return String(Math.round(value));
  return Number(value.toFixed(1)).toString();
}

/**
 * Report time-series chart.
 * @param {{kind:string,x:number[],y:number[],unit?:string,markers?:number[],band?:number}} chart
 */
export function chartSvg(chart, accent = "#61b9ff") {
  if (chart && chart.kind === "roll") return rollChartSvg(chart, accent);
  if (!chart || !Array.isArray(chart.x) || !chart.x.length) {
    return `<div class="chart-empty">这一遍还没有足够的数据生成轨迹图。</div>`;
  }
  const W = 680;
  const H = 264;
  const margin = { top: 20, right: 18, bottom: 34, left: 52 };
  const plotW = W - margin.left - margin.right;
  const plotH = H - margin.top - margin.bottom;
  const xs = chart.x.map(Number);
  const ys = chart.y.map(Number);
  const xMin = Math.min(...xs);
  const xMax = Math.max(...xs);
  const spanX = Math.max(0.1, xMax - xMin);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  let yMin;
  let yMax;
  let highlightBand = null;
  let referenceLine = null;
  if (chart.kind === "envelope") {
    yMin = Math.floor(minY - 3);
    yMax = Math.ceil(maxY + 3);
  } else if (chart.kind === "syllables") {
    yMin = 0;
    yMax = 100;
  } else if (chart.kind === "hnr") {
    yMin = 0;
    yMax = Math.max(32, Math.ceil(maxY + 3));
    referenceLine = { value: 12, label: "12 dB 参考" };
  } else if (chart.kind === "pitch") {
    const absMax = Math.max(chart.band || 50, Math.abs(minY) * 1.12, Math.abs(maxY) * 1.12);
    const rounded = Math.max(100, Math.ceil(absMax / 50) * 50);
    yMin = -rounded;
    yMax = rounded;
    highlightBand = { low: -(chart.band || 50), high: chart.band || 50 };
  } else {
    yMin = Math.floor(minY * 0.9);
    yMax = Math.ceil(maxY * 1.1);
  }
  if (!(yMax > yMin)) yMax = yMin + 1;
  const spanY = yMax - yMin;

  const px = (value) => margin.left + ((value - xMin) / spanX) * plotW;
  const py = (value) => margin.top + ((yMax - value) / spanY) * plotH;

  const stepY = niceStep(spanY, 4);
  const yTicks = [];
  for (let tick = Math.ceil(yMin / stepY) * stepY; tick <= yMax + 1e-6; tick += stepY) {
    yTicks.push(Number(tick.toFixed(6)));
  }
  const xStep = niceStep(spanX, 4);
  const xTicks = [];
  for (let tick = Math.ceil(xMin / xStep) * xStep; tick <= xMax + 1e-6; tick += xStep) {
    xTicks.push(Number(tick.toFixed(6)));
  }
  if (!xTicks.length) xTicks.push(xMin);

  const grid = yTicks
    .map((tick) => {
      const y = py(tick).toFixed(1);
      return `<line x1="${margin.left}" y1="${y}" x2="${W - margin.right}" y2="${y}" class="chart-grid-line" />
        <text x="${margin.left - 10}" y="${(Number(y) + 4).toFixed(1)}" text-anchor="end" class="chart-axis-text">${tickLabel(tick, spanY)}</text>`;
    })
    .join("");
  const xLabels = xTicks
    .map((tick) => {
      const x = px(tick).toFixed(1);
      return `<text x="${x}" y="${H - 10}" text-anchor="middle" class="chart-axis-text">${tickLabel(tick, spanX)}${chart.kind === "syllables" ? "" : "s"}</text>`;
    })
    .join("");

  const path = xs
    .map((x, index) => `${index === 0 ? "M" : "L"}${px(x).toFixed(1)} ${py(ys[index]).toFixed(1)}`)
    .join(" ");
  const area = `${path} L${px(xs[xs.length - 1]).toFixed(1)} ${py(yMin).toFixed(1)} L${px(xs[0]).toFixed(1)} ${py(yMin).toFixed(1)} Z`;

  const markers = (chart.markers || [])
    .filter((marker) => marker >= xMin && marker <= xMax)
    .map((marker) => {
      const x = px(marker).toFixed(1);
      return `<line x1="${x}" y1="${margin.top}" x2="${x}" y2="${margin.top + plotH}" class="chart-marker" />`;
    })
    .join("");

  const band = highlightBand
    ? `<rect x="${margin.left}" y="${py(highlightBand.high).toFixed(1)}" width="${plotW}" height="${(py(highlightBand.low) - py(highlightBand.high)).toFixed(1)}" fill="${accent}" opacity=".10" />
       <line x1="${margin.left}" y1="${py(0).toFixed(1)}" x2="${W - margin.right}" y2="${py(0).toFixed(1)}" stroke="rgba(255,255,255,.23)" stroke-width="1" stroke-dasharray="4 5" />`
    : "";
  const reference = referenceLine
    ? `<line x1="${margin.left}" y1="${py(referenceLine.value).toFixed(1)}" x2="${W - margin.right}" y2="${py(referenceLine.value).toFixed(1)}" stroke="rgba(255,255,255,.25)" stroke-width="1" stroke-dasharray="4 5" />
       <text x="${W - margin.right - 2}" y="${py(referenceLine.value) - 6}" text-anchor="end" class="chart-reference-text">${referenceLine.label}</text>`
    : "";

  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="本次练习的声音轨迹图">
    ${grid}
    ${band}
    ${reference}
    ${markers}
    <path d="${area}" fill="${accent}" opacity=".08" />
    <path d="${path}" fill="none" stroke="${accent}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
    ${xLabels}
    ${chart.unit ? `<text x="${margin.left}" y="12" class="chart-unit">${escapeHtml(chart.unit === "dB" ? "dB" : chart.unit)}</text>` : ""}
  </svg>`;
}

function noteLabelForMidi(midi) {
  const value = Math.round(Number(midi));
  if (!Number.isFinite(value)) return "—";
  const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  return `${names[((value % 12) + 12) % 12]}${Math.floor(value / 12) - 1}`;
}

/**
 * Target-and-sung piano-roll style chart used by sequence exercises and
 * imported songs. Target notes are bars; the singer's pitch is a trace.
 */
function rollChartSvg(chart, accent) {
  const W = 680;
  const H = 264;
  const margin = { top: 18, right: 18, bottom: 34, left: 54 };
  const plotW = W - margin.left - margin.right;
  const plotH = H - margin.top - margin.bottom;
  const targetNotes = (chart.notes || []).filter(
    (note) => note && Number.isFinite(note.start) && Number.isFinite(note.end) && Number.isFinite(note.midi)
  );
  const points = chart.points || { x: [], y: [] };
  const pointX = (points.x || []).map(Number).filter((value) => Number.isFinite(value));
  const pointY = (points.y || []).map(Number).filter((value) => Number.isFinite(value));
  const xs = [...targetNotes.flatMap((note) => [note.start, note.end]), ...pointX];
  const ys = [...targetNotes.map((note) => note.midi), ...pointY];
  if (!xs.length || !ys.length) {
    return `<div class="chart-empty">这一遍还没有足够的数据生成音高轨迹图。</div>`;
  }
  const xMin = Math.min(...xs);
  const xMax = Math.max(...xs);
  const spanX = Math.max(0.1, xMax - xMin);
  const yMin = Math.floor(Math.min(...ys) - 1);
  const yMax = Math.ceil(Math.max(...ys) + 1);
  const spanY = Math.max(1, yMax - yMin);
  const px = (value) => margin.left + ((value - xMin) / spanX) * plotW;
  const py = (value) => margin.top + ((yMax - value) / spanY) * plotH;

  const semitoneStep = spanY <= 12 ? 1 : spanY <= 24 ? 2 : 3;
  const yTicks = [];
  for (let midi = Math.ceil(yMin / semitoneStep) * semitoneStep; midi <= yMax; midi += semitoneStep) {
    yTicks.push(midi);
  }
  const grid = yTicks
    .map((midi) => {
      const y = py(midi).toFixed(1);
      return `<line x1="${margin.left}" y1="${y}" x2="${W - margin.right}" y2="${y}" class="chart-grid-line" />
        <text x="${margin.left - 10}" y="${(Number(y) + 4).toFixed(1)}" text-anchor="end" class="chart-axis-text">${noteLabelForMidi(midi)}</text>`;
    })
    .join("");

  const xStep = niceStep(spanX, 4);
  const xTicks = [];
  for (let tick = Math.ceil(xMin / xStep) * xStep; tick <= xMax + 1e-6; tick += xStep) {
    xTicks.push(Number(tick.toFixed(6)));
  }
  if (!xTicks.length) xTicks.push(xMin);
  const xLabels = xTicks
    .map((tick) => {
      const x = px(tick).toFixed(1);
      return `<text x="${x}" y="${H - 10}" text-anchor="middle" class="chart-axis-text">${tickLabel(tick, spanX)}s</text>`;
    })
    .join("");

  const lineMarkup = (chart.lines || [])
    .map((line) => {
      if (!Number.isFinite(line.start)) return "";
      const x = px(line.start);
      if (x < margin.left || x > W - margin.right) return "";
      return `<line x1="${x.toFixed(1)}" y1="${margin.top}" x2="${x.toFixed(1)}" y2="${margin.top + plotH}" stroke="rgba(255,255,255,.08)" stroke-width="1" />`;
    })
    .join("");

  const targetMarkup = targetNotes
    .map((note) => {
      const x = px(note.start);
      const width = Math.max(2, px(note.end) - x);
      const height = Math.max(3, py(note.midi - 0.38) - py(note.midi + 0.38));
      const y = py(note.midi - 0.38);
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${width.toFixed(1)}" height="${height.toFixed(1)}" rx="2.5" fill="${accent}" opacity="${note.hit === false ? 0.22 : 0.34}" />`;
    })
    .join("");

  let path = "";
  let segmentStarted = false;
  let lastX = -Infinity;
  const traceX = (points.x || []).map(Number);
  const traceY = (points.y || []).map(Number);
  for (let i = 0; i < traceX.length; i++) {
    const xValue = traceX[i];
    const yValue = traceY[i];
    if (!Number.isFinite(xValue) || !Number.isFinite(yValue)) continue;
    const x = px(xValue);
    const y = py(yValue);
    if (!segmentStarted || x - lastX > plotW * 0.08) {
      path += `M${x.toFixed(1)} ${y.toFixed(1)}`;
      segmentStarted = true;
    } else {
      path += `L${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    lastX = x;
  }

  const shiftNote = chart.octaveShift
    ? `<text x="${W - margin.right}" y="12" text-anchor="end" class="chart-reference-text">已按八度等价换算</text>`
    : "";

  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="目标音与演唱音高对照图">
    ${grid}
    ${lineMarkup}
    ${targetMarkup}
    <path d="${path}" fill="none" stroke="${accent}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
    ${xLabels}
    <text x="${margin.left}" y="12" class="chart-unit">目标音（条） / 实际音高（线）</text>
    ${shiftNote}
  </svg>`;
}

export function chartHint(chart) {
  if (!chart) return "";
  if (chart.kind === "roll") return "彩色条是目标音，曲线是你的实际音高；曲线越贴近目标条，落点越准。";
  if (chart.kind === "envelope") return "纵轴是气流强弱。越接近一条平线，送气越稳。";
  if (chart.kind === "syllables") return "竖线是检测到的音节峰，峰与峰之间越分明，字头越清楚。";
  if (chart.kind === "hnr") return "纵轴是声音集中度（HNR 估算）。越稳定、越少漏气，曲线通常越高、越平。";
  if (chart.kind === "pitch") return "灰色区域是目标音附近 ±50 音分；越靠近中线，音准越稳。";
  return "";
}

export function vibratoBarsHtml(vibrato) {
  if (!vibrato || !vibrato.used) {
    return `<div class="vibrato-empty">
      <div class="vibrato-empty-icon">${""}</div>
      <p>本项不送入 Vibrato 音色模型。</p>
    </div>`;
  }
  const dims = [
    { key: "brightness", label: "明亮度", color: "#ffc66d" },
    { key: "breathiness", label: "气息感", color: "#7fb8ff" },
    { key: "power", label: "支撑力", color: "#7fdc99" },
    { key: "strain", label: "紧张度", color: "#ff8b8b" },
  ];
  return `<div class="vibrato-bars">
    ${dims
      .map((dim) => {
        const value = Math.max(0, Math.min(1, vibrato.quality[dim.key]));
        return `<div class="vibrato-row">
          <div class="vibrato-row-head"><span>${dim.label}</span><strong>${Math.round(value * 100)}</strong></div>
          <div class="vibrato-track"><div class="vibrato-fill" style="width:${(value * 100).toFixed(0)}%;--bar-color:${dim.color}"></div></div>
        </div>`;
      })
      .join("")}
  </div>`;
}

export function weekStripHtml(weekDays) {
  const max = Math.max(1, ...weekDays.map((day) => day.count));
  return `<div class="week-strip">
    ${weekDays
      .map((day) => {
        const height = day.count ? 22 + (day.count / max) * 34 : 8;
        return `<div class="week-day ${day.isToday ? "is-today" : ""}" title="${escapeHtml(day.key)} · ${day.count} 次">
          <div class="week-bar-wrap"><span class="week-bar" style="height:${height.toFixed(0)}px"></span></div>
          <span class="week-day-label">${escapeHtml(day.label)}</span>
        </div>`;
      })
      .join("")}
  </div>`;
}

export { GRADE_COLORS, TASK_MAP };
