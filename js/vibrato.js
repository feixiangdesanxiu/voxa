/**
 * On-device inference for the quality head of Vibrato v2.2.
 *
 * Upstream: Vibrato-ai/vibrato-v2 (Apache-2.0), a multi-task vocal-quality CNN
 * trained on VocalSet. This file implements only the encoder + quality head
 * (5 outputs: brightness, breathiness, strain, power, stability) with
 * BatchNorm folded into the convolutions. No network or WebGL is required.
 *
 * Input to a crop: 4,000 raw samples at 16 kHz (0.25 s), channel-first, no
 * additional normalisation. The runtime is intentionally small enough to run
 * on the main thread for a handful of crops; callers should yield between
 * crops so the UI can repaint.
 */

export const QUALITY_DIMS = ["brightness", "breathiness", "strain", "power", "stability"];
export const VIBRATO_SAMPLE_RATE = 16000;
export const VIBRATO_WINDOW = 4000;

function reluInPlace(values) {
  for (let i = 0; i < values.length; i++) {
    if (values[i] < 0) values[i] = 0;
  }
  return values;
}

function sigmoid(x) {
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1 / (1 + z);
  }
  const z = Math.exp(x);
  return z / (1 + z);
}

/**
 * @param {Float32Array} input channel-major [inChannels * inputLength]
 * @param {{weights: Float32Array, bias: Float32Array, outChannels: number,
 *          inChannels: number, kernel: number, stride: number, padding: number}} layer
 * @param {number} inputLength
 */
function conv1d(input, layer, inputLength) {
  const { weights, bias, outChannels, inChannels, kernel, stride, padding } = layer;
  const outputLength = Math.floor((inputLength + 2 * padding - kernel) / stride) + 1;
  if (outputLength <= 0) throw new Error("conv1d output length is not positive");
  const output = new Float32Array(outChannels * outputLength);

  for (let oc = 0; oc < outChannels; oc++) {
    const outStart = oc * outputLength;
    const b = bias[oc];
    for (let t = 0; t < outputLength; t++) output[outStart + t] = b;

    for (let ic = 0; ic < inChannels; ic++) {
      const inStart = ic * inputLength;
      const wStart = (oc * inChannels + ic) * kernel;
      for (let k = 0; k < kernel; k++) {
        const w = weights[wStart + k];
        if (w === 0) continue;
        const offset = k - padding;
        let t0 = Math.ceil(-offset / stride);
        if (t0 < 0) t0 = 0;
        let t1 = Math.floor((inputLength - 1 - offset) / stride) + 1;
        if (t1 > outputLength) t1 = outputLength;
        let p = inStart + offset + t0 * stride;
        let q = outStart + t0;
        for (let t = t0; t < t1; t++) {
          output[q++] += w * input[p];
          p += stride;
        }
      }
    }
    for (let t = 0; t < outputLength; t++) {
      if (output[outStart + t] < 0) output[outStart + t] = 0;
    }
  }
  return { data: output, length: outputLength };
}

function linear(input, layer) {
  const { weights, bias, outFeatures, inFeatures } = layer;
  const out = new Float32Array(outFeatures);
  for (let o = 0; o < outFeatures; o++) {
    let sum = bias[o];
    const start = o * inFeatures;
    for (let i = 0; i < inFeatures; i++) sum += weights[start + i] * input[i];
    out[o] = sum;
  }
  if (layer.relu) reluInPlace(out);
  return out;
}

export class VibratoQuality {
  /**
   * @param {object} manifest parsed vibrato-v2_2-quality.json
   * @param {ArrayBuffer} weightsBuffer little-endian float32 buffer
   */
  constructor(manifest, weightsBuffer) {
    if (manifest.sampleRate !== VIBRATO_SAMPLE_RATE || manifest.windowSamples !== VIBRATO_WINDOW) {
      throw new Error("Unsupported Vibrato manifest audio configuration");
    }
    this.manifest = manifest;
    this.source = new Float32Array(weightsBuffer);
    this.weights = new Map();
    for (const layer of manifest.layers) {
      if (layer.weights.offset + layer.weights.length > this.source.length) {
        throw new Error(`Vibrato weight buffer is truncated at ${layer.name}`);
      }
      const slice = this.source.subarray(
        layer.weights.offset,
        layer.weights.offset + layer.weights.length
      );
      let biasSlice = null;
      if (layer.bias) {
        biasSlice = this.source.subarray(
          layer.bias.offset,
          layer.bias.offset + layer.bias.length
        );
      }
      this.weights.set(layer.name, {
        ...layer,
        weights: slice,
        bias: biasSlice,
      });
    }
    this.convLayers = manifest.layers.filter((l) => l.type === "conv1d");
    this.linearLayers = manifest.layers.filter((l) => l.type === "linear");

    // Basic structural validation so a mismatched bin fails loudly.
    for (const layer of this.convLayers) {
      const expected = layer.outChannels * layer.inChannels * layer.kernel;
      if (layer.weights.length !== expected) {
        throw new Error(`Unexpected weight count for ${layer.name}`);
      }
    }
    for (const layer of this.linearLayers) {
      if (layer.weights.length !== layer.inFeatures * layer.outFeatures) {
        throw new Error(`Unexpected weight count for ${layer.name}`);
      }
    }
  }

  /**
   * @param {Float32Array} crop exactly 4,000 samples at 16 kHz, raw amplitude
   * @returns {number[]} brightness, breathiness, strain, power, stability in [0,1]
   */
  inferCrop(crop) {
    if (!(crop instanceof Float32Array) || crop.length !== VIBRATO_WINDOW) {
      throw new Error("Vibrato expects a Float32Array of exactly 4000 samples");
    }
    let input = { data: crop, length: VIBRATO_WINDOW };
    let channels = 1;
    for (const layerMeta of this.convLayers) {
      const layer = this.weights.get(layerMeta.name);
      const next = conv1d(input.data, layer, input.length);
      input = next;
      channels = layer.outChannels;
    }
    // Global average pooling over time.
    const pooled = new Float32Array(channels);
    for (let c = 0; c < channels; c++) {
      let sum = 0;
      const start = c * input.length;
      for (let t = 0; t < input.length; t++) sum += input.data[start + t];
      pooled[c] = sum / input.length;
    }
    let features = pooled;
    for (const layerMeta of this.linearLayers) {
      features = linear(features, this.weights.get(layerMeta.name));
    }
    return Array.from(features, (v) => sigmoid(v));
  }

  /**
   * Average quality over up to `maxCrops` evenly spaced crops.
   *
   * @param {Float32Array} audio16k mono audio at 16 kHz
   * @param {object} [options]
   * @param {number} [options.maxCrops=6]
   * @param {number} [options.centerStart=0] fraction of audio to skip at the start
   * @param {number} [options.centerEnd=0] fraction of audio to skip at the end
   * @param {number[]} [options.centerTimes] explicit crop-centre times (seconds)
   * @param {(done:number,total:number)=>void} [options.onProgress]
   * @returns {Promise<{quality:number[], crops:number, std:number[]}>}
   */
  async analyze(audio16k, options = {}) {
    const {
      maxCrops = 6,
      centerStart = 0.08,
      centerEnd = 0.12,
      centerTimes = null,
      onProgress = null,
    } = options;
    if (!(audio16k instanceof Float32Array)) throw new Error("audio16k must be a Float32Array");
    const half = VIBRATO_WINDOW / 2;
    let centers = [];
    if (centerTimes && centerTimes.length) {
      // Convert seconds to sample positions inside the 16 kHz signal.
      centers = centerTimes
        .slice(0, maxCrops)
        .map((seconds) => Math.round(Number(seconds) * VIBRATO_SAMPLE_RATE));
    } else if (audio16k.length >= VIBRATO_WINDOW) {
      const total = audio16k.length;
      for (let i = 0; i < maxCrops; i++) {
        const frac = maxCrops === 1 ? 0.5 : i / (maxCrops - 1);
        const t = centerStart + (centerEnd - centerStart) * frac;
        centers.push(t * total);
      }
    } else {
      // Pad short clips with silence at the end so a quiet window can still run.
      centers = [Math.min(audio16k.length / 2, audio16k.length - 1)];
      if (centers[0] < 0) centers[0] = 0;
    }

    const sum = new Float64Array(QUALITY_DIMS.length);
    const sumSq = new Float64Array(QUALITY_DIMS.length);
    let count = 0;
    for (let i = 0; i < centers.length; i++) {
      const crop = new Float32Array(VIBRATO_WINDOW);
      const start = Math.round(centers[i] - half);
      if (start >= 0 && start + VIBRATO_WINDOW <= audio16k.length) {
        crop.set(audio16k.subarray(start, start + VIBRATO_WINDOW));
      } else {
        for (let j = 0; j < VIBRATO_WINDOW; j++) {
          const sourceIndex = start + j;
          if (sourceIndex >= 0 && sourceIndex < audio16k.length) {
            crop[j] = audio16k[sourceIndex];
          }
        }
      }
      const q = this.inferCrop(crop);
      for (let d = 0; d < q.length; d++) {
        sum[d] += q[d];
        sumSq[d] += q[d] * q[d];
      }
      count++;
      if (onProgress) onProgress(i + 1, centers.length);
      // Let the browser paint progress before the next heavy crop.
      if (i + 1 < centers.length) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
    const quality = [];
    const std = [];
    for (let d = 0; d < QUALITY_DIMS.length; d++) {
      const mean = sum[d] / count;
      quality.push(mean);
      std.push(Math.sqrt(Math.max(0, sumSq[d] / count - mean * mean)));
    }
    return { quality, std, crops: count };
  }

  /**
   * @param {string} baseUrl directory containing the two Vibrato files
   */
  static async load(baseUrl = new URL("../models", import.meta.url).href) {
    const base = baseUrl.replace(/\/$/, "");
    const [manifestResponse, weightsResponse] = await Promise.all([
      fetch(`${base}/vibrato-v2_2-quality.json`),
      fetch(`${base}/vibrato-v2_2-quality.bin`),
    ]);
    if (!manifestResponse.ok || !weightsResponse.ok) {
      throw new Error("无法加载 Vibrato 本地模型文件");
    }
    const manifest = await manifestResponse.json();
    const weightsBuffer = await weightsResponse.arrayBuffer();
    return new VibratoQuality(manifest, weightsBuffer);
  }
}

export { sigmoid };
