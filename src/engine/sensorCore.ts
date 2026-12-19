export interface ImuSample {
  /** Timestamp in ms */
  t: number;
  ax: number;
  ay: number;
  az: number;
  gx: number;
  gy: number;
  gz: number;
}

export interface SensorBiometrics {
  /** How steady the hand/phone was held during scan (0 = restless .. 1 = rock steady) */
  steadiness: number;
  /** Dominant physiological micro-tremor frequency in Hz (2.0 - 14.0 Hz) */
  tremorHz: number;
  /** Natural roll tilt angle of hand/phone stance in degrees (-45 .. +45) */
  tiltDeg: number;
  /** Micro-vibration energy (0 - 1) */
  microEnergy: number;
  /** Number of IMU samples captured */
  sampleCount: number;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Analyzes 60-100Hz Accelerometer + Gyroscope telemetry recorded during the scan window.
 * Extracts stance tilt, steadiness, and micro-tremor dominant frequency via DFT.
 */
export function analyzeImuSamples(samples: ImuSample[]): SensorBiometrics {
  if (samples.length < 10) {
    return {
      steadiness: 0.65,
      tremorHz: 7.5,
      tiltDeg: 0,
      microEnergy: 0.35,
      sampleCount: samples.length,
    };
  }

  const n = samples.length;
  let sumAx = 0;
  let sumAy = 0;
  let sumAz = 0;
  let gyroSqSum = 0;

  const accMag = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    sumAx += s.ax;
    sumAy += s.ay;
    sumAz += s.az;
    gyroSqSum += s.gx * s.gx + s.gy * s.gy + s.gz * s.gz;
    accMag[i] = Math.sqrt(s.ax * s.ax + s.ay * s.ay + s.az * s.az);
  }

  const meanAx = sumAx / n;
  const meanAy = sumAy / n;
  const meanAz = sumAz / n;

  // Roll tilt angle from gravity vector
  const tiltRad = Math.atan2(meanAx, Math.sqrt(meanAy * meanAy + meanAz * meanAz + 1e-6));
  const tiltDeg = clamp((tiltRad * 180) / Math.PI, -45, 45);

  // High-pass linear acceleration magnitude (remove gravity DC offset)
  let meanMag = 0;
  for (let i = 0; i < n; i++) meanMag += accMag[i];
  meanMag /= n;

  const hp = new Float64Array(n);
  let accVarSum = 0;
  for (let i = 0; i < n; i++) {
    const d = accMag[i] - meanMag;
    hp[i] = d;
    accVarSum += d * d;
  }

  const rmsAcc = Math.sqrt(accVarSum / n); // g-units (~0.005 rock steady .. ~0.12 shaky)
  const rmsGyro = Math.sqrt(gyroSqSum / n); // rad/s (~0.02 steady .. ~0.6 shaky)

  const motionIndex = clamp(rmsAcc * 9.5 + rmsGyro * 1.15, 0, 1);
  const steadiness = clamp(1 - motionIndex, 0.08, 0.98);
  const microEnergy = clamp(motionIndex, 0.05, 0.98);

  // Estimate dominant micro-tremor frequency (2.0 Hz .. 14.0 Hz) via DFT
  const dtSec = Math.max(0.25, (samples[n - 1].t - samples[0].t) / 1000);
  const fs = (n - 1) / dtSec;
  const maxFreq = Math.min(14, fs * 0.45);

  let bestFreq = 7.5;
  let bestPow = -1;
  for (let f = 2.0; f <= maxFreq; f += 0.5) {
    let re = 0;
    let im = 0;
    const omega = (2 * Math.PI * f) / fs;
    for (let i = 0; i < n; i++) {
      const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
      const v = hp[i] * w;
      const ang = omega * i;
      re += v * Math.cos(ang);
      im -= v * Math.sin(ang);
    }
    const p = re * re + im * im;
    if (p > bestPow) {
      bestPow = p;
      bestFreq = f;
    }
  }

  return {
    steadiness,
    tremorHz: Math.round(bestFreq * 10) / 10,
    tiltDeg: Math.round(tiltDeg * 10) / 10,
    microEnergy,
    sampleCount: n,
  };
}

