/**
 * Optional browser smoke test for Practice Lab and Song Practice.
 *
 * Launches Chrome with a fake microphone. Requires Windows Chrome (or
 * CHROME_PATH) and a running local server:
 *
 *   python serve.py --no-browser --port 5173
 *   node tests/e2e-practice.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { makeTone } from "./synth.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const serverOrigin = process.env.VOXA_ORIGIN || "http://127.0.0.1:5173";
const shots = path.join(__dirname, "screenshots");
fs.mkdirSync(shots, { recursive: true });

const chromePath =
  process.env.CHROME_PATH ||
  [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ].find((candidate) => fs.existsSync(candidate));

if (!chromePath) {
  throw new Error("找不到 Chrome/Edge，请设置 CHROME_PATH 后再运行 e2e-practice.mjs");
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function writeWav16Stereo(samples, sampleRate, filePath) {
  const channels = 2;
  const bytesPerSample = 2;
  const dataSize = samples.length * channels * bytesPerSample;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(channels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * channels * bytesPerSample, 28);
  buffer.writeUInt16LE(channels * bytesPerSample, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);
  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const pcm = Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767);
    buffer.writeInt16LE(pcm, offset);
    buffer.writeInt16LE(pcm, offset + 2);
    offset += 4;
  }
  fs.writeFileSync(filePath, buffer);
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", () => resolve());
      this.ws.addEventListener("error", (event) => reject(event.error || new Error("CDP socket error")));
    });
    this.ws.addEventListener("message", (event) => {
      let message;
      try {
        message = JSON.parse(typeof event.data === "string" ? event.data : event.data.toString());
      } catch {
        return;
      }
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(`${pending.method}: ${message.error.message}`));
        else pending.resolve(message.result || {});
      } else if (message.method) {
        for (const handler of this.listeners.get(message.method) || []) handler(message.params || {});
      }
    });
  }
  on(method, handler) {
    const list = this.listeners.get(method) || [];
    list.push(handler);
    this.listeners.set(method, list);
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

async function waitForEndpoint(url, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return await response.json();
    } catch {
      // keep waiting
    }
    await sleep(200);
  }
  throw new Error(`Chrome debugging endpoint did not start: ${url}`);
}

const fakeWav = path.join(__dirname, ".e2e-practice-fake-c4.wav");
const fakeTone = makeTone({
  sampleRate: 44100,
  duration: 20,
  f0: 261.63,
  noise: 0.0025,
  amp: 0.16,
  attack: 0.08,
  release: 0.08,
});
writeWav16Stereo(fakeTone, 44100, fakeWav);

const sampleChart = path.join(__dirname, "voxa-sample-chart.txt");
const sampleBacking = path.join(__dirname, "voxa-sample-backing.wav");
const chordTone = makeTone({
  sampleRate: 44100,
  duration: 12,
  f0: 220,
  noise: 0,
  amp: 0.08,
  attack: 0.1,
  release: 0.1,
});
writeWav16Stereo(chordTone, 44100, sampleBacking);
fs.writeFileSync(
  sampleChart,
  [
    "#TITLE:示例练习曲",
    "#ARTIST:VOXA 示例",
    "#BPM:90",
    "#GAP:1000",
    ": 0 1 60 声",
    ": 1 1 60 音",
    ": 2 1 60 向",
    ": 3 1 60 前",
    "-",
    ": 4 1 60 一",
    ": 5 1 60 步",
    ": 6 1 60 一",
    ": 7 2 60 步",
  ].join("\n"),
  "utf8"
);

const port = 9550 + Math.floor(Math.random() * 100);
const profileDir = path.join(__dirname, `.e2e-practice-profile-${port}`);
fs.rmSync(profileDir, { recursive: true, force: true });
const chrome = spawn(
  chromePath,
  [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--disable-crash-reporter",
    "--disable-breakpad",
    "--disable-extensions",
    "--disable-background-networking",
    "--no-first-run",
    "--no-default-browser-check",
    "--hide-scrollbars",
    "--autoplay-policy=no-user-gesture-required",
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    `--use-file-for-fake-audio-capture=${fakeWav}`,
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileDir}`,
    "about:blank",
  ],
  { stdio: "ignore", windowsHide: true }
);

let cdp = null;
const consoleErrors = [];
try {
  const targets = await waitForEndpoint(`http://127.0.0.1:${port}/json/list`);
  const pageTarget = targets.find((target) => target.type === "page");
  if (!pageTarget) throw new Error("No page target in Chrome");
  cdp = new CDP(pageTarget.webSocketDebuggerUrl);
  await cdp.ready;
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("DOM.enable");
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  cdp.on("Runtime.exceptionThrown", (event) => {
    consoleErrors.push(event.exceptionDetails?.text || "Runtime exception");
  });
  cdp.on("Runtime.consoleAPICalled", (event) => {
    if (event.type === "error") {
      consoleErrors.push(event.args.map((arg) => arg.value ?? arg.description ?? "").join(" "));
    }
  });

  async function evaluate(expression) {
    const result = await cdp.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.text || "evaluate failed");
    }
    return result.result?.value;
  }
  async function navigate(url) {
    await cdp.send("Page.navigate", { url });
    await sleep(1400);
  }
  async function click(selector) {
    const ok = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`);
    if (!ok) throw new Error(`Element not found: ${selector}`);
    await sleep(300);
  }
  async function shot(name) {
    const result = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    fs.writeFileSync(path.join(shots, name), Buffer.from(result.data, "base64"));
  }
  async function waitFor(expression, timeout = 20000) {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      if (await evaluate(`Boolean(${expression})`)) return true;
      await sleep(250);
    }
    return false;
  }
  async function setFile(selector, filePath) {
    const { root: documentRoot } = await cdp.send("DOM.getDocument", { depth: -1 });
    const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: documentRoot.nodeId, selector });
    if (!nodeId) throw new Error(`File input not found: ${selector}`);
    await cdp.send("DOM.setFileInputFiles", { nodeId, files: [filePath] });
    await sleep(400);
  }

  await navigate(`${serverOrigin}/#/lab`);
  const labText = await evaluate("document.querySelector('#view')?.innerText || ''");
  if (!labText.includes("进阶练习")) throw new Error("Lab page did not render");
  await shot("practice-lab-pitch.png");

  await click('[data-action="lab-tab"][data-tab="ear"]');
  if (!(await waitFor("document.querySelector('.quiz-options')"))) {
    throw new Error("Ear training quiz did not render");
  }
  await click('[data-action="ear-question-play"]');
  await sleep(400);
  await click('.quiz-option');
  if (!(await waitFor("document.querySelector('.quiz-feedback')"))) {
    throw new Error("Ear quiz answer did not produce feedback");
  }
  await shot("practice-lab-ear.png");

  await click('[data-action="ear-mode"][data-mode="singback"]');
  if (!(await waitFor(`document.querySelector('[data-action="ear-pattern-play"]')`))) {
    throw new Error("Sing-back game did not render");
  }
  await click('[data-action="start-recording"]');
  if (!(await waitFor("document.querySelector('.report-page')", 25000))) {
    throw new Error("Sing-back game did not produce a report");
  }
  await click('[data-action="retrain"][data-task="lab-ear"]');
  if (!(await waitFor(`document.querySelector('[data-action="ear-pattern-play"]')`))) {
    throw new Error("Sing-back retrain did not generate another pattern");
  }

  await click('[data-action="lab-tab"][data-tab="pitch"]');
  await click('[data-action="lab-mode"][data-mode="scale"]');
  await click('[data-action="start-recording"]');
  if (!(await waitFor("document.querySelector('#practice-canvas')", 12000))) {
    throw new Error("Lab recording stage did not start");
  }
  await sleep(1600);
  await shot("practice-lab-recording.png");
  if (!(await waitFor("document.querySelector('.report-page')", 30000))) {
    throw new Error("Lab scale exercise did not produce a report");
  }
  if (!(await waitFor("document.querySelector('.take-panel')"))) {
    throw new Error("Lab report is missing recording replay panel");
  }
  await sleep(600);
  await shot("practice-lab-report.png");
  await click('.report-actions [data-action="retrain"]');
  if (!(await waitFor("document.querySelector('.lab-tabs')"))) {
    throw new Error("Lab retrain did not return to preparation");
  }

  await click('[data-action="lab-mode"][data-mode="range"]');
  if (!(await waitFor(`!document.querySelector('#lab-root-select') && document.querySelector('[data-action="start-recording"]')`))) {
    throw new Error("Range mode preparation did not render");
  }
  await click('[data-action="start-recording"]');
  if (!(await waitFor("document.querySelector('.range-page')", 30000))) {
    throw new Error("Range exercise did not produce a result");
  }
  if (!(await waitFor("document.querySelector('.range-hero')"))) {
    throw new Error("Range result is missing endpoint summary");
  }
  await sleep(500);
  await shot("practice-range-report.png");
  await click('[data-action="retrain"][data-task="lab-range"]');
  if (!(await waitFor("document.querySelector('.lab-tabs')"))) {
    throw new Error("Range retrain did not return to preparation");
  }

  await click('[data-action="lab-mode"][data-mode="vibrato"]');
  await click('[data-action="start-recording"]');
  if (!(await waitFor("document.querySelector('.report-page')", 35000))) {
    throw new Error("Vibrato exercise did not produce a report");
  }
  if (!(await waitFor("document.querySelector('.report-meta')?.innerText?.includes('Vibrato v2.2')"))) {
    throw new Error("Vibrato exercise report did not use the Vibrato model");
  }
  if (!(await evaluate("document.querySelector('#view')?.innerText?.includes('颤音速率')"))) {
    throw new Error("Vibrato report is missing rate/depth metrics");
  }
  await sleep(500);
  await shot("practice-vibrato-report.png");

  await navigate(`${serverOrigin}/#/songs`);
  const songText = await evaluate("document.querySelector('#view')?.innerText || ''");
  if (!songText.includes("歌曲跟练") || !songText.includes("导入你的练习材料")) {
    throw new Error("Song page did not render");
  }
  await shot("practice-songs-empty.png");

  await setFile("#song-notes-input", sampleChart);
  if (!(await waitFor("document.querySelector('.song-meta-row')", 10000))) {
    throw new Error("Song chart did not import");
  }
  await setFile("#song-audio-file", sampleBacking);
  if (!(await waitFor("document.querySelector('.song-audio-row')", 10000))) {
    throw new Error("Song backing audio did not load");
  }
  await shot("practice-song-loaded.png");
  await click('[data-action="start-recording"]');
  if (!(await waitFor("document.querySelector('#practice-canvas')", 12000))) {
    throw new Error("Song recording stage did not start");
  }
  await sleep(2000);
  await shot("practice-song-recording.png");
  if (!(await waitFor("document.querySelector('.report-page') && document.querySelector('.line-report-row')", 35000))) {
    throw new Error("Song practice did not produce a line report");
  }
  if (!(await waitFor("document.querySelector('.take-panel')"))) {
    throw new Error("Song report is missing recording replay panel");
  }
  await sleep(700);
  const songMetaText = await evaluate("document.querySelector('.report-meta')?.innerText || ''");
  if (!songMetaText.includes("Vibrato v2.2")) {
    throw new Error(`Song report did not run the Vibrato model: ${songMetaText}`);
  }
  await shot("practice-song-report.png");

  await navigate(`${serverOrigin}/#/home`);
  await sleep(700);
  await shot("home-clean.png");

  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true,
  });
  await navigate(`${serverOrigin}/#/lab`);
  await shot("practice-mobile-lab.png");
  const labOverflow = await evaluate(
    "({ innerWidth: window.innerWidth, scrollWidth: document.documentElement.scrollWidth })"
  );
  if (labOverflow.scrollWidth > labOverflow.innerWidth + 1) {
    throw new Error(`Mobile lab overflow: ${JSON.stringify(labOverflow)}`);
  }
  await navigate(`${serverOrigin}/#/songs`);
  await shot("practice-mobile-song.png");
  const songOverflow = await evaluate(
    "({ innerWidth: window.innerWidth, scrollWidth: document.documentElement.scrollWidth })"
  );
  if (songOverflow.scrollWidth > songOverflow.innerWidth + 1) {
    throw new Error(`Mobile song overflow: ${JSON.stringify(songOverflow)}`);
  }
  await navigate(`${serverOrigin}/#/home`);
  await shot("practice-mobile-home.png");
  const homeOverflow = await evaluate(
    "({ innerWidth: window.innerWidth, scrollWidth: document.documentElement.scrollWidth })"
  );
  if (homeOverflow.scrollWidth > homeOverflow.innerWidth + 1) {
    throw new Error(`Mobile home overflow: ${JSON.stringify(homeOverflow)}`);
  }

  if (consoleErrors.length) {
    throw new Error(`Console/runtime errors: ${consoleErrors.join(" | ")}`);
  }
  console.log("Practice Lab + Song Practice smoke test passed.");
} finally {
  if (cdp) cdp.close();
  try {
    chrome.kill();
  } catch {
    // ignore
  }
  await sleep(300);
  try {
    fs.rmSync(profileDir, { recursive: true, force: true });
    fs.rmSync(sampleChart, { force: true });
    fs.rmSync(sampleBacking, { force: true });
    fs.rmSync(fakeWav, { force: true });
  } catch {
    // ignore
  }
}
