/**
 * Off-main-thread analysis worker.
 *
 * Receives raw recorded PCM, runs the VOXA DSP suite and the local Vibrato
 * quality backbone, scores the session, and posts compact progress + results.
 */

import { analyzeTask } from "./analysis.js";
import { scoreSession } from "./scoring.js";
import { VibratoQuality } from "./vibrato.js";

let modelPromise = null;

function getModel() {
  if (!modelPromise) {
    modelPromise = VibratoQuality.load().catch((error) => {
      modelPromise = null;
      throw error;
    });
  }
  return modelPromise;
}

self.onmessage = async (event) => {
  const message = event.data || {};
  if (message.type !== "analyze") return;
  const { id, taskId, samples, sampleRate, targetNote } = message;
  try {
    let vibratoModel = null;
    let engineWarning = null;
    if (taskId !== "breath") {
      self.postMessage({
        type: "progress",
        id,
        ratio: 0.02,
        label: "正在加载本地 Vibrato 声学模型…",
      });
      try {
        vibratoModel = await getModel();
      } catch {
        engineWarning = "Vibrato 模型未能加载，本次使用本机 DSP 完成评估。";
      }
    }
    const raw = await analyzeTask(taskId, samples, sampleRate, {
      targetNote,
      vibratoModel,
      skipVibrato: !vibratoModel,
      onProgress: (progress) => {
        self.postMessage({ type: "progress", id, ...progress });
      },
    });
    const result = scoreSession(taskId, raw);
    if (engineWarning) {
      result.engineWarning = engineWarning;
      result.engine = "VoxCoach DSP（Vibrato 不可用）";
    }
    self.postMessage({ type: "result", id, result });
  } catch (error) {
    const code = error && error.code ? error.code : "ANALYSIS_FAILED";
    const text = error && error.message ? error.message : "分析时出了点问题，请再试一次。";
    self.postMessage({ type: "error", id, code, message: text });
  }
};
