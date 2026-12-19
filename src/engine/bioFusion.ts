import type { BioReadout, HandFeatures } from '../types/palmate';
import { buildFallbackRppg, type RppgResult } from './rppgCore';
import type { SensorBiometrics } from './sensorCore';

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Fuses optical rPPG pulse, IMU stance telemetry and palm perfusion color
 * into a single BioReadout.
 *
 * When the optical pulse could not be locked (low SNR, photo picked from album,
 * WebView camera unavailable), vitality is ESTIMATED from palm perfusion redness,
 * stance steadiness and palm-line density, and `opticalLock` is false so the UI
 * can mark it as "EST" instead of pretending it was measured.
 */
export function fuseBio(
  rppg: RppgResult | null,
  imu: SensorBiometrics,
  features: HandFeatures
): BioReadout {
  if (rppg && rppg.opticalLock) {
    // Stance steadiness gently modulates measured vitality (+/- 4)
    const vitality = Math.round(clamp(rppg.vitality + (imu.steadiness - 0.5) * 8, 15, 99));
    return {
      bpm: rppg.bpm,
      vitality,
      steadiness: imu.steadiness,
      tremorHz: imu.tremorHz,
      opticalLock: true,
      pulseWave: rppg.pulseWave,
    };
  }

  const estVitality = clamp(
    30 + features.palmRedness * 28 + imu.steadiness * 20 + features.lineDensity * 12,
    15,
    92
  );
  const estBpm = clamp(68 + (1 - imu.steadiness) * 22 + imu.microEnergy * 6, 56, 118);
  const fb = buildFallbackRppg(estBpm, 0.3, estVitality);

  return {
    bpm: fb.bpm,
    vitality: fb.vitality,
    steadiness: imu.steadiness,
    tremorHz: imu.tremorHz,
    opticalLock: false,
    pulseWave: fb.pulseWave,
  };
}

