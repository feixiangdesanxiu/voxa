/**
 * Small, dependency-free DSP toolkit used by the browser and by the tests.
 * Everything here works on mono Float32Array PCM at an arbitrary sample rate.
 */

export function clamp(value, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

export function sigmoid(value) {
  if (value >= 0) {
    const z = Math.exp(-value);
    return 1 / (1 + z);
  }
  const z = Math.exp(value);
  return z / (1 + z);
}

export function mean(values) {
  if (!values || values.length === 0) return NaN;
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += Number(values[i]);
  return sum / values.length;
}

export function std(values, center = null) {
  if (!values || values.length === 0) return NaN;
  const m = center === null ? mean(values) : center;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    const d = Number(values[i]) - m;
    sum += d * d;
  }
  return Math.sqrt(sum / values.length);
}

export function median(values) {
  if (!values || values.length === 0) return NaN;
  const sorted = Array.from(values, Number).sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function percentile(values, p) {
  if (!values || values.length === 0) return NaN;
  const sorted = Array.from(values, Number).sort((a, b) => a - b);
  const position = clamp(p, 0, 1) * (sorted.length - 1);
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  const t = position - lower;
  return sorted[lower] * (1 - t) + sorted[upper] * t;
}

export function dbFromRms(rms) {
  return 20 * Math.log10(Math.max(Number(rms), 1e-9));
}

export function rmsDb(samples) {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return dbFromRms(Math.sqrt(sum / Math.max(1, samples.length)));
}

export function meanDbOf(samples) {
  return rmsDb(samples);
}

export function movingAverage(values, windowSize) {
  const n = values.length;
  const size = Math.max(1, Math.floor(windowSize));
  if (size <= 1) return Float64Array.from(values);
  const out = new Float64Array(n);
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + values[i];
  const half = Math.floor(size / 2);
  for (let i = 0; i < n; i++) {
    const start = Math.max(0, i - half);
    const end = Math.min(n, i - half + size);
    out[i] = (prefix[end] - prefix[start]) / (end - start);
  }
  return out;
}

/**
 * RMS envelope with a fixed frame/hop. Returns dB values plus a noise-gated,
 * small-gap-bridged active mask. Frame centres are at `times`.
 */
export function analyzeEnvelope(samples, sampleRate, options = {}) {
  const {
    frameSec = 0.04,
    hopSec = 0.01,
    bridgeGapsMs = 80,
    peakPercentile = 0.95,
    noisePercentile = 0.05,
  } = options;
  const frameLength = Math.max(8, Math.round(frameSec * sampleRate));
  const hop = Math.max(1, Math.round(hopSec * sampleRate));
  const totalFrames =
    samples.length >= frameLength ? Math.floor((samples.length - frameLength) / hop) + 1 : 1;
  const rms = new Float64Array(totalFrames);
  const db = new Float64Array(totalFrames);

  for (let i = 0; i < totalFrames; i++) {
    const start = samples.length >= frameLength ? i * hop : 0;
    const length = samples.length >= frameLength ? frameLength : samples.length;
    let sum = 0;
    for (let j = 0; j < length; j++) {
      const s = samples[start + j] || 0;
      sum += s * s;
    }
    rms[i] = Math.sqrt(sum / Math.max(1, length));
    db[i] = dbFromRms(rms[i]);
  }

  const peak = percentile(db, peakPercentile);
  const noise = percentile(db, noisePercentile);
  // Three gates: above the room, within 35 dB of the loudest moment, and not
  // below a hard floor. A continuous hiss can occupy almost the whole file, in
  // which case the 5th percentile is not room noise but signal. If peak and
  // "noise" are within 9 dB, fall back to a purely relative gate.
  const thresholdDb =
    peak - noise < 9 ? Math.max(peak - 35, -65) : Math.max(noise + 8, peak - 35, -65);
  const rawActive = new Uint8Array(totalFrames);
  for (let i = 0; i < totalFrames; i++) rawActive[i] = db[i] > thresholdDb ? 1 : 0;

  const maxGapFrames = Math.max(0, Math.round(bridgeGapsMs / 1000 / hopSec));
  const active = new Uint8Array(rawActive);
  for (let i = 0; i < totalFrames; i++) {
    if (active[i]) continue;
    let end = i;
    while (end < totalFrames && !active[end]) end++;
    const gapLength = end - i;
    if (i > 0 && end < totalFrames && gapLength <= maxGapFrames) {
      for (let j = i; j < end; j++) active[j] = 1;
    }
    i = end - 1;
  }

  let firstActive = -1;
  let lastActive = -1;
  let activeCount = 0;
  for (let i = 0; i < totalFrames; i++) {
    if (active[i]) {
      if (firstActive < 0) firstActive = i;
      lastActive = i;
      activeCount++;
    }
  }
  const spanFrames = firstActive >= 0 ? lastActive - firstActive + 1 : 0;
  const times = new Float64Array(totalFrames);
  for (let i = 0; i < totalFrames; i++) {
    times[i] = (i * hop + Math.min(frameLength, samples.length) / 2) / sampleRate;
  }
  return {
    sr: sampleRate,
    frameLength,
    hop,
    hopSec: hop / sampleRate,
    frameSec: frameLength / sampleRate,
    nFrames: totalFrames,
    times,
    rms,
    db,
    active,
    rawActive,
    firstActive,
    lastActive,
    spanFrames,
    activeCount,
    activeDuration: (activeCount * hop) / sampleRate,
    spanDuration: (spanFrames * hop) / sampleRate,
    continuity: spanFrames > 0 ? activeCount / spanFrames : 0,
    noiseDb: noise,
    peakDb: peak,
    thresholdDb,
  };
}

/**
 * YIN fundamental-frequency estimator for one frame.
 * @returns {{hz:number, tau:number, confidence:number, cmnd:number}|null}
 */
export function detectPitch(frame, sampleRate, options = {}) {
  const {
    minFreq = 65,
    maxFreq = 1200,
    threshold = 0.15,
    minConfidence = 0.35,
  } = options;
  const length = frame.length;
  const minTau = Math.max(2, Math.floor(sampleRate / maxFreq));
  const maxTau = Math.min(length - 2, Math.floor(sampleRate / minFreq));
  if (maxTau <= minTau + 2) return null;

  // Remove DC before differencing.
  let average = 0;
  for (let i = 0; i < length; i++) average += frame[i];
  average /= length;
  const centered = new Float64Array(length);
  let energy = 0;
  for (let i = 0; i < length; i++) {
    const v = frame[i] - average;
    centered[i] = v;
    energy += v * v;
  }
  if (energy / length < 1e-12) return null;

  const width = length - maxTau;
  const diff = new Float64Array(maxTau + 1);
  for (let tau = 1; tau <= maxTau; tau++) {
    let sum = 0;
    for (let j = 0; j < width; j++) {
      const d = centered[j] - centered[j + tau];
      sum += d * d;
    }
    diff[tau] = sum;
  }
  const cmnd = new Float64Array(maxTau + 1);
  cmnd[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    running += diff[tau];
    cmnd[tau] = running > 0 ? (diff[tau] * tau) / running : 1;
  }

  let bestTau = -1;
  for (let tau = Math.max(2, minTau); tau < maxTau; tau++) {
    if (cmnd[tau] < threshold && cmnd[tau] <= cmnd[tau - 1] && cmnd[tau] <= cmnd[tau + 1]) {
      bestTau = tau;
      break;
    }
  }
  if (bestTau < 0) {
    let bestValue = Infinity;
    for (let tau = Math.max(2, minTau); tau <= maxTau; tau++) {
      if (cmnd[tau] < bestValue) {
        bestValue = cmnd[tau];
        bestTau = tau;
      }
    }
  }
  if (bestTau < 0) return null;
  const cmndValue = cmnd[bestTau];
  const confidence = clamp(1 - cmndValue, 0, 1);
  if (confidence < minConfidence) return null;

  let refinedTau = bestTau;
  if (bestTau > 1 && bestTau < maxTau) {
    const left = cmnd[bestTau - 1];
    const center = cmnd[bestTau];
    const right = cmnd[bestTau + 1];
    const denominator = left - 2 * center + right;
    if (Math.abs(denominator) > 1e-12) {
      const shift = (0.5 * (left - right)) / denominator;
      if (Math.abs(shift) < 1) refinedTau = bestTau + shift;
    }
  }
  if (refinedTau <= 0) return null;
  return {
    hz: sampleRate / refinedTau,
    tau: refinedTau,
    confidence,
    cmnd: cmndValue,
  };
}

export function confidenceToHnrDb(confidence) {
  const c = clamp(confidence, 1e-4, 0.9999);
  return clamp(10 * Math.log10(c / (1 - c)), 0, 40);
}

/**
 * Frame-by-frame YIN pitch track. Frame length 768 at ~12 kHz gives ~3
 * periods at 65 Hz while staying short enough to follow singing vibrato.
 */
export function pitchTrack(samples, sampleRate, options = {}) {
  const {
    frameLength = Math.round(sampleRate * 0.064),
    hopSec = 0.01,
    minFreq = 65,
    maxFreq = 1200,
    threshold = 0.15,
    minConfidence = 0.35,
  } = options;
  const frameLen = Math.max(64, frameLength);
  const hop = Math.max(1, Math.round(hopSec * sampleRate));
  const nFrames =
    samples.length >= frameLen ? Math.floor((samples.length - frameLen) / hop) + 1 : 0;
  const times = new Float64Array(nFrames);
  const hz = new Float64Array(nFrames);
  const confidence = new Float64Array(nFrames);
  const hnrDb = new Float64Array(nFrames);
  const frameRms = new Float64Array(nFrames);
  const frameDb = new Float64Array(nFrames);
  const voiced = new Uint8Array(nFrames);
  const frame = new Float32Array(frameLen);

  for (let i = 0; i < nFrames; i++) {
    const start = i * hop;
    frame.set(samples.subarray(start, start + frameLen));
    times[i] = (start + frameLen / 2) / sampleRate;
    let sum = 0;
    for (let j = 0; j < frameLen; j++) sum += frame[j] * frame[j];
    const rms = Math.sqrt(sum / frameLen);
    frameRms[i] = rms;
    frameDb[i] = dbFromRms(rms);
    const pitch = detectPitch(frame, sampleRate, { minFreq, maxFreq, threshold, minConfidence });
    if (pitch) {
      hz[i] = pitch.hz;
      confidence[i] = pitch.confidence;
      hnrDb[i] = confidenceToHnrDb(pitch.confidence);
      voiced[i] = 1;
    }
  }
  return {
    sr: sampleRate,
    frameLen,
    hop,
    hopSec: hop / sampleRate,
    nFrames,
    times,
    hz,
    confidence,
    hnrDb,
    frameRms,
    frameDb,
    voiced,
  };
}

/** In-place radix-2 FFT. `re` and `im` must have the same power-of-two length. */
export function fft(re, im) {
  const n = re.length;
  if (n <= 1) return;
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = (-2 * Math.PI) / len;
    const wLenRe = Math.cos(angle);
    const wLenIm = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      const half = len >> 1;
      for (let k = 0; k < half; k++) {
        const uRe = re[i + k];
        const uIm = im[i + k];
        const vRe = re[i + k + half] * wRe - im[i + k + half] * wIm;
        const vIm = re[i + k + half] * wIm + im[i + k + half] * wRe;
        re[i + k] = uRe + vRe;
        im[i + k] = uIm + vIm;
        re[i + k + half] = uRe - vRe;
        im[i + k + half] = uIm - vIm;
        const nextWRe = wRe * wLenRe - wIm * wLenIm;
        const nextWIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextWRe;
        wIm = nextWIm;
      }
    }
  }
}

function nextPowerOfTwo(value) {
  let n = 1;
  while (n < value) n <<= 1;
  return n;
}

export function hannWindow(length) {
  const window = new Float64Array(length);
  for (let i = 0; i < length; i++) {
    window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(1, length - 1));
  }
  return window;
}

/**
 * Resonance statistics over voiced frames: spectral centroid, 2–4 kHz "ring"
 * ratio and 100–500 Hz body ratio. Values are medians across stable frames.
 */
export function spectralStats(samples, sampleRate, pitch, options = {}) {
  const { activeMask = null, frameSize = 1024 } = options;
  const nfft = nextPowerOfTwo(frameSize);
  const window = hannWindow(nfft);
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);
  const centroids = [];
  const rings = [];
  const bodies = [];
  const maxFreq = Math.min(5000, sampleRate / 2 - 1);
  const nyquistBin = nfft / 2;

  for (let i = 0; i < pitch.nFrames; i++) {
    if (!pitch.voiced[i]) continue;
    if (activeMask && !activeMask[i]) continue;
    const center = Math.round(pitch.times[i] * sampleRate);
    const start = center - (nfft >> 1);
    let sumSquares = 0;
    for (let j = 0; j < nfft; j++) {
      const sourceIndex = start + j;
      const value = sourceIndex >= 0 && sourceIndex < samples.length ? samples[sourceIndex] : 0;
      sumSquares += value * value;
      re[j] = value * window[j];
      im[j] = 0;
    }
    if (sumSquares < 1e-9) continue;
    fft(re, im);

    let weighted = 0;
    let magnitudeSum = 0;
    let total = 0;
    let ring = 0;
    let body = 0;
    for (let bin = 1; bin < nyquistBin; bin++) {
      const freq = (bin * sampleRate) / nfft;
      if (freq < 80 || freq > maxFreq) continue;
      const magnitude = Math.hypot(re[bin], im[bin]);
      const power = magnitude * magnitude;
      weighted += freq * magnitude;
      magnitudeSum += magnitude;
      total += power;
      if (freq >= 2000 && freq <= 4000) ring += power;
      if (freq >= 100 && freq <= 500) body += power;
    }
    if (total <= 0 || magnitudeSum <= 0) continue;
    centroids.push(weighted / magnitudeSum);
    rings.push(ring / total);
    bodies.push(body / total);
  }
  return {
    centroidHz: centroids.length ? median(centroids) : NaN,
    ringRatio: rings.length ? median(rings) : NaN,
    bodyRatio: bodies.length ? median(bodies) : NaN,
    frames: centroids.length,
  };
}

/** Peak finding with prominence, amplitude filter and minimum spacing. */
export function findProminentPeaks(values, options = {}) {
  const { minDistance = 10, minProminence = 0, minHeight = -Infinity } = options;
  const n = values.length;
  if (n < 3) return [];
  const candidates = [];
  for (let i = 1; i < n - 1; i++) {
    const value = values[i];
    if (value < minHeight) continue;
    if (value > values[i - 1] && value >= values[i + 1]) {
      candidates.push(i);
    }
  }
  const withProminence = [];
  for (const index of candidates) {
    const peak = values[index];
    let leftMin = peak;
    for (let j = index - 1; j >= 0; j--) {
      if (values[j] > peak) break;
      if (values[j] < leftMin) leftMin = values[j];
    }
    let rightMin = peak;
    for (let j = index + 1; j < n; j++) {
      if (values[j] > peak) break;
      if (values[j] < rightMin) rightMin = values[j];
    }
    const prominence = peak - Math.max(leftMin, rightMin);
    if (prominence >= minProminence) withProminence.push({ index, value: peak, prominence });
  }
  withProminence.sort((a, b) => b.value - a.value);
  const accepted = [];
  for (const candidate of withProminence) {
    if (accepted.every((p) => Math.abs(p.index - candidate.index) >= minDistance)) {
      accepted.push(candidate);
    }
  }
  accepted.sort((a, b) => a.index - b.index);
  return accepted;
}

/**
 * Time from 20% to 80% of a local peak on a lightly smoothed waveform. Used
 * as a proxy for consonant/onset crispness; not a phoneme recogniser.
 */
export function measureRiseMs(envelope, peakIndex, hopSec, options = {}) {
  const { peakFraction = 0.8, lowFraction = 0.2, maxLookback = 0.35 } = options;
  const peakValue = envelope[peakIndex];
  if (!(peakValue > 0)) return NaN;
  const lookback = Math.min(
    peakIndex,
    Math.max(3, Math.round(maxLookback / hopSec))
  );
  const startIndex = peakIndex - lookback;
  let lowIndex = -1;
  for (let i = startIndex; i <= peakIndex; i++) {
    if (envelope[i] <= peakValue * lowFraction) lowIndex = i;
  }
  if (lowIndex === peakIndex) lowIndex = Math.max(startIndex, peakIndex - 1);
  if (lowIndex < 0) lowIndex = startIndex;
  const highThreshold = peakValue * peakFraction;
  let highIndex = -1;
  for (let i = lowIndex; i <= peakIndex; i++) {
    if (envelope[i] >= highThreshold) {
      highIndex = i;
      break;
    }
  }
  if (highIndex < 0) return NaN;
  return Math.max(0, (highIndex - lowIndex) * hopSec * 1000);
}

/**
 * Windowed-sinc resampler. 48 kHz mic audio is brought to 16 kHz for the
 * Vibrato window without aliasing; return length is floor(n * target / source).
 */
export function resampleWindowedSinc(samples, sourceRate, targetRate = 16000) {
  if (sourceRate === targetRate) return Float32Array.from(samples);
  const ratio = sourceRate / targetRate;
  const fc = ratio > 1 ? 0.45 / ratio : 0.45; // cycles/sample
  const half = Math.max(8, Math.ceil(6 * ratio));
  const taps = new Float64Array(2 * half + 1);
  let tapSum = 0;
  for (let k = 0; k <= 2 * half; k++) {
    const n = k - half;
    const sinc = n === 0 ? 1 : Math.sin(2 * Math.PI * fc * n) / (2 * Math.PI * fc * n);
    const window = 0.54 - 0.46 * Math.cos((2 * Math.PI * k) / (2 * half));
    taps[k] = 2 * fc * sinc * window;
    tapSum += taps[k];
  }
  for (let k = 0; k < taps.length; k++) taps[k] /= tapSum;

  const n = samples.length;
  const filtered = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = -half; k <= half; k++) {
      const sourceIndex = i + k;
      if (sourceIndex >= 0 && sourceIndex < n) {
        sum += samples[sourceIndex] * taps[k + half];
      }
    }
    filtered[i] = sum;
  }
  const outLength = Math.floor((n * targetRate) / sourceRate);
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const position = i * ratio;
    const lower = Math.floor(position);
    const upper = Math.min(n - 1, lower + 1);
    const t = position - lower;
    out[i] = filtered[lower] * (1 - t) + filtered[upper] * t;
  }
  return out;
}

/** Simple averaging decimator used only for our own lightweight DSP. */
export function decimateAverage(samples, factor) {
  const f = Math.max(1, Math.floor(factor));
  if (f === 1) return Float32Array.from(samples);
  const n = Math.floor(samples.length / f);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    const start = i * f;
    for (let j = 0; j < f; j++) sum += samples[start + j];
    out[i] = sum / f;
  }
  return out;
}

/** Downsample a time series for a compact SVG chart. */
export function downsampleSeries(xs, ys, maxPoints = 200) {
  if (!xs || xs.length <= maxPoints) {
    return {
      xs: Array.from(xs || []),
      ys: Array.from(ys || []),
    };
  }
  const outX = [];
  const outY = [];
  const step = (xs.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i++) {
    const index = Math.round(i * step);
    outX.push(xs[index]);
    outY.push(ys[index]);
  }
  return { xs: outX, ys: outY };
}

/** Linear interpolation of a series at a given x. */
export function interpolateSeries(xs, ys, x) {
  if (!xs.length) return NaN;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
  let low = 0;
  let high = xs.length - 1;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (xs[mid] <= x) low = mid;
    else high = mid;
  }
  const t = (x - xs[low]) / (xs[high] - xs[low]);
  return ys[low] * (1 - t) + ys[high] * t;
}
