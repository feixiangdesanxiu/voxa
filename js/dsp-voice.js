/**
 * Extended acoustic voice metrics for VOXA.
 *
 * This module is intentionally self-contained: it is a browser-compatible ESM
 * module with no Node.js or third-party dependencies. All inputs are mono
 * Float32/Float64 voice-band PCM, normally the ~12 kHz decimated stream used by
 * js/analysis.js. The caller is responsible for resampling higher-rate audio.
 *
 * The metrics here are supplementary, auditable signal-processing indicators,
 * not clinical measurements (Praat-style or otherwise) and not medical advice.
 *
 * Metrics
 * -------
 * formants
 *   Linear-prediction (LPC) spectral-envelope peaks. For every selected voiced
 *   frame: remove DC, pre-emphasise (~0.97), Hann window, autocorrelation,
 *   Levinson-Durbin, then evaluate 1/|A(e^jw)| on a 5 Hz grid (up to the
 *   Nyquist-aware ceiling, <= 5.5 kHz) and pick local maxima. F1 is the first
 *   plausible peak in 250-1000 Hz and F2 is the next peak after it (at least
 *   `minFormantSeparationHz` higher) in 700-3200 Hz. Using ascending frequency
 *   order (rather than "strongest peak per band") keeps F1/F2 in the right
 *   order for back vowels whose F2 is below 1 kHz. Frames with low HNR are
 *   skipped when enough good frames exist. The returned values are medians
 *   over the frames; `reliable` requires at least 3 frames, >= 60 % of them
 *   within 15 % of both medians, and a median f0 <= 500 Hz (with sparse
 *   harmonics above that, this LPC envelope method is not trustworthy).
 *
 * perturbation
 *   Cycle-by-cycle jitter and shimmer, not frame-to-frame f0 statistics.
 *   For each contiguous voiced run, the retained centre slice (at most
 *   maxCyclesPerRun cycles) is band-limited with zero-phase (forward-backward)
 *   Butterworth filters: a 2nd-order high-pass at 0.5 x local median f0 and a
 *   4th-order low-pass at 1.35 x local median f0. This isolates the
 *   fundamental from rumble and upper harmonics. Positive peaks are picked
 *   with parabolic interpolation. For consecutive peaks with intervals T_i
 *   (in samples) and ending-peak amplitudes A_i:
 *
 *       jitter%  = 100 * mean(|T_i - T_{i-1}|) / mean(T_i)
 *       shimmer% = 100 * mean(|A_i - A_{i-1}|) / mean(A_i)
 *
 *   Intervals/amplitudes far from the run's median are excluded as outliers,
 *   and only consecutive inlier sequences of at least 3 periods contribute.
 *   Each run yields one estimate; the reported jitter/shimmer is the median
 *   across up to `maxPerturbationRuns` successful runs (longest tried first).
 *   `cycles` is the total number of cycle intervals used across those runs. If
 *   no run has enough reliable cycles both metrics are null. These are
 *   estimates, not Praat/Praat-equivalent clinical measures.
 *
 * cppsDb
 *   A CPPS-like (UNSMOOTHED, not Praat's smoothed CPPS) cepstral peak
 *   prominence. Per selected voiced frame: remove DC, Hann window, zero-pad to
 *   twice the frame length, FFT, take 20*log10(|X|) in dB (floored at 1e-12),
 *   mirror the real log-magnitude spectrum and inverse FFT to obtain the real
 *   cepstrum. Within the quefrency range ~1/500 s to ~1/70 s a least-squares
 *   line is fitted to the cepstrum and the maximum residual above that line is
 *   taken as the frame's prominence. The result is the median over frames in
 *   dB-like units. We do NOT additionally divide the residual by its standard
 *   deviation (that would make it dimensionless rather than dB-like). This is
 *   an unsmoothed CPPS-like measure; values are not comparable to Praat's
 *   smoothed CPPS without calibration.
 *
 * `samplesAnalyzed` is the number of source samples covered by voiced (and,
 * when `env` is supplied, active) frames, i.e. the approximate voiced span
 * that was eligible for analysis. Frames are sampled from that set for speed.
 * Frames quieter than -120 dBFS RMS or whose centre lies outside the samples
 * are ignored even if the pitch track calls them voiced.
 *
 * All returned numeric metrics are finite or null; non-finite samples are
 * treated as zero. Missing/invalid pitch, silence, or too-short input yields
 * the structured empty result rather than throwing.
 */

const TWO_PI = 2 * Math.PI;

const DEFAULT_OPTIONS = {
  // Formants (LPC)
  maxFormantFrames: 16,
  formantWindow: 1024,
  lpcOrder: null, // null -> min(14, round(sampleRate / 1000) + 2), at least 8
  preEmphasis: 0.97,
  minHnrDb: 6,
  minFormantSeparationHz: 150,
  maxFormantFrequencyHz: 5500,
  maxFormantF0Hz: 500,
  formantGridStartHz: 50,
  formantStepHz: 5,
  // CPPS
  maxCppsFrames: 24,
  cppsFrameLength: 1024,
  // Jitter / shimmer
  maxPerturbationRuns: 5,
  maxCyclesPerRun: 150,
  minRunFrames: 6,
  minCyclesPerRun: 4,
  cycleLowpassMultiple: 1.35,
  cycleHighpassMultiple: 0.5,
  minCycleAmplitudeFraction: 0.15,
};

/* ------------------------------------------------------------------------- */
/* Small numeric helpers                                                     */
/* ------------------------------------------------------------------------- */

function emptyResult() {
  return {
    formants: { f1: null, f2: null, frames: 0, reliable: false },
    perturbation: { jitterPercent: null, shimmerPercent: null, cycles: 0 },
    cppsDb: null,
    samplesAnalyzed: 0,
  };
}

function median(values) {
  const list = [];
  for (let i = 0; i < values.length; i++) {
    const v = Number(values[i]);
    if (Number.isFinite(v)) list.push(v);
  }
  if (list.length === 0) return NaN;
  list.sort((a, b) => a - b);
  const mid = list.length >> 1;
  return list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
}

function roundFinite(value, digits) {
  if (!Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return Number.isFinite(rounded) ? rounded : null;
}

function nextPowerOfTwo(value) {
  let n = 1;
  while (n < value) n <<= 1;
  return n;
}

function makeHann(length) {
  const window = new Float64Array(length);
  if (length <= 1) {
    if (length === 1) window[0] = 1;
    return window;
  }
  for (let i = 0; i < length; i++) {
    window[i] = 0.5 - 0.5 * Math.cos((TWO_PI * i) / (length - 1));
  }
  return window;
}

function subtractMean(values) {
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i];
  const mean = sum / Math.max(1, values.length);
  for (let i = 0; i < values.length; i++) values[i] -= mean;
}

/**
 * In-place radix-2 FFT. `re` and `im` must share a power-of-two length.
 * Kept local so this module does not depend on dsp.js or Node APIs.
 */
function fft(re, im) {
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
    const angle = (-TWO_PI) / len;
    const wLenRe = Math.cos(angle);
    const wLenIm = Math.sin(angle);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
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

/** Inverse FFT of a complex spectrum with a power-of-two length, in place. */
function ifft(re, im) {
  const n = re.length;
  for (let i = 0; i < n; i++) im[i] = -im[i];
  fft(re, im);
  for (let i = 0; i < n; i++) {
    re[i] /= n;
    im[i] = -im[i] / n;
  }
}

function sampleAt(samples, index) {
  return index >= 0 && index < samples.length ? samples[index] : 0;
}

/**
 * Copy input samples into a Float64Array, replacing non-finite values with 0.
 * Returns null for missing/non-array-ish input.
 */
function finiteSamples(samples) {
  if (!samples || typeof samples.length !== "number") return null;
  const length = Math.floor(samples.length);
  if (!(length > 0)) return null;
  const out = new Float64Array(length);
  for (let i = 0; i < length; i++) {
    const v = Number(samples[i]);
    out[i] = Number.isFinite(v) ? v : 0;
  }
  return out;
}

function pickEvenly(items, limit) {
  const max = Math.max(1, Math.floor(limit));
  if (items.length <= max) return items.slice();
  if (max === 1) return [items[Math.floor((items.length - 1) / 2)]];
  const out = [];
  for (let k = 0; k < max; k++) {
    out.push(items[Math.round((k * (items.length - 1)) / (max - 1))]);
  }
  return out;
}

/* ------------------------------------------------------------------------- */
/* Pitch / envelope frame selection                                          */
/* ------------------------------------------------------------------------- */

function pitchFrameCount(pitch) {
  if (!pitch || typeof pitch !== "object") return 0;
  const n = Number(pitch.nFrames);
  if (Number.isFinite(n) && n > 0) return Math.floor(n);
  const lengths = [pitch.times, pitch.voiced, pitch.hz]
    .filter((array) => array && Number.isFinite(array.length))
    .map((array) => array.length);
  return lengths.length ? Math.min(...lengths) : 0;
}

function pitchCenterSeconds(pitch, index, sampleRate) {
  if (pitch.times) {
    const t = Number(pitch.times[index]);
    if (Number.isFinite(t)) return t;
  }
  const hopSamples =
    Number.isFinite(pitch.hop) && pitch.hop > 0
      ? pitch.hop
      : Number.isFinite(pitch.hopSec) && pitch.hopSec > 0
        ? pitch.hopSec * sampleRate
        : null;
  const frameLength =
    Number.isFinite(pitch.frameLen) && pitch.frameLen > 0
      ? pitch.frameLen
      : Number.isFinite(pitch.frameLength) && pitch.frameLength > 0
        ? pitch.frameLength
        : 0;
  if (hopSamples !== null) {
    return (index * hopSamples + frameLength / 2) / sampleRate;
  }
  return null;
}

function estimateHopSamples(pitch, sampleRate) {
  if (Number.isFinite(pitch.hop) && pitch.hop > 0) return pitch.hop;
  if (pitch.times && pitch.times.length > 1) {
    const diffs = [];
    const limit = Math.min(pitch.times.length - 1, 200);
    for (let i = 1; i <= limit; i++) {
      const d = (Number(pitch.times[i]) - Number(pitch.times[i - 1])) * sampleRate;
      if (Number.isFinite(d) && d > 0) diffs.push(d);
    }
    const m = median(diffs);
    if (Number.isFinite(m) && m > 0) return m;
  }
  if (Number.isFinite(pitch.hopSec) && pitch.hopSec > 0) {
    return pitch.hopSec * sampleRate;
  }
  return Math.max(1, Math.round(0.01 * sampleRate));
}

function nearestTimeIndex(times, target) {
  let low = 0;
  let high = times.length - 1;
  const first = Number(times[0]);
  const last = Number(times[high]);
  if (target <= first) return 0;
  if (target >= last) return high;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (Number(times[mid]) <= target) low = mid;
    else high = mid;
  }
  const lowDiff = target - Number(times[low]);
  const highDiff = Number(times[high]) - target;
  return lowDiff <= highDiff ? low : high;
}

/**
 * Mirrors the pitch-frame -> envelope-frame mapping used by analysis.js
 * (`activeAtPitch`), but supports envelope objects that only expose `times`.
 * Returns true when the frame is allowed (or when no usable mask exists).
 */
function envAllowsFrame(env, index, time, pitchFrameCount, sampleRate) {
  if (!env || !env.active) return true;
  const active = env.active;
  if (!Number.isFinite(active.length) || active.length === 0) return true;
  if (env.times && env.times.length === active.length) {
    const j = nearestTimeIndex(env.times, time);
    return j >= 0 && j < active.length ? !!active[j] : false;
  }
  const envSr = Number.isFinite(env.sr) && env.sr > 0 ? env.sr : sampleRate;
  const frameLength = Number.isFinite(env.frameLength) ? env.frameLength : null;
  const hopSec =
    Number.isFinite(env.hopSec) && env.hopSec > 0
      ? env.hopSec
      : Number.isFinite(env.hop) && env.hop > 0
        ? env.hop / envSr
        : null;
  if (frameLength !== null && hopSec !== null) {
    const j = Math.round((time - frameLength / (2 * envSr)) / hopSec);
    return j >= 0 && j < active.length ? !!active[j] : false;
  }
  if (active.length === pitchFrameCount) return !!active[index];
  return true;
}

/**
 * Collect voiced pitch frames that pass the envelope gate. Each item is
 * `{ index, time, hz, hnr }`; `hnr` is null when not available.
 */
function collectVoicedFrames(pitch, env, sampleRate, samples) {
  const frames = [];
  const nFrames = pitchFrameCount(pitch);
  if (!pitch || !pitch.hz || nFrames <= 0) return frames;
  const voiced = pitch.voiced;
  const hnr = pitch.hnrDb;
  const halfWindow = Math.max(4, Math.round(0.01 * sampleRate));
  for (let i = 0; i < nFrames; i++) {
    const hz = Number(pitch.hz[i]);
    if (!Number.isFinite(hz) || hz <= 0) continue;
    const isVoiced = voiced ? !!voiced[i] : true;
    if (!isVoiced) continue;
    const time = pitchCenterSeconds(pitch, i, sampleRate);
    if (time === null || !Number.isFinite(time) || time < 0) continue;
    if (!envAllowsFrame(env, i, time, nFrames, sampleRate)) continue;
    const center = time * sampleRate;
    if (center < 0 || center > samples.length - 1) continue;
    // Ignore digital silence even if a caller's pitch track marks it voiced.
    // Threshold is -120 dBFS RMS: far below any usable microphone signal.
    const start = Math.max(0, Math.floor(center) - halfWindow);
    const end = Math.min(samples.length, Math.floor(center) + halfWindow + 1);
    let sumSquares = 0;
    for (let j = start; j < end; j++) sumSquares += samples[j] * samples[j];
    const rms = Math.sqrt(sumSquares / Math.max(1, end - start));
    if (!(rms > 1e-6)) continue;
    const hnrValue = hnr && Number.isFinite(Number(hnr[i])) ? Number(hnr[i]) : null;
    frames.push({ index: i, time, hz, hnr: hnrValue });
  }
  return frames;
}

/**
 * Number of source samples covered by the union of `[center - hop/2,
 * center + hop/2]` intervals of the eligible voiced frames.
 */
function countVoicedSamples(frames, hopSamples, totalSamples, sampleRate) {
  if (!frames.length) return 0;
  const half = hopSamples / 2;
  const intervals = [];
  for (const frame of frames) {
    const center = frame.time * sampleRate;
    const start = Math.max(0, Math.min(totalSamples, Math.round(center - half)));
    const end = Math.max(0, Math.min(totalSamples, Math.round(center + half)));
    if (end > start) intervals.push([start, end]);
  }
  if (!intervals.length) return 0;
  intervals.sort((a, b) => a[0] - b[0]);
  let total = 0;
  let currentStart = intervals[0][0];
  let currentEnd = intervals[0][1];
  for (let i = 1; i < intervals.length; i++) {
    const [start, end] = intervals[i];
    if (start <= currentEnd) {
      if (end > currentEnd) currentEnd = end;
    } else {
      total += currentEnd - currentStart;
      currentStart = start;
      currentEnd = end;
    }
  }
  total += currentEnd - currentStart;
  return total;
}

/* ------------------------------------------------------------------------- */
/* LPC formants                                                              */
/* ------------------------------------------------------------------------- */

/**
 * Levinson-Durbin recursion. `autocorrelation` has length >= order + 1 and
 * must be positive definite-ish. Returns all-pole coefficients a[1..order]
 * (a[0] unused/0) with x[n] ~ sum a[k] x[n-k], or null if unstable.
 */
function levinsonDurbin(autocorrelation, order) {
  const r0 = autocorrelation[0];
  if (!Number.isFinite(r0) || !(r0 > 0)) return null;
  const a = new Float64Array(order + 1);
  let error = r0;
  for (let i = 1; i <= order; i++) {
    let acc = autocorrelation[i];
    for (let j = 1; j < i; j++) acc -= a[j] * autocorrelation[i - j];
    const k = acc / error;
    if (!Number.isFinite(k) || Math.abs(k) >= 1) return null;
    const previous = a.slice();
    a[i] = k;
    for (let j = 1; j < i; j++) a[j] = previous[j] - k * previous[i - j];
    error *= 1 - k * k;
    if (!(error > 0) || !Number.isFinite(error)) return null;
  }
  return a;
}

function findSpectralPeaks(envelope, gridStart, step, lowHz, highHz) {
  const count = envelope.length;
  if (count < 3) return [];
  const lowIndex = Math.max(1, Math.ceil((lowHz - gridStart) / step));
  const highIndex = Math.min(count - 2, Math.floor((highHz - gridStart) / step));
  const peaks = [];
  for (let i = lowIndex; i <= highIndex; i++) {
    const left = envelope[i - 1];
    const middle = envelope[i];
    const right = envelope[i + 1];
    if (!(middle > left && middle > right)) continue;
    const denominator = left - 2 * middle + right;
    if (!(denominator < 0)) continue;
    let delta = (0.5 * (left - right)) / denominator;
    if (!Number.isFinite(delta)) delta = 0;
    if (delta > 0.5) delta = 0.5;
    else if (delta < -0.5) delta = -0.5;
    const magnitude = middle - 0.5 * denominator * delta * delta;
    const frequency = gridStart + (i + delta) * step;
    if (!Number.isFinite(frequency) || !Number.isFinite(magnitude)) continue;
    peaks.push({ frequency, magnitude });
  }
  peaks.sort((a, b) => a.frequency - b.frequency);
  return peaks;
}

/**
 * Estimate F1/F2 for one frame via LPC envelope peak picking. Returns
 * `{f1, f2}` in Hz or null when the frame has no plausible pair.
 */
function estimateFrameFormants(
  samples,
  sampleRate,
  centerSample,
  windowLength,
  window,
  order,
  preEmphasis,
  maxFormantFrequency,
  gridStart,
  gridStep,
  minSeparation
) {
  const half = windowLength >> 1;
  const frameStart = centerSample - half;
  // Read one extra sample before the window so pre-emphasis has context.
  const raw = new Float64Array(windowLength + 1);
  let mean = 0;
  for (let i = 0; i <= windowLength; i++) {
    const value = sampleAt(samples, frameStart - 1 + i);
    raw[i] = value;
    if (i < windowLength) mean += value;
  }
  mean /= windowLength;

  const buffer = new Float64Array(windowLength);
  let previous = raw[0] - mean;
  let energy = 0;
  for (let i = 0; i < windowLength; i++) {
    const current = raw[i + 1] - mean;
    const value = (current - preEmphasis * previous) * window[i];
    previous = current;
    buffer[i] = value;
    energy += value * value;
  }
  if (!(energy > 1e-12) || !Number.isFinite(energy)) return null;

  const autocorrelation = new Float64Array(order + 1);
  for (let lag = 0; lag <= order; lag++) {
    let sum = 0;
    for (let i = lag; i < windowLength; i++) {
      sum += buffer[i] * buffer[i - lag];
    }
    autocorrelation[lag] = sum;
  }
  if (!(autocorrelation[0] > 0)) return null;
  // Tiny diagonal loading keeps Levinson-Durbin stable for near-pure tones.
  autocorrelation[0] += autocorrelation[0] * 1e-9 + 1e-18;
  const coefficients = levinsonDurbin(autocorrelation, order);
  if (!coefficients) return null;

  const gridLength = Math.floor((maxFormantFrequency - gridStart) / gridStep) + 1;
  if (gridLength < 8) return null;
  const envelope = new Float64Array(gridLength);
  for (let g = 0; g < gridLength; g++) {
    const frequency = gridStart + g * gridStep;
    const omega = (TWO_PI * frequency) / sampleRate;
    const cosOmega = Math.cos(omega);
    const sinOmega = Math.sin(omega);
    // Evaluate A(z) = 1 - sum a[k] z^-k with z = e^{jw} using rotation.
    let zRe = 1;
    let zIm = 0;
    let re = 1;
    let im = 0;
    for (let k = 1; k <= order; k++) {
      const nextRe = zRe * cosOmega + zIm * sinOmega;
      const nextIm = zIm * cosOmega - zRe * sinOmega;
      zRe = nextRe;
      zIm = nextIm;
      re -= coefficients[k] * zRe;
      im -= coefficients[k] * zIm;
    }
    const denominator = re * re + im * im;
    envelope[g] = denominator > 1e-30 ? 1 / Math.sqrt(denominator) : 1e15;
  }

  const f1Upper = Math.min(1000, maxFormantFrequency);
  const f2Upper = Math.min(3200, maxFormantFrequency);
  const f1Candidates = findSpectralPeaks(envelope, gridStart, gridStep, 250, f1Upper);
  if (!f1Candidates.length) return null;
  for (const f1Candidate of f1Candidates) {
    const f2Lower = Math.max(700, f1Candidate.frequency + minSeparation);
    if (f2Lower >= f2Upper) break;
    const f2Candidates = findSpectralPeaks(envelope, gridStart, gridStep, f2Lower, f2Upper);
    if (!f2Candidates.length) continue;
    const f2Candidate = f2Candidates[0];
    if (f2Candidate.frequency - f1Candidate.frequency < minSeparation) continue;
    if (f1Candidate.frequency < 250 || f1Candidate.frequency > 1000) continue;
    if (f2Candidate.frequency < 700 || f2Candidate.frequency > 3200) continue;
    return { f1: f1Candidate.frequency, f2: f2Candidate.frequency };
  }
  return null;
}

function analyzeFormants(samples, sampleRate, frames, options) {
  const empty = { f1: null, f2: null, frames: 0, reliable: false };
  const maxFormantFrequency = Math.min(options.maxFormantFrequencyHz, 0.46 * sampleRate);
  if (!(maxFormantFrequency > 800)) return empty;
  const windowLength = Math.max(64, Math.round(options.formantWindow));
  const requestedOrder = options.lpcOrder;
  const defaultOrder = Math.max(8, Math.min(14, Math.round(sampleRate / 1000) + 2));
  const order = Math.max(
    4,
    Math.min(
      Number.isFinite(requestedOrder) ? Math.round(requestedOrder) : defaultOrder,
      Math.floor(windowLength / 4)
    )
  );
  const gridStart = Math.max(20, options.formantGridStartHz);
  const gridStep = Math.max(1, options.formantStepHz);
  const minSeparation = Math.max(50, options.minFormantSeparationHz);

  // Prefer frames with good HNR when there are enough of them.
  let candidates = frames;
  if (frames.some((frame) => frame.hnr !== null)) {
    const good = frames.filter(
      (frame) => frame.hnr !== null && frame.hnr >= options.minHnrDb
    );
    if (good.length >= 3) candidates = good;
  }
  const selected = pickEvenly(candidates, options.maxFormantFrames);
  const window = makeHann(windowLength);
  const estimates = [];
  for (const frame of selected) {
    const center = Math.round(frame.time * sampleRate);
    const estimate = estimateFrameFormants(
      samples,
      sampleRate,
      center,
      windowLength,
      window,
      order,
      options.preEmphasis,
      maxFormantFrequency,
      gridStart,
      gridStep,
      minSeparation
    );
    if (estimate) estimates.push(estimate);
  }
  if (!estimates.length) return empty;

  const f1 = median(estimates.map((estimate) => estimate.f1));
  const f2 = median(estimates.map((estimate) => estimate.f2));
  if (!Number.isFinite(f1) || !Number.isFinite(f2)) return empty;
  let inliers = 0;
  for (const estimate of estimates) {
    if (
      Math.abs(estimate.f1 - f1) <= 0.15 * f1 &&
      Math.abs(estimate.f2 - f2) <= 0.15 * f2
    ) {
      inliers++;
    }
  }
  const reliable =
    estimates.length >= 3 &&
    inliers / estimates.length >= 0.6 &&
    f2 - f1 >= minSeparation &&
    f1 >= 250 &&
    f2 <= 3200 &&
    median(frames.map((frame) => frame.hz)) <= options.maxFormantF0Hz;
  return {
    f1: roundFinite(f1, 1),
    f2: roundFinite(f2, 1),
    frames: estimates.length,
    reliable,
  };
}

/* ------------------------------------------------------------------------- */
/* Zero-phase filters and cycle perturbation                                 */
/* ------------------------------------------------------------------------- */

function lowpassSections(sampleRate, cutoffHz) {
  const cutoff = Math.min(Math.max(cutoffHz, 1e-3), 0.45 * sampleRate);
  const omega = (TWO_PI * cutoff) / sampleRate;
  const cosOmega = Math.cos(omega);
  const sinOmega = Math.sin(omega);
  // 4th-order Butterworth as two biquads (Q values for even-order sections).
  const qs = [0.5411961001461969, 1.3065629648763764];
  return qs.map((q) => {
    const alpha = sinOmega / (2 * q);
    const a0 = 1 + alpha;
    return {
      b0: (1 - cosOmega) / 2 / a0,
      b1: (1 - cosOmega) / a0,
      b2: (1 - cosOmega) / 2 / a0,
      a1: (-2 * cosOmega) / a0,
      a2: (1 - alpha) / a0,
    };
  });
}

function highpassSection(sampleRate, cutoffHz) {
  const cutoff = Math.min(Math.max(cutoffHz, 1e-3), 0.45 * sampleRate);
  const omega = (TWO_PI * cutoff) / sampleRate;
  const cosOmega = Math.cos(omega);
  const sinOmega = Math.sin(omega);
  const alpha = sinOmega / (2 * 0.7071067811865476);
  const a0 = 1 + alpha;
  return {
    b0: (1 + cosOmega) / 2 / a0,
    b1: (-(1 + cosOmega)) / a0,
    b2: (1 + cosOmega) / 2 / a0,
    a1: (-2 * cosOmega) / a0,
    a2: (1 - alpha) / a0,
  };
}

function applyBiquadForward(values, section) {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < values.length; i++) {
    const x0 = values[i];
    const y0 =
      section.b0 * x0 +
      section.b1 * x1 +
      section.b2 * x2 -
      section.a1 * y1 -
      section.a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    values[i] = y0;
  }
}

/** Same recursion run backwards in time (the second half of filtfilt). */
function applyBiquadBackward(values, section) {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = values.length - 1; i >= 0; i--) {
    const x0 = values[i];
    const y0 =
      section.b0 * x0 +
      section.b1 * x1 +
      section.b2 * x2 -
      section.a1 * y1 -
      section.a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    values[i] = y0;
  }
}

function applyZeroPhase(values, sections) {
  for (let i = 0; i < sections.length; i++) applyBiquadForward(values, sections[i]);
  for (let i = sections.length - 1; i >= 0; i--) applyBiquadBackward(values, sections[i]);
}

/**
 * Positive local maxima with parabolic interpolation. Only peaks with a
 * positive interpolated height are returned. Peaks closer than
 * 0.4 * expectedPeriod are merged, keeping the taller one.
 */
function findCyclePeaks(values, margin, expectedPeriod) {
  const n = values.length;
  const start = Math.max(1, Math.ceil(margin));
  const end = Math.min(n - 2, Math.floor(n - 1 - margin));
  const candidates = [];
  for (let i = start; i <= end; i++) {
    const left = values[i - 1];
    const middle = values[i];
    const right = values[i + 1];
    if (!(middle > left && middle > right)) continue;
    const denominator = left - 2 * middle + right;
    if (!(denominator < 0)) continue;
    let delta = (0.5 * (left - right)) / denominator;
    if (!Number.isFinite(delta)) delta = 0;
    if (delta > 0.5) delta = 0.5;
    else if (delta < -0.5) delta = -0.5;
    const amplitude = middle - 0.5 * denominator * delta * delta;
    if (!Number.isFinite(amplitude) || !(amplitude > 0)) continue;
    candidates.push({ position: i + delta, amplitude });
  }
  const minDistance = 0.4 * expectedPeriod;
  const peaks = [];
  for (const candidate of candidates) {
    if (!peaks.length) {
      peaks.push(candidate);
      continue;
    }
    const last = peaks[peaks.length - 1];
    if (candidate.position - last.position >= minDistance) {
      peaks.push(candidate);
    } else if (candidate.amplitude > last.amplitude) {
      peaks[peaks.length - 1] = candidate;
    }
  }
  return peaks;
}

/**
 * Turn a peak sequence into jitter/shimmer estimates. Intervals and
 * amplitudes are aligned as T_i = p[i+1].pos - p[i].pos and
 * A_i = p[i+1].amplitude. See the module header for the exact formulas.
 */
function quantifyCycles(peaks, expectedPeriod, options) {
  const count = peaks.length - 1;
  if (count < options.minCyclesPerRun) return null;
  const periods = new Float64Array(count);
  const amplitudes = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    periods[i] = peaks[i + 1].position - peaks[i].position;
    amplitudes[i] = peaks[i + 1].amplitude;
  }

  // Preliminary pass guided by the pitch-track period.
  const initialPeriods = [];
  for (let i = 0; i < count; i++) {
    if (
      Number.isFinite(periods[i]) &&
      periods[i] >= 0.55 * expectedPeriod &&
      periods[i] <= 1.6 * expectedPeriod
    ) {
      initialPeriods.push(periods[i]);
    }
  }
  if (initialPeriods.length < options.minCyclesPerRun) return null;
  const medianPeriod = median(initialPeriods);
  // The guide f0 should agree with picked cycles to within ~25 %.
  if (
    !Number.isFinite(medianPeriod) ||
    medianPeriod < 0.8 * expectedPeriod ||
    medianPeriod > 1.25 * expectedPeriod
  ) {
    return null;
  }

  const initialAmplitudes = [];
  for (let i = 0; i < count; i++) {
    if (Math.abs(periods[i] - medianPeriod) <= 0.35 * medianPeriod) {
      initialAmplitudes.push(amplitudes[i]);
    }
  }
  if (initialAmplitudes.length < options.minCyclesPerRun) return null;
  const medianAmplitude = median(initialAmplitudes);
  if (!Number.isFinite(medianAmplitude) || !(medianAmplitude > 0)) return null;
  const amplitudeFloor = Math.max(
    medianAmplitude * options.minCycleAmplitudeFraction,
    1e-7
  );

  // Outlier rejection: period within [0.6, 1.5] x median and amplitude
  // above 15 % of the median amplitude.
  const good = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    if (
      periods[i] >= 0.6 * medianPeriod &&
      periods[i] <= 1.5 * medianPeriod &&
      amplitudes[i] > amplitudeFloor
    ) {
      good[i] = 1;
    }
  }

  let cycles = 0;
  let differenceCount = 0;
  let sumPeriods = 0;
  let sumAmplitudes = 0;
  let sumPeriodDifferences = 0;
  let sumAmplitudeDifferences = 0;
  let i = 0;
  while (i < count) {
    if (!good[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < count && good[j + 1]) j++;
    const segmentLength = j - i + 1;
    if (segmentLength >= 3) {
      for (let k = i; k <= j; k++) {
        sumPeriods += periods[k];
        sumAmplitudes += amplitudes[k];
      }
      for (let k = i + 1; k <= j; k++) {
        sumPeriodDifferences += Math.abs(periods[k] - periods[k - 1]);
        sumAmplitudeDifferences += Math.abs(amplitudes[k] - amplitudes[k - 1]);
        differenceCount++;
      }
      cycles += segmentLength;
    }
    i = j + 1;
  }
  if (cycles < options.minCyclesPerRun || differenceCount < 2) return null;
  const meanPeriod = sumPeriods / cycles;
  const meanAmplitude = sumAmplitudes / cycles;
  if (!(meanPeriod > 0) || !(meanAmplitude > 0)) return null;
  const jitterPercent =
    (100 * (sumPeriodDifferences / differenceCount)) / meanPeriod;
  const shimmerPercent =
    (100 * (sumAmplitudeDifferences / differenceCount)) / meanAmplitude;
  if (!Number.isFinite(jitterPercent) || !Number.isFinite(shimmerPercent)) return null;
  return { jitterPercent, shimmerPercent, cycles };
}

function analyzePerturbationRun(
  samples,
  sampleRate,
  run,
  startSample,
  endSample,
  options
) {
  const runF0 = median(run.map((frame) => frame.hz));
  if (!Number.isFinite(runF0) || !(runF0 > 0)) return null;
  const expectedPeriod = sampleRate / runF0;
  if (!(expectedPeriod > 2)) return null;
  if (endSample - startSample < expectedPeriod * (options.minCyclesPerRun + 2)) {
    return null;
  }

  // Keep the centre of long runs so at most maxCyclesPerRun cycles are used.
  let start = startSample;
  let end = endSample;
  const maxSamples = Math.ceil(options.maxCyclesPerRun * expectedPeriod);
  if (end - start > maxSamples) {
    const middle = (start + end) >> 1;
    start = middle - (maxSamples >> 1);
    end = start + maxSamples;
  }
  if (end - start < 16) return null;

  // Local f0 for the retained slice, so vibrato/glides still guide the filter.
  const localHz = [];
  for (const frame of run) {
    const centerSample = frame.time * sampleRate;
    if (centerSample >= start && centerSample <= end) localHz.push(frame.hz);
  }
  const f0 = localHz.length ? median(localHz) : runF0;
  if (!Number.isFinite(f0) || !(f0 > 0)) return null;
  const period = sampleRate / f0;
  if (!(period > 2) || period > (end - start) / 2) return null;

  const segment = samples.slice(start, end);
  subtractMean(segment);
  // Band-limit to ~0.5..1.35 x f0 (zero-phase; see module header).
  applyZeroPhase(segment, [
    highpassSection(sampleRate, options.cycleHighpassMultiple * f0),
  ]);
  applyZeroPhase(segment, lowpassSections(sampleRate, options.cycleLowpassMultiple * f0));
  subtractMean(segment);

  const margin = Math.max(2, Math.ceil(period * 0.5));
  const peaks = findCyclePeaks(segment, margin, period);
  if (peaks.length < options.minCyclesPerRun + 1) return null;
  return quantifyCycles(peaks, period, options);
}

/**
 * Split voiced frames into contiguous, pitch-stable runs. A run breaks when a
 * pitch frame/active mask is missing or adjacent f0 jumps by more than ~350
 * cents (a note change or octave error, not vibrato).
 */
function buildRuns(frames) {
  const runs = [];
  let current = [];
  for (const frame of frames) {
    if (current.length) {
      const previous = current[current.length - 1];
      const contiguous = frame.index === previous.index + 1;
      const ratio = frame.hz / previous.hz;
      const stable = Number.isFinite(ratio) && ratio > 0 && Math.abs(Math.log2(ratio)) <= 0.2;
      if (!contiguous || !stable) {
        runs.push(current);
        current = [];
      }
    }
    current.push(frame);
  }
  if (current.length) runs.push(current);
  return runs;
}

function analyzePerturbation(samples, sampleRate, frames, hopSamples, options) {
  const empty = { jitterPercent: null, shimmerPercent: null, cycles: 0 };
  const runs = buildRuns(frames).filter((run) => run.length >= options.minRunFrames);
  if (!runs.length) return empty;

  const candidates = [];
  for (const run of runs) {
    const first = run[0];
    const last = run[run.length - 1];
    const centerStart = Math.round(first.time * sampleRate);
    const centerEnd = Math.round(last.time * sampleRate);
    const startSample = Math.max(0, centerStart - Math.round(hopSamples / 2));
    const endSample = Math.min(samples.length, centerEnd + Math.round(hopSamples / 2));
    if (endSample - startSample < 8) continue;
    candidates.push({ run, startSample, endSample });
  }
  // Longest runs give the most stable cycle statistics.
  candidates.sort(
    (a, b) =>
      b.endSample - b.startSample - (a.endSample - a.startSample) ||
      a.startSample - b.startSample
  );
  const maxEstimates = Math.max(1, Math.floor(options.maxPerturbationRuns));
  // Try a few extra runs if a long one fails the reliability checks.
  const attemptLimit = Math.min(candidates.length, maxEstimates * 2);
  const estimates = [];
  let cycles = 0;
  for (let index = 0; index < attemptLimit && estimates.length < maxEstimates; index++) {
    const candidate = candidates[index];
    const estimate = analyzePerturbationRun(
      samples,
      sampleRate,
      candidate.run,
      candidate.startSample,
      candidate.endSample,
      options
    );
    if (!estimate) continue;
    estimates.push(estimate);
    cycles += estimate.cycles;
  }
  if (!estimates.length) return empty;
  return {
    jitterPercent: roundFinite(
      median(estimates.map((estimate) => estimate.jitterPercent)),
      2
    ),
    shimmerPercent: roundFinite(
      median(estimates.map((estimate) => estimate.shimmerPercent)),
      2
    ),
    cycles,
  };
}

/* ------------------------------------------------------------------------- */
/* CPPS-like cepstral peak prominence                                        */
/* ------------------------------------------------------------------------- */

function frameCepstralPeakProminence(
  samples,
  centerSample,
  frameLength,
  window,
  nfft,
  qStart,
  qEnd
) {
  const half = frameLength >> 1;
  const frameStart = centerSample - half;
  const raw = new Float64Array(frameLength);
  let mean = 0;
  for (let i = 0; i < frameLength; i++) {
    const value = sampleAt(samples, frameStart + i);
    raw[i] = value;
    mean += value;
  }
  mean /= frameLength;
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);
  let energy = 0;
  for (let i = 0; i < frameLength; i++) {
    const value = (raw[i] - mean) * window[i];
    re[i] = value;
    energy += value * value;
  }
  if (!(energy > 1e-12) || !Number.isFinite(energy)) return null;
  fft(re, im);

  const halfFFT = nfft >> 1;
  const logMagnitude = new Float64Array(halfFFT + 1);
  for (let k = 0; k <= halfFFT; k++) {
    const magnitude = Math.hypot(re[k], im[k]);
    logMagnitude[k] = 20 * Math.log10(magnitude > 1e-12 ? magnitude : 1e-12);
  }
  // Real cepstrum: IFFT of the symmetric log-magnitude spectrum.
  const cepstrumRe = new Float64Array(nfft);
  const cepstrumIm = new Float64Array(nfft);
  for (let k = 0; k <= halfFFT; k++) cepstrumRe[k] = logMagnitude[k];
  for (let k = 1; k < halfFFT; k++) cepstrumRe[nfft - k] = logMagnitude[k];
  ifft(cepstrumRe, cepstrumIm);

  // Least-squares line through the cepstrum in the search quefrency range.
  const count = qEnd - qStart + 1;
  let sumX = 0;
  let sumY = 0;
  let sumXX = 0;
  let sumXY = 0;
  for (let q = qStart; q <= qEnd; q++) {
    const value = cepstrumRe[q];
    sumX += q;
    sumY += value;
    sumXX += q * q;
    sumXY += q * value;
  }
  const denominator = count * sumXX - sumX * sumX;
  if (!(Math.abs(denominator) > 1e-12)) return null;
  const slope = (count * sumXY - sumX * sumY) / denominator;
  const intercept = (sumY - slope * sumX) / count;
  let peak = -Infinity;
  for (let q = qStart; q <= qEnd; q++) {
    const residual = cepstrumRe[q] - (intercept + slope * q);
    if (residual > peak) peak = residual;
  }
  return Number.isFinite(peak) ? peak : null;
}

function analyzeCpps(samples, sampleRate, frames, options) {
  const frameLength = Math.max(64, Math.round(options.cppsFrameLength));
  const nfft = nextPowerOfTwo(frameLength * 2);
  const window = makeHann(frameLength);
  const qStart = Math.max(1, Math.ceil(sampleRate / 500));
  const qEnd = Math.min((nfft >> 1) - 1, Math.floor(sampleRate / 70));
  if (qEnd - qStart < 4) return null;
  const selected = pickEvenly(frames, options.maxCppsFrames);
  const values = [];
  for (const frame of selected) {
    const center = Math.round(frame.time * sampleRate);
    const value = frameCepstralPeakProminence(
      samples,
      center,
      frameLength,
      window,
      nfft,
      qStart,
      qEnd
    );
    if (Number.isFinite(value)) values.push(value);
  }
  if (!values.length) return null;
  return roundFinite(median(values), 2);
}

/* ------------------------------------------------------------------------- */
/* Public API                                                                */
/* ------------------------------------------------------------------------- */

/**
 * @param {Float32Array|Float64Array|number[]} samples mono voice-band PCM
 * @param {number} sampleRate Hz (normally ~12 kHz, already decimated)
 * @param {{nFrames?:number, times?:ArrayLike<number>, voiced?:ArrayLike<any>,
 *          hz?:ArrayLike<number>, hnrDb?:ArrayLike<number>, hop?:number,
 *          hopSec?:number, frameLen?:number, frameLength?:number}} pitch
 * @param {{active?:ArrayLike<any>, times?:ArrayLike<number>, sr?:number,
 *          frameLength?:number, hopSec?:number, hop?:number}} [env]
 * @param {object} [options] see DEFAULT_OPTIONS
 * @returns {{formants:{f1:number|null,f2:number|null,frames:number,reliable:boolean},
 *            perturbation:{jitterPercent:number|null,shimmerPercent:number|null,cycles:number},
 *            cppsDb:number|null, samplesAnalyzed:number}}
 */
export function analyzeVoiceMetrics(samples, sampleRate, pitch, env, options = {}) {
  const result = emptyResult();
  const sr = Number(sampleRate);
  if (!Number.isFinite(sr) || !(sr > 0)) return result;
  const data = finiteSamples(samples);
  if (!data) return result;
  const opts = {
    ...DEFAULT_OPTIONS,
    ...(options && typeof options === "object" ? options : {}),
  };
  // Guard option values that control loop/allocation sizes or cutoffs.
  for (const key of [
    "maxFormantFrames",
    "maxCppsFrames",
    "maxPerturbationRuns",
    "maxCyclesPerRun",
    "minRunFrames",
    "minCyclesPerRun",
  ]) {
    if (!Number.isFinite(opts[key]) || opts[key] < 1) opts[key] = DEFAULT_OPTIONS[key];
  }
  opts.maxFormantFrames = Math.floor(opts.maxFormantFrames);
  opts.maxCppsFrames = Math.floor(opts.maxCppsFrames);
  opts.maxPerturbationRuns = Math.floor(opts.maxPerturbationRuns);
  opts.maxCyclesPerRun = Math.floor(opts.maxCyclesPerRun);
  opts.minRunFrames = Math.max(3, Math.floor(opts.minRunFrames));
  opts.minCyclesPerRun = Math.max(3, Math.floor(opts.minCyclesPerRun));
  if (!Number.isFinite(opts.formantWindow) || opts.formantWindow < 64) {
    opts.formantWindow = DEFAULT_OPTIONS.formantWindow;
  }
  if (!Number.isFinite(opts.cppsFrameLength) || opts.cppsFrameLength < 64) {
    opts.cppsFrameLength = DEFAULT_OPTIONS.cppsFrameLength;
  }
  if (!Number.isFinite(opts.preEmphasis)) opts.preEmphasis = DEFAULT_OPTIONS.preEmphasis;
  if (!Number.isFinite(opts.maxFormantFrequencyHz)) {
    opts.maxFormantFrequencyHz = DEFAULT_OPTIONS.maxFormantFrequencyHz;
  }
  if (!Number.isFinite(opts.maxFormantF0Hz) || opts.maxFormantF0Hz <= 0) {
    opts.maxFormantF0Hz = DEFAULT_OPTIONS.maxFormantF0Hz;
  }
  if (!Number.isFinite(opts.formantGridStartHz)) {
    opts.formantGridStartHz = DEFAULT_OPTIONS.formantGridStartHz;
  }
  if (!Number.isFinite(opts.formantStepHz) || opts.formantStepHz < 1) {
    opts.formantStepHz = DEFAULT_OPTIONS.formantStepHz;
  }
  if (!Number.isFinite(opts.minFormantSeparationHz) || opts.minFormantSeparationHz < 50) {
    opts.minFormantSeparationHz = DEFAULT_OPTIONS.minFormantSeparationHz;
  }
  if (!Number.isFinite(opts.minHnrDb)) opts.minHnrDb = DEFAULT_OPTIONS.minHnrDb;
  if (!Number.isFinite(opts.cycleLowpassMultiple) || opts.cycleLowpassMultiple <= 1) {
    opts.cycleLowpassMultiple = DEFAULT_OPTIONS.cycleLowpassMultiple;
  }
  if (!Number.isFinite(opts.cycleHighpassMultiple) || opts.cycleHighpassMultiple <= 0) {
    opts.cycleHighpassMultiple = DEFAULT_OPTIONS.cycleHighpassMultiple;
  }
  if (!Number.isFinite(opts.minCycleAmplitudeFraction) || opts.minCycleAmplitudeFraction < 0) {
    opts.minCycleAmplitudeFraction = DEFAULT_OPTIONS.minCycleAmplitudeFraction;
  }
  if (opts.lpcOrder !== null && !Number.isFinite(opts.lpcOrder)) opts.lpcOrder = null;

  let frames = [];
  try {
    frames = collectVoicedFrames(pitch, env, sr, data);
  } catch {
    frames = [];
  }
  if (!frames.length) return result;

  let hopSamples = Math.max(1, Math.round(0.01 * sr));
  try {
    hopSamples = estimateHopSamples(pitch, sr);
  } catch {
    // keep the 10 ms fallback
  }
  result.samplesAnalyzed = countVoicedSamples(frames, hopSamples, data.length, sr);

  try {
    result.formants = analyzeFormants(data, sr, frames, opts);
  } catch {
    result.formants = { f1: null, f2: null, frames: 0, reliable: false };
  }
  try {
    result.perturbation = analyzePerturbation(data, sr, frames, hopSamples, opts);
  } catch {
    result.perturbation = { jitterPercent: null, shimmerPercent: null, cycles: 0 };
  }
  try {
    result.cppsDb = analyzeCpps(data, sr, frames, opts);
  } catch {
    result.cppsDb = null;
  }

  return sanitizeResult(result);
}

function sanitizeResult(result) {
  const formants = result.formants;
  formants.f1 = Number.isFinite(formants.f1) ? formants.f1 : null;
  formants.f2 = Number.isFinite(formants.f2) ? formants.f2 : null;
  formants.frames =
    Number.isFinite(formants.frames) && formants.frames > 0
      ? Math.floor(formants.frames)
      : 0;
  formants.reliable = !!formants.reliable;
  const perturbation = result.perturbation;
  perturbation.jitterPercent = Number.isFinite(perturbation.jitterPercent)
    ? perturbation.jitterPercent
    : null;
  perturbation.shimmerPercent = Number.isFinite(perturbation.shimmerPercent)
    ? perturbation.shimmerPercent
    : null;
  perturbation.cycles =
    Number.isFinite(perturbation.cycles) && perturbation.cycles > 0
      ? Math.floor(perturbation.cycles)
      : 0;
  result.cppsDb = Number.isFinite(result.cppsDb) ? result.cppsDb : null;
  result.samplesAnalyzed =
    Number.isFinite(result.samplesAnalyzed) && result.samplesAnalyzed > 0
      ? Math.floor(result.samplesAnalyzed)
      : 0;
  return result;
}
