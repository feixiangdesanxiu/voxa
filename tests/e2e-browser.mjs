/**
 * Optional end-to-end browser test (Windows Chrome, needs OS access to launch
 * Chrome). It is not part of the default `npm test` run.
 *
 *   node tests/e2e-browser.mjs
 *
 * Verifies demo reports, the fake-microphone recording pipeline (permission →
 * countdown → AudioWorklet → worker → Vibrato → report → localStorage), seeded
 * history, and a mobile layout. Screenshots land in tests/screenshots/.
 */

import fs from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildDemoResult } from "../js/demo.js";
import { makeTone } from "./synth.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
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
  throw new Error("找不到 Chrome/Edge，请设置 CHROME_PATH 后再运行 e2e-browser.mjs");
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
    const value = Math.max(-1, Math.min(1, samples[i]));
    const pcm = Math.round(value * 32767);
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
        const handlers = this.listeners.get(message.method) || [];
        for (const handler of handlers) handler(message.params || {});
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

async function main() {
  const port = 9333 + Math.floor(Math.random() * 120);
  const profileDir = path.join(__dirname, `.e2e-profile-${port}`);
  const fakeWav = path.join(__dirname, `.e2e-fake-c4.wav`);
  fs.rmSync(profileDir, { recursive: true, force: true });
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

  const args = [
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
  ];
  const chrome = spawn(chromePath, args, { stdio: "ignore", windowsHide: true });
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
    cdp.on("Runtime.exceptionThrown", (event) => {
      consoleErrors.push(event.exceptionDetails?.text || "Runtime exception");
    });
    cdp.on("Runtime.consoleAPICalled", (event) => {
      if (event.type === "error") {
        consoleErrors.push(event.args.map((arg) => arg.value ?? arg.description ?? "").join(" "));
      }
    });

    const evaluate = async (expression) => {
      const result = await cdp.send("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (result.exceptionDetails) {
        throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      }
      return result.result?.value;
    };

    const waitFor = async (expression, timeoutMs = 12000) => {
      const started = Date.now();
      while (Date.now() - started < timeoutMs) {
        if (await evaluate(`Boolean(${expression})`)) return true;
        await sleep(120);
      }
      throw new Error(`Timed out waiting for: ${expression}`);
    };

    const setDesktop = () =>
      cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 1440,
        height: 1100,
        deviceScaleFactor: 1,
        mobile: false,
      });

    const capture = async (name, { fullPage = false } = {}) => {
      let params = { format: "png", fromSurface: true };
      if (fullPage) {
        const metrics = await cdp.send("Page.getLayoutMetrics");
        const size = metrics.cssContentSize;
        await evaluate("window.scrollTo(0,0)");
        params = {
          ...params,
          captureBeyondViewport: true,
          clip: { x: 0, y: 0, width: Math.ceil(size.width), height: Math.ceil(size.height), scale: 1 },
        };
      }
      const result = await cdp.send("Page.captureScreenshot", params);
      fs.writeFileSync(path.join(shots, name), Buffer.from(result.data, "base64"));
      console.log(`screenshot ${name}`);
    };

    const gotoHash = async (hash, selector) => {
      await evaluate(`location.hash = ${JSON.stringify(hash)}`);
      await waitFor(`!!document.querySelector(${JSON.stringify(selector)})`);
      await sleep(260);
    };

    await setDesktop();
    await cdp.send("Page.navigate", { url: "http://127.0.0.1:5173/" });
    await waitFor("document.readyState === 'complete' && !!document.querySelector('.app-shell')", 20000);
    await sleep(300);

    /* A. Demo reports for every training */
    await gotoHash("#/train/breath", ".train-page");
    for (const taskId of ["breath", "resonance", "closure", "pitch"]) {
      await gotoHash(`#/train/${taskId}`, ".train-page");
      await evaluate(
        `document.querySelector('[data-action="demo"][data-task="${taskId}"]').click()`
      );
      await waitFor("!!document.querySelector('.report-page')");
      await sleep(240);
      await capture(`demo-${taskId}.png`, { fullPage: true });
    }
    console.log("demo reports: OK");
    await gotoHash("#/home", ".home-page");

    /* B. Real fake-microphone take: pitch */
    await gotoHash("#/train/pitch", "#note-select");
    await evaluate(`document.querySelector('[data-action="start-recording"]').click()`);
    await waitFor("!!document.querySelector('.rec-status')", 12000);
    await sleep(1300);
    console.log("recording elapsed:", await evaluate("document.getElementById('rec-time')?.textContent"));
    await capture("pitch-recording.png");
    const started = Date.now();
    while (Date.now() - started < 8000) {
      const value = Number(await evaluate("document.getElementById('rec-time')?.textContent || 0"));
      if (value >= 5.1) break;
      await sleep(150);
    }
    await evaluate(`document.querySelector('[data-action="stop-recording"]').click()`);
    await waitFor(
      "!!document.querySelector('.report-page') || !!document.querySelector('.error-stage')",
      30000
    );
    const realResult = await evaluate(`({
      error: document.querySelector('.error-stage h3')?.textContent || null,
      errorMessage: document.querySelector('.error-stage p')?.textContent || null,
      score: document.querySelector('.score-ring-copy strong')?.textContent || null,
      summary: document.querySelector('.report-summary h2')?.textContent || null,
      issues: Array.from(document.querySelectorAll('.issue-head h3')).map(el => el.textContent),
      saved: JSON.parse(localStorage.getItem('voxa.history.v1') || '[]').length
    })`);
    console.log("real pitch result:", JSON.stringify(realResult));
    if (realResult.error) throw new Error(`Recording flow failed: ${realResult.error} — ${realResult.errorMessage}`);
    await evaluate("document.querySelectorAll('.toast').forEach((el) => el.remove())");
    await capture("pitch-real-result.png", { fullPage: true });
    await gotoHash("#/home", ".home-page");

    /* C. Seed a history across four days, then capture populated views */
    const now = new Date();
    const at = (daysAgo, hours, minutes) => {
      const date = new Date(now);
      date.setDate(date.getDate() - daysAgo);
      date.setHours(hours, minutes, 0, 0);
      return date.toISOString();
    };
    const seeds = [
      ["pitch", at(0, 20, 15)],
      ["breath", at(0, 8, 30)],
      ["resonance", at(1, 21, 10)],
      ["closure", at(2, 19, 40)],
      ["breath", at(3, 7, 50)],
    ].map(([taskId, savedAt], index) => {
      const result = buildDemoResult(taskId);
      result.demo = false;
      return {
        id: `e2e-seed-${index}-${taskId}`,
        savedAt,
        taskId,
        score: result.score,
        result,
      };
    });
    await evaluate(
      `localStorage.setItem('voxa.history.v1', ${JSON.stringify(JSON.stringify(seeds))})`
    );
    await cdp.send("Page.reload");
    await waitFor("document.readyState === 'complete' && !!document.querySelector('.app-shell')", 20000);
    await waitFor("!!document.querySelector('.home-page')");
    await sleep(300);
    await capture("home-with-data.png", { fullPage: true });

    await gotoHash("#/history", ".records-card");
    await sleep(300);
    await capture("history-with-data.png", { fullPage: true });

    await evaluate(`document.querySelector('[data-filter="breath"]').click()`);
    await sleep(260);
    const breathRows = await evaluate("document.querySelectorAll('.session-row').length");
    await evaluate(`document.querySelector('[data-filter="all"]').click()`);
    await sleep(220);
    const allRows = await evaluate("document.querySelectorAll('.session-row').length");
    await evaluate(`document.querySelector('[data-action="clear-history"]').click()`);
    await waitFor("!!document.querySelector('dialog#modal[open]')");
    await evaluate(`document.querySelector('[data-action="modal-cancel"]').click()`);
    await waitFor("!document.querySelector('dialog#modal[open]')");
    const savedAfterCancel = await evaluate(
      "JSON.parse(localStorage.getItem('voxa.history.v1') || '[]').length"
    );
    console.log("history filter/modal:", JSON.stringify({ breathRows, allRows, savedAfterCancel }));
    if (breathRows !== 2 || allRows !== 5 || savedAfterCancel !== 5) {
      throw new Error("History filter or clear-history cancel did not behave as expected");
    }

    await evaluate(`document.querySelector('.session-row').click()`);
    await waitFor("!!document.querySelector('.report-page')");
    await sleep(250);
    await capture("history-report.png", { fullPage: true });
    await evaluate(`document.querySelector('[data-action="retrain"]').click()`);
    await waitFor("!!document.querySelector('#note-select')");
    console.log("retrain action: OK");
    console.log("seeded history: OK");

    /* D. Mobile layout checks */
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await gotoHash("#/home", ".home-page");
    await sleep(300);
    const overflowHome = await evaluate(
      "({ innerWidth: window.innerWidth, scrollWidth: document.documentElement.scrollWidth })"
    );
    await capture("mobile-home.png");
    await evaluate("document.querySelector('.section-block')?.scrollIntoView({block:'start'})");
    await sleep(350);
    await capture("mobile-home-tasks.png");
    await gotoHash("#/train/closure", ".train-page");
    await sleep(300);
    const overflowTrain = await evaluate(
      "({ innerWidth: window.innerWidth, scrollWidth: document.documentElement.scrollWidth })"
    );
    await capture("mobile-train.png");
    console.log("mobile overflow:", JSON.stringify({ overflowHome, overflowTrain }));
    console.log(
      "overflow check:",
      [overflowHome, overflowTrain].every((m) => m.scrollWidth <= m.innerWidth + 1)
        ? "OK"
        : "OVERFLOW"
    );

    /* E. Offline PWA shell */
    await setDesktop();
    await gotoHash("#/home", ".home-page");
    const swFirst = await evaluate(
      "navigator.serviceWorker.ready.then((r) => ({ state: r.active?.state || null, controller: Boolean(navigator.serviceWorker.controller) }))"
    );
    if (!swFirst.controller) {
      await cdp.send("Page.reload");
      await waitFor("document.readyState === 'complete' && !!document.querySelector('.app-shell')", 20000);
      await waitFor("!!document.querySelector('.home-page')");
      await sleep(300);
    }
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    await cdp.send("Page.reload");
    await waitFor("document.readyState === 'complete' && !!document.querySelector('.app-shell')", 20000);
    await waitFor("!!document.querySelector('.home-page')", 10000);
    const offlineState = await evaluate(
      "window.caches ? caches.keys().then((keys) => ({ caches: keys, controlled: Boolean(navigator.serviceWorker.controller), title: document.title })) : Promise.resolve({ caches: [] })"
    );
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
    console.log("offline PWA:", JSON.stringify({ swFirst, offlineState }));
    if (!offlineState.controlled || !offlineState.caches.length) {
      throw new Error("Offline PWA shell was not served from the service worker cache");
    }

    if (consoleErrors.length) {
      console.log("browser console errors:", consoleErrors.slice(0, 8));
    } else {
      console.log("browser console errors: none");
    }
  } finally {
    try {
      if (cdp) {
        cdp.close();
      }
    } catch {
      // ignore
    }
    try {
      chrome.kill();
    } catch {
      // ignore
    }
    await sleep(600);
    if (process.platform === "win32" && chrome.pid) {
      try {
        execFileSync("taskkill", ["/PID", String(chrome.pid), "/T", "/F"], { stdio: "ignore" });
      } catch {
        // already closed
      }
    }
    await sleep(300);
    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
      fs.rmSync(fakeWav, { force: true });
    } catch {
      // ignore temp cleanup races
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
