/**
 * Off-main-thread analysis worker.
 *
 * Receives raw recorded PCM, runs the VOXA DSP suite and the local Vibrato
 * quality backbone, scores the session, and posts compact progress + results.
 */

import { analyzeTask } from "./analysis.js";
import { scoreSession } from "./scoring.js";
import { VibratoQuality } from "./vibrato.js";
import {
  analyzeRangeExercise,
  analyzeSequenceExercise,
  analyzeVibratoNote,
} from "./practice.js";
import {
  scoreLabSequence,
  scoreLabVibrato,
  scoreSong,
} from "./practice-scoring.js";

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
  if (message.type === "analyze-practice") {
    await handlePractice(message);
    return;
  }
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

async function handlePractice(message) {
  const { id, kind, samples, sampleRate } = message;
  const options = message.options || {};
  try {
    const needsModel = message.purpose === "song" || kind === "vibrato";
    let vibratoModel = null;
    let engineWarning = null;
    if (needsModel) {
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
    const onProgress = (progress) => {
      self.postMessage({ type: "progress", id, ...progress });
    };
    const analysisOptions = {
      ...options,
      vibratoModel,
      includeVoiceQuality: Boolean(vibratoModel) && needsModel,
      skipVibrato: !vibratoModel,
      onProgress,
    };
    let result;
    if (kind === "sequence") {
      const raw = await analyzeSequenceExercise(samples, sampleRate, message.notes || [], analysisOptions);
      result =
        message.purpose === "song"
          ? scoreSong(raw, message.songMeta || {})
          : scoreLabSequence(raw, message.taskId || options.taskId || "lab-scale");
    } else if (kind === "vibrato") {
      const raw = await analyzeVibratoNote(
        samples,
        sampleRate,
        message.targetMidi,
        {
          ...analysisOptions,
          start: message.start,
          end: message.end,
        }
      );
      result = scoreLabVibrato(raw);
    } else if (kind === "range") {
      result = await analyzeRangeExercise(samples, sampleRate, analysisOptions);
    } else {
      const error = new Error("未知的练习类型。");
      error.code = "BAD_KIND";
      throw error;
    }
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
}
