/**
 * Microphone capture + small Web Audio helpers.
 *
 * Capture uses AudioWorklet (with a ScriptProcessor fallback) so the analysis
 * gets raw PCM at the device rate. Echo cancellation, noise suppression and
 * auto gain are disabled because the model expects unprocessed vocal input.
 */

export class MicError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "MicError";
    this.code = code;
  }
}

const WORKLET_SOURCE = `
class VoxaRecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(2048);
    this.fill = 0;
  }
  process(inputs) {
    const input = inputs[0];
    if (input && input.length && input[0]) {
      const channel = input[0];
      for (let i = 0; i < channel.length; i++) {
        this.buffer[this.fill++] = channel[i];
        if (this.fill === this.buffer.length) {
          this.port.postMessage(this.buffer);
          this.buffer = new Float32Array(2048);
          this.fill = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor("voxa-recorder", VoxaRecorderProcessor);
`;

export function classifyMicError(error) {
  if (!error) {
    return new MicError("MIC_ERROR", "麦克风暂时不可用，请检查设备设置后重试。");
  }
  if (error.code === "MIC_ERROR" || error.code === "PERMISSION_DENIED") return error;
  const name = error.name || "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
    return new MicError(
      "PERMISSION_DENIED",
      "麦克风权限被拒绝。请点击地址栏左侧的锁形图标，允许麦克风后刷新页面。"
    );
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return new MicError("NO_DEVICE", "没有找到麦克风设备，请连接麦克风后重试。");
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return new MicError("MIC_BUSY", "麦克风被其他应用占用，请关闭占用麦克风的应用后重试。");
  }
  if (name === "OverconstrainedError") {
    return new MicError("MIC_CONSTRAINT", "当前麦克风不支持所需的录音参数，请尝试其他设备。");
  }
  return new MicError("MIC_ERROR", "无法开启麦克风。请检查设备与浏览器权限后重试。");
}

export class MicRecorder {
  constructor() {
    this.ctx = null;
    this.stream = null;
    this.source = null;
    this.analyser = null;
    this.captureNode = null;
    this.captureMute = null;
    this.chunks = [];
    this.recording = false;
    this.sampleRate = 48000;
    this.captureMode = "none";
    this.onChunk = null;
  }

  get ready() {
    return Boolean(this.ctx && this.stream);
  }

  async ensureReady() {
    if (this.ready) {
      if (this.ctx.state === "suspended") await this.ctx.resume();
      return;
    }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
      throw new MicError(
        "UNSUPPORTED",
        "当前浏览器或访问方式不支持录音。请用 Chrome / Edge 通过本机 http://127.0.0.1 地址打开。"
      );
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: { ideal: 1 },
        },
        video: false,
      });
    } catch (error) {
      throw classifyMicError(error);
    }
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
      stream.getTracks().forEach((track) => track.stop());
      throw new MicError("UNSUPPORTED", "当前浏览器不支持 Web Audio，请使用新版 Chrome 或 Edge。");
    }
    const ctx = new AudioContextClass({ latencyHint: "interactive" });
    try {
      await ctx.resume();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.78;
      source.connect(analyser);
      this.ctx = ctx;
      this.stream = stream;
      this.source = source;
      this.analyser = analyser;
      this.sampleRate = ctx.sampleRate;
      await this._setUpCapture();
    } catch (error) {
      try {
        await ctx.close();
      } catch {
        // ignore
      }
      stream.getTracks().forEach((track) => track.stop());
      this._resetNodes();
      throw classifyMicError(error);
    }
  }

  async _setUpCapture() {
    const ctx = this.ctx;
    let node = null;
    let mute = null;
    if (ctx.audioWorklet && typeof AudioWorkletNode !== "undefined") {
      try {
        const blob = new Blob([WORKLET_SOURCE], { type: "application/javascript" });
        const url = URL.createObjectURL(blob);
        try {
          await ctx.audioWorklet.addModule(url);
        } finally {
          URL.revokeObjectURL(url);
        }
        node = new AudioWorkletNode(ctx, "voxa-recorder", {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          channelCount: 1,
          channelCountMode: "explicit",
        });
        node.port.onmessage = (event) => {
          const chunk = event.data;
          if (!(chunk instanceof Float32Array)) return;
          if (this.recording) this.chunks.push(chunk);
          if (typeof this.onChunk === "function") this.onChunk(chunk);
        };
        this.captureMode = "worklet";
      } catch {
        node = null;
      }
    }
    if (!node) {
      // Legacy fallback. Deprecated but present in older Chrome/Edge builds.
      node = ctx.createScriptProcessor(2048, 1, 1);
      node.onaudioprocess = (event) => {
        const input = event.inputBuffer.getChannelData(0);
        const chunk = new Float32Array(input.length);
        chunk.set(input);
        if (this.recording) this.chunks.push(chunk);
        if (typeof this.onChunk === "function") this.onChunk(chunk);
      };
      this.captureMode = "script";
    }
    mute = ctx.createGain();
    mute.gain.value = 0;
    this.source.connect(node);
    node.connect(mute);
    mute.connect(ctx.destination);
    this.captureNode = node;
    this.captureMute = mute;
  }

  start() {
    if (!this.ready) throw new MicError("NOT_READY", "麦克风尚未准备好。");
    this.chunks = [];
    this.recording = true;
    this.startedAt = performance.now();
  }

  stop() {
    this.recording = false;
    let total = 0;
    for (const chunk of this.chunks) total += chunk.length;
    const samples = new Float32Array(total);
    let offset = 0;
    for (const chunk of this.chunks) {
      samples.set(chunk, offset);
      offset += chunk.length;
    }
    this.chunks = [];
    return {
      samples,
      sampleRate: this.sampleRate,
      duration: samples.length / this.sampleRate,
      captureMode: this.captureMode,
    };
  }

  getWaveform() {
    if (!this.analyser) return new Float32Array(0);
    const data = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(data);
    return data;
  }

  getSpectrum() {
    if (!this.analyser) return new Uint8Array(0);
    const data = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(data);
    return data;
  }

  _resetNodes() {
    this.ctx = null;
    this.stream = null;
    this.source = null;
    this.analyser = null;
    this.captureNode = null;
    this.captureMute = null;
    this.captureMode = "none";
    this.recording = false;
    this.chunks = [];
  }

  dispose() {
    this.recording = false;
    try {
      if (this.captureNode) {
        if (this.captureNode.port) this.captureNode.port.onmessage = null;
        this.captureNode.disconnect();
      }
      if (this.captureMute) this.captureMute.disconnect();
      if (this.source) this.source.disconnect();
      if (this.analyser) this.analyser.disconnect();
    } catch {
      // ignore teardown races
    }
    if (this.stream) {
      try {
        this.stream.getTracks().forEach((track) => track.stop());
      } catch {
        // ignore
      }
    }
    if (this.ctx) {
      try {
        this.ctx.close();
      } catch {
        // ignore
      }
    }
    this._resetNodes();
  }
}

/**
 * Small Web Audio tone player for reference pitches and countdown ticks.
 * Kept separate from the microphone graph so playback never enters the capture.
 */
export class TonePlayer {
  constructor() {
    this.ctx = null;
    this.active = new Set();
    this.clipBuffer = null;
    this.clipSource = null;
    this.clipGain = null;
    this.clipStartedAt = 0;
    this.clipContextStart = 0;
    this.clipOnEnded = null;
  }

  _ensure() {
    if (!this.ctx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) throw new Error("Web Audio is unavailable");
      this.ctx = new AudioContextClass({ latencyHint: "interactive" });
    }
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  stop() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const item of this.active) {
      try {
        item.gain.gain.cancelScheduledValues(now);
        item.gain.gain.setTargetAtTime(0, now, 0.015);
        item.oscillator.stop(now + 0.12);
      } catch {
        // already stopped
      }
    }
    this.active.clear();
  }

  stopClip() {
    this.clipOnEnded = null;
    if (this.clipSource) {
      try {
        this.clipSource.onended = null;
        this.clipSource.stop();
      } catch {
        // The source may already have ended.
      }
      try {
        this.clipSource.disconnect();
      } catch {
        // ignore
      }
    }
    if (this.clipGain) {
      try {
        this.clipGain.disconnect();
      } catch {
        // ignore
      }
    }
    this.clipSource = null;
    this.clipGain = null;
    this.clipStartedAt = 0;
  }

  /** Call synchronously inside a click handler so later ticks are allowed. */
  unlock() {
    try {
      const ctx = this._ensure();
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start();
      oscillator.stop(ctx.currentTime + 0.02);
      ctx.resume().catch(() => {});
    } catch {
      // Sound is a nicety, not a requirement.
    }
  }

  _scheduleTone(freq, start, duration, { volume, soft = true, harmonics = null }) {
    const ctx = this._ensure();
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    if (harmonics) {
      const real = new Float32Array(harmonics.length + 1);
      const imag = new Float32Array(harmonics.length + 1);
      for (let i = 0; i < harmonics.length; i++) imag[i + 1] = harmonics[i];
      oscillator.setPeriodicWave(ctx.createPeriodicWave(real, imag));
    } else {
      oscillator.type = soft ? "sine" : "triangle";
    }
    oscillator.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + Math.min(0.035, duration * 0.3));
    gain.gain.setValueAtTime(volume, start + Math.max(0.06, duration - 0.22));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.08);
    const item = { oscillator, gain };
    this.active.add(item);
    oscillator.onended = () => {
      this.active.delete(item);
      try {
        gain.disconnect();
      } catch {
        // ignore
      }
    };
  }

  async _play(freq, { duration, volume, soft = true, harmonics = null }) {
    return this.playEvents([{ freq, duration, volume, soft, harmonics }]);
  }

  async playEvents(events = []) {
    if (!events.length) return 0;
    const ctx = this._ensure();
    try {
      await ctx.resume();
    } catch {
      // resume can reject when called outside a gesture; play() will then be silent
    }
    const base = ctx.currentTime + 0.05;
    let total = 0;
    for (const event of events) {
      const start = base + Math.max(0, Number(event.at) || 0);
      const duration = Math.max(0.05, Number(event.duration) || 0.4);
      const volume = event.volume ?? 0.12;
      total = Math.max(total, start - base + duration);
      const frequencies = Array.isArray(event.freq) ? event.freq : [event.freq];
      for (const freq of frequencies) {
        if (!Number.isFinite(freq) || freq <= 0) continue;
        this._scheduleTone(freq, start, duration, {
          volume,
          soft: event.soft !== false,
          harmonics: event.harmonics ?? null,
        });
      }
    }
    return total;
  }

  playSequence(freqs, { noteDuration = 0.55, gap = 0.12, volume = 0.12, harmonics = null } = {}) {
    const step = noteDuration + gap;
    return this.playEvents(
      freqs.map((freq, index) => ({
        freq,
        at: index * step,
        duration: noteDuration,
        volume,
        harmonics,
      }))
    );
  }

  playChord(freqs, { duration = 1.1, volume = 0.08, harmonics = null } = {}) {
    return this.playEvents([{ freq: freqs, duration, volume, harmonics }]);
  }

  async loadClip(arrayBuffer) {
    const ctx = this._ensure();
    try {
      await ctx.resume();
    } catch {
      // decodeAudioData still works on a suspended context
    }
    if (!arrayBuffer || !arrayBuffer.byteLength) {
      throw new Error("音频文件是空的。");
    }
    const copy = arrayBuffer.slice(0);
    const decoded = await ctx.decodeAudioData(copy);
    this.clipBuffer = decoded;
    return decoded.duration;
  }

  hasClip() {
    return Boolean(this.clipBuffer);
  }

  clearClip() {
    this.stopClip();
    this.clipBuffer = null;
  }

  playClip({ offset = 0, duration = null, onEnded = null } = {}) {
    if (!this.clipBuffer) {
      const error = new Error("还没有载入伴奏音频。");
      error.code = "NO_CLIP";
      throw error;
    }
    const ctx = this._ensure();
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    this.stopClip();
    const source = ctx.createBufferSource();
    source.buffer = this.clipBuffer;
    const gain = ctx.createGain();
    gain.gain.value = 0.9;
    source.connect(gain);
    gain.connect(ctx.destination);
    const safeOffset = Math.max(0, Math.min(Number(offset) || 0, Math.max(0, this.clipBuffer.duration - 0.01)));
    const playDuration =
      duration === null
        ? Math.max(0.05, this.clipBuffer.duration - safeOffset)
        : Math.max(0.05, Math.min(duration, this.clipBuffer.duration - safeOffset));
    source.start(ctx.currentTime + 0.02, safeOffset, playDuration);
    this.clipContextStart = ctx.currentTime + 0.02;
    this.clipStartedAt = performance.now();
    this.clipSource = source;
    this.clipGain = gain;
    this.clipOnEnded = onEnded;
    source.onended = () => {
      if (this.clipSource !== source) return;
      const callback = this.clipOnEnded;
      this.clipSource = null;
      this.clipGain = null;
      this.clipOnEnded = null;
      this.clipStartedAt = 0;
      if (typeof callback === "function") callback();
    };
    return { duration: playDuration, offset: safeOffset };
  }

  getClipTime() {
    if (!this.clipSource || !this.ctx) return 0;
    return Math.max(0, this.ctx.currentTime - this.clipContextStart);
  }

  playReference(freq, duration = 1.6) {
    return this._play(freq, {
      duration,
      volume: 0.14,
      harmonics: [1, 0.24, 0.1, 0.04],
    });
  }

  tick(strong = false) {
    return this._play(strong ? 880 : 660, {
      duration: 0.09,
      volume: strong ? 0.07 : 0.045,
    });
  }
}

export async function readMicPermission() {
  if (!navigator.permissions || typeof navigator.permissions.query !== "function") return "unknown";
  try {
    const status = await navigator.permissions.query({ name: "microphone" });
    return status.state;
  } catch {
    return "unknown";
  }
}
