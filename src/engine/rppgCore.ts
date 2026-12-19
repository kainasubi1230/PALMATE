export interface RgbFrameSample {
  /** Timestamp in milliseconds */
  t: number;
  r: number;
  g: number;
  b: number;
}

export interface RppgResult {
  /** Estimated heart rate in beats per minute (48 - 156) */
  bpm: number;
  /** Signal-to-noise ratio of dominant heart-rate spectral peak (0 - 1 normalized) */
  snr: number;
  /** Inter-beat rhythm regularity / perfusion stability (0 - 1) */
  rhythmStability: number;
  /** Derived Vitality ("生命力") score (15 - 99) */
  vitality: number;
  /** 32-point normalized pulse waveform (-1 .. +1) for monochrome LCD oscilloscope */
  pulseWave: number[];
  /** Number of RGB frames analyzed */
  sampleCount: number;
  /** Whether true optical rPPG lock was achieved */
  opticalLock: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function meanOf(arr: Float64Array | number[], start = 0, end = arr.length): number {
  let s = 0;
  const n = Math.max(1, end - start);
  for (let i = start; i < end; i++) s += arr[i];
  return s / n;
}

function stdOf(arr: Float64Array | number[], start = 0, end = arr.length): number {
  const m = meanOf(arr, start, end);
  let s = 0;
  const n = Math.max(1, end - start);
  for (let i = start; i < end; i++) {
    const d = arr[i] - m;
    s += d * d;
  }
  return Math.sqrt(s / n);
}

/**
 * Resamples irregularly timestamped RGB samples onto a uniform grid (default 30Hz).
 */
function resampleUniform(
  samples: RgbFrameSample[],
  targetFs = 30
): { r: Float64Array; g: Float64Array; b: Float64Array; fs: number } {
  const t0 = samples[0].t;
  const tEnd = samples[samples.length - 1].t;
  const durationSec = Math.max(0.5, (tEnd - t0) / 1000);
  const n = Math.max(16, Math.round(durationSec * targetFs));
  const r = new Float64Array(n);
  const g = new Float64Array(n);
  const b = new Float64Array(n);

  let j = 0;
  for (let i = 0; i < n; i++) {
    const targetT = t0 + (i / (n - 1)) * (tEnd - t0);
    while (j < samples.length - 2 && samples[j + 1].t < targetT) {
      j++;
    }
    const s0 = samples[j];
    const s1 = samples[Math.min(samples.length - 1, j + 1)];
    const dt = Math.max(1e-4, s1.t - s0.t);
    const alpha = clamp((targetT - s0.t) / dt, 0, 1);

    r[i] = s0.r + (s1.r - s0.r) * alpha;
    g[i] = s0.g + (s1.g - s0.g) * alpha;
    b[i] = s0.b + (s1.b - s0.b) * alpha;
  }

  return { r, g, b, fs: (n - 1) / durationSec };
}

/**
 * Zero-phase 2nd-order Butterworth-like detrend + bandpass (0.85Hz .. 2.5Hz)
 * built from forward-backward 1st-order high-pass & low-pass stages.
 * Kills slow illumination/auto-exposure drift that would otherwise pile up at 48 BPM.
 */
function bandpassFilter(sig: Float64Array, fs: number, lowHz: number, highHz: number): Float64Array {
  const n = sig.length;
  const out = new Float64Array(sig);

  // Forward-backward linear detrend (remove DC + slope)
  let sumX = 0, sumY = 0, sumXX = 0, sumXY = 0;
  for (let i = 0; i < n; i++) {
    sumX += i;
    sumY += out[i];
    sumXX += i * i;
    sumXY += i * out[i];
  }
  const denom = Math.max(1e-9, n * sumXX - sumX * sumX);
  const slope = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;
  for (let i = 0; i < n; i++) out[i] -= intercept + slope * i;

  // High-pass (two passes forward + backward for steeper roll-off, zero phase)
  const rcHp = 1 / (2 * Math.PI * lowHz);
  const dt = 1 / Math.max(1, fs);
  const aHp = rcHp / (rcHp + dt);

  const hpPass = (arr: Float64Array) => {
    const res = new Float64Array(n);
    let prevX = arr[0];
    let prevY = 0;
    for (let i = 1; i < n; i++) {
      prevY = aHp * (prevY + arr[i] - prevX);
      prevX = arr[i];
      res[i] = prevY;
    }
    return res;
  };

  let cur = hpPass(out);
  cur.reverse();
  cur = hpPass(cur);
  cur.reverse();

  // Low-pass (forward + backward, zero phase)
  const rcLp = 1 / (2 * Math.PI * highHz);
  const aLp = dt / (rcLp + dt);

  const lpPass = (arr: Float64Array) => {
    const res = new Float64Array(n);
    let prevY = arr[0];
    for (let i = 1; i < n; i++) {
      prevY = prevY + aLp * (arr[i] - prevY);
      res[i] = prevY;
    }
    return res;
  };

  cur = lpPass(cur);
  cur.reverse();
  cur = lpPass(cur);
  cur.reverse();

  return cur;
}

/**
 * Computes the POS (Plane-Orthogonal-to-Skin, Wang et al., IEEE TBME 2017)
 * blood volume pulse signal from uniformly sampled palm RGB traces.
 */
function computePosSignal(
  r: Float64Array,
  g: Float64Array,
  b: Float64Array,
  fs: number
): Float64Array {
  const n = r.length;
  const h = new Float64Array(n);
  const wCount = new Float64Array(n);
  const winLen = clamp(Math.round(fs * 1.6), 16, Math.min(54, n));

  const s1 = new Float64Array(winLen);
  const s2 = new Float64Array(winLen);

  for (let start = 0; start <= n - winLen; start++) {
    const end = start + winLen;
    const mr = Math.max(1e-3, meanOf(r, start, end));
    const mg = Math.max(1e-3, meanOf(g, start, end));
    const mb = Math.max(1e-3, meanOf(b, start, end));

    for (let k = 0; k < winLen; k++) {
      const rn = r[start + k] / mr - 1;
      const gn = g[start + k] / mg - 1;
      const bn = b[start + k] / mb - 1;
      // Plane orthogonal to skin tone vector [1, 1, 1]
      s1[k] = gn - bn;
      s2[k] = gn + bn - 2 * rn;
    }

    const std1 = stdOf(s1);
    const std2 = stdOf(s2);
    const alpha = std2 > 1e-6 ? std1 / std2 : 0;

    let meanP = 0;
    for (let k = 0; k < winLen; k++) {
      meanP += s1[k] + alpha * s2[k];
    }
    meanP /= winLen;

    for (let k = 0; k < winLen; k++) {
      h[start + k] += s1[k] + alpha * s2[k] - meanP;
      wCount[start + k] += 1;
    }
  }

  // Normalize overlap-add count so edges don't form a giant fake low-freq bell curve!
  const norm = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    norm[i] = wCount[i] > 0 ? h[i] / wCount[i] : 0;
  }

  // Zero-phase bandpass (0.85 Hz .. 2.5 Hz => 51 .. 150 BPM)
  return bandpassFilter(norm, fs, 0.85, 2.5);
}

/**
 * Analyzes palm RGB frame series via POS rPPG + Hann-windowed high-res DFT
 * to extract BPM, SNR, rhythm stability, Vitality (生命力), and 32-pt waveform.
 */
export function analyzeRppgSamples(samples: RgbFrameSample[]): RppgResult {
  if (samples.length < 30) {
    return buildFallbackRppg(72, 0.35, 55, samples.length);
  }

  const { r, g, b, fs } = resampleUniform(samples, 30);
  const bvp = computePosSignal(r, g, b, fs);
  const n = bvp.length;

  // Apply Hann window
  const win = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / Math.max(1, n - 1)));
    win[i] = bvp[i] * w;
  }

  // High-resolution DFT sweep over physiological heart-rate band: 52 BPM .. 148 BPM
  const minBpm = 52;
  const maxBpm = 148;
  const stepBpm = 1.5;
  const freqs: number[] = [];
  const powers: number[] = [];

  for (let bpm = minBpm; bpm <= maxBpm; bpm += stepBpm) {
    const f = bpm / 60;
    let re = 0;
    let im = 0;
    const omega = (2 * Math.PI * f) / fs;
    for (let i = 0; i < n; i++) {
      const ang = omega * i;
      re += win[i] * Math.cos(ang);
      im -= win[i] * Math.sin(ang);
    }
    freqs.push(bpm);
    powers.push(re * re + im * im);
  }

  let peakIdx = 0;
  let peakPower = -1;
  let totalPower = 0;
  for (let i = 0; i < powers.length; i++) {
    totalPower += powers[i];
    if (powers[i] > peakPower) {
      peakPower = powers[i];
      peakIdx = i;
    }
  }

  // Reject boundary-pinned peaks (residual low/high frequency drift) as non-locked
  const isEdgePeak = peakIdx <= 1 || peakIdx >= powers.length - 2;

  // Parabolic interpolation around peak bin for sub-bin BPM precision
  let bestBpm = freqs[peakIdx];
  if (peakIdx > 0 && peakIdx < powers.length - 1) {
    const y0 = powers[peakIdx - 1];
    const y1 = powers[peakIdx];
    const y2 = powers[peakIdx + 1];
    const denom = y0 - 2 * y1 + y2;
    if (Math.abs(denom) > 1e-9) {
      const delta = clamp(0.5 * ((y0 - y2) / denom), -0.5, 0.5);
      bestBpm = freqs[peakIdx] + delta * stepBpm;
    }
  }

  // Compute SNR: power within ±6 BPM of peak vs rest of physiological band
  let signalBandPower = 0;
  for (let i = 0; i < powers.length; i++) {
    if (Math.abs(freqs[i] - bestBpm) <= 6) {
      signalBandPower += powers[i];
    }
  }
  const noisePower = Math.max(1e-9, totalPower - signalBandPower);
  const rawSnr = signalBandPower / noisePower;
  const snr = clamp(rawSnr / (rawSnr + 1.4), 0.08, 0.98);

  // Measure inter-beat peak stability from filtered BVP trace
  const peaks: number[] = [];
  const minLag = Math.max(6, Math.round((fs * 60) / 165));
  for (let i = 2; i < n - 2; i++) {
    if (
      bvp[i] > bvp[i - 1] &&
      bvp[i] >= bvp[i + 1] &&
      bvp[i] > bvp[i - 2] &&
      bvp[i] > 0
    ) {
      if (peaks.length === 0 || i - peaks[peaks.length - 1] >= minLag) {
        peaks.push(i);
      }
    }
  }

  let rhythmStability = 0.5;
  if (peaks.length >= 3) {
    const ibis: number[] = [];
    for (let i = 1; i < peaks.length; i++) {
      ibis.push((peaks[i] - peaks[i - 1]) / fs);
    }
    const meanIbi = meanOf(ibis);
    const stdIbi = stdOf(ibis);
    const cv = stdIbi / Math.max(0.2, meanIbi);
    rhythmStability = clamp(1 - cv * 2.2, 0.15, 0.96);
  }

  // Extract 32-point normalized oscilloscope trace from the cleanest last ~2.4s
  const waveLen = 32;
  const pulseWave: number[] = new Array(waveLen).fill(0);
  const segStart = Math.max(0, n - Math.min(n, Math.round(fs * 2.4)));
  const segCount = Math.max(1, n - segStart);
  let maxAbs = 1e-6;
  for (let i = segStart; i < n; i++) {
    maxAbs = Math.max(maxAbs, Math.abs(bvp[i]));
  }
  for (let k = 0; k < waveLen; k++) {
    const srcIdx = Math.min(n - 1, segStart + Math.floor((k / (waveLen - 1)) * (segCount - 1)));
    pulseWave[k] = clamp(bvp[srcIdx] / maxAbs, -1, 1);
  }

  // Derive Vitality ("生命力", 15..99):
  // Combines optical pulse clarity (perfusion SNR), rhythm harmony, and energetic BPM band
  const bpmRounded = Math.round(clamp(bestBpm, 48, 156));
  const bpmEnergy =
    bpmRounded >= 62 && bpmRounded <= 102
      ? 1.0 - Math.abs(bpmRounded - 82) / 55
      : bpmRounded > 102
        ? clamp(0.88 - (bpmRounded - 102) / 110, 0.45, 0.92)
        : clamp(0.68 - (62 - bpmRounded) / 60, 0.35, 0.72);

  const vitalityRaw =
    22 +
    snr * 42 +
    rhythmStability * 20 +
    bpmEnergy * 15;
  const vitality = Math.round(clamp(vitalityRaw, 15, 99));

  const opticalLock = !isEdgePeak && snr >= 0.30 && samples.length >= 60;

  return {
    bpm: bpmRounded,
    snr,
    rhythmStability,
    vitality,
    pulseWave,
    sampleCount: samples.length,
    opticalLock,
  };
}

/**
 * Generates a deterministic clean oscilloscope waveform & fallback rPPG result
 * when optical video streaming is unavailable (e.g., picked from photo album).
 */
export function buildFallbackRppg(
  bpm: number,
  snr: number,
  vitality: number,
  sampleCount = 0
): RppgResult {
  const wave: number[] = [];
  const cycles = clamp((bpm / 60) * 2.2, 1.8, 4.5);
  for (let i = 0; i < 32; i++) {
    const phase = ((i / 31) * cycles) % 1;
    // Classic dicrotic notch pulse shape
    const systolic = Math.exp(-Math.pow((phase - 0.22) / 0.09, 2));
    const dicrotic = 0.42 * Math.exp(-Math.pow((phase - 0.46) / 0.13, 2));
    wave.push(clamp((systolic + dicrotic) * 1.4 - 0.45, -1, 1));
  }
  return {
    bpm: Math.round(clamp(bpm, 52, 140)),
    snr: clamp(snr, 0.1, 0.95),
    rhythmStability: clamp(0.45 + snr * 0.4, 0.2, 0.92),
    vitality: Math.round(clamp(vitality, 15, 99)),
    pulseWave: wave,
    sampleCount,
    opticalLock: false,
  };
}

