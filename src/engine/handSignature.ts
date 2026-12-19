import type {
  HandFeatures,
  HandLandmark,
  HandSignature,
  PalmateCharacter,
} from '../types/palmate';

function dist2D(a: HandLandmark, b: HandLandmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/**
 * Extracts a scale-, translation-, and rotation-invariant biometric signature
 * from 21 MediaPipe hand landmarks (+ HandFeatures fallback).
 *
 * Uses summed bone-chain lengths (invariant to slight finger curl) normalized
 * against the rigid wrist-to-knuckle palm span.
 */
export function extractHandSignature(
  landmarks: HandLandmark[] | null | undefined,
  features: HandFeatures
): HandSignature {
  const fallback = [
    round4(features.aspectRatio),
    round4(features.fingerLength),
    round4(features.thumbProtrusion),
    round4(features.lineDensity),
    round4(features.lineOrientation),
    round4(features.heartVsLife),
  ];

  if (!landmarks || landmarks.length < 21) {
    return {
      v: 1,
      vec: [],
      handedness: 0,
      fallback,
      samples: 1,
    };
  }

  const lm = landmarks;
  const palmScale =
    (dist2D(lm[0], lm[5]) +
      dist2D(lm[0], lm[9]) +
      dist2D(lm[0], lm[13]) +
      dist2D(lm[0], lm[17])) /
    4;

  if (palmScale < 1e-4) {
    return {
      v: 1,
      vec: [],
      handedness: 0,
      fallback,
      samples: 1,
    };
  }

  // Bone-chain finger lengths (sum of segments so mild curl barely changes total length)
  const thumbLen = dist2D(lm[1], lm[2]) + dist2D(lm[2], lm[3]) + dist2D(lm[3], lm[4]);
  const indexLen = dist2D(lm[5], lm[6]) + dist2D(lm[6], lm[7]) + dist2D(lm[7], lm[8]);
  const middleLen = dist2D(lm[9], lm[10]) + dist2D(lm[10], lm[11]) + dist2D(lm[11], lm[12]);
  const ringLen = dist2D(lm[13], lm[14]) + dist2D(lm[14], lm[15]) + dist2D(lm[15], lm[16]);
  const pinkyLen = dist2D(lm[17], lm[18]) + dist2D(lm[18], lm[19]) + dist2D(lm[19], lm[20]);

  const safeMid = Math.max(1e-4, middleLen);
  const safeRing = Math.max(1e-4, ringLen);

  // Palm width & knuckle arch geometry
  const palmWidth = dist2D(lm[5], lm[17]) / palmScale;
  const knuckleArch =
    (dist2D(lm[5], lm[9]) + dist2D(lm[9], lm[13]) + dist2D(lm[13], lm[17])) / palmScale;

  // Proximal-to-middle phalanx anatomical ratios
  const idxPhal = dist2D(lm[5], lm[6]) / Math.max(1e-4, dist2D(lm[6], lm[7]));
  const midPhal = dist2D(lm[9], lm[10]) / Math.max(1e-4, dist2D(lm[10], lm[11]));
  const ringPhal = dist2D(lm[13], lm[14]) / Math.max(1e-4, dist2D(lm[14], lm[15]));
  const pinkyPhal = dist2D(lm[17], lm[18]) / Math.max(1e-4, dist2D(lm[18], lm[19]));

  // Handedness sign via 2D cross product (wrist->index_mcp) x (wrist->pinky_mcp)
  const ax = lm[5].x - lm[0].x;
  const ay = lm[5].y - lm[0].y;
  const bx = lm[17].x - lm[0].x;
  const by = lm[17].y - lm[0].y;
  const cross = ax * by - ay * bx;
  const handedness: -1 | 0 | 1 =
    Math.abs(cross) < 1e-4 ? 0 : cross > 0 ? 1 : -1;

  const vec = [
    thumbLen / palmScale,
    indexLen / palmScale,
    middleLen / palmScale,
    ringLen / palmScale,
    pinkyLen / palmScale,
    indexLen / safeRing, // 2D:4D ratio
    indexLen / safeMid,
    ringLen / safeMid,
    pinkyLen / safeMid,
    thumbLen / safeMid,
    palmWidth,
    knuckleArch,
    idxPhal,
    midPhal,
    ringPhal,
    pinkyPhal,
  ].map(round4);

  return {
    v: 1,
    vec,
    handedness,
    fallback,
    samples: 1,
  };
}

/**
 * Gently updates a character's stored hand signature via EMA whenever
 * the user confirms a hand login or bio rescan, improving future accuracy.
 */
export function blendHandSignature(
  existing: HandSignature | undefined,
  incoming: HandSignature,
  alpha = 0.28
): HandSignature {
  if (!existing || existing.vec.length === 0) {
    return incoming;
  }
  if (incoming.vec.length === 0 || existing.vec.length !== incoming.vec.length) {
    return existing;
  }

  const w = Math.max(0.12, Math.min(alpha, 1 / (existing.samples + 1) + 0.12));
  const vec = existing.vec.map((oldV, i) =>
    round4(oldV * (1 - w) + incoming.vec[i] * w)
  );
  const fallback =
    existing.fallback.length === incoming.fallback.length
      ? existing.fallback.map((oldV, i) =>
          round4(oldV * (1 - w) + incoming.fallback[i] * w)
        )
      : incoming.fallback;

  return {
    v: 1,
    vec,
    handedness: incoming.handedness !== 0 ? incoming.handedness : existing.handedness,
    fallback,
    samples: Math.min(20, (existing.samples || 1) + 1),
  };
}

/**
 * Compares two 8x6 palm sigil grids using soft 1-pixel dilated Dice overlap
 * (tolerant to slight 1-cell shift in crease extraction).
 */
function comparePalmSigils(
  a?: number[][],
  b?: number[][]
): number | null {
  if (!a || !b || a.length === 0 || a.length !== b.length) return null;
  const rows = a.length;
  const cols = a[0]?.length ?? 0;
  if (cols === 0 || (b[0]?.length ?? 0) !== cols) return null;

  let aCount = 0;
  let bCount = 0;
  let aHit = 0;
  let bHit = 0;

  const hasNear = (grid: number[][], r: number, c: number) => {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && grid[nr][nc] > 0) {
          return true;
        }
      }
    }
    return false;
  };

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const av = a[r][c] > 0;
      const bv = b[r][c] > 0;
      if (av) {
        aCount++;
        if (hasNear(b, r, c)) aHit++;
      }
      if (bv) {
        bCount++;
        if (hasNear(a, r, c)) bHit++;
      }
    }
  }

  if (aCount + bCount === 0) return null;
  return (aHit + bHit) / (aCount + bCount);
}

// Per-dimension tolerances (empirical intra-person noise vs inter-person spread)
const VEC_TOLERANCES = [
  0.075, // thumb/palm
  0.070, // index/palm
  0.070, // middle/palm
  0.070, // ring/palm
  0.070, // pinky/palm
  0.032, // 2D:4D ratio (high discriminative power!)
  0.035, // index/mid
  0.035, // ring/mid
  0.042, // pinky/mid
  0.055, // thumb/mid
  0.065, // palm width/height
  0.070, // knuckle arch
  0.140, // idx phalanx ratio
  0.140, // mid phalanx ratio
  0.140, // ring phalanx ratio
  0.160, // pinky phalanx ratio
];

const FALLBACK_TOLERANCES = [0.16, 0.14, 0.16, 0.22, 0.35, 0.22];

/**
 * Computes biometric match score (0..100) between a scanned hand and a stored candidate.
 */
export function scoreHandMatch(
  probeSig: HandSignature,
  probeSigil: number[][] | undefined,
  candidate: PalmateCharacter
): number {
  const candSig = candidate.handSignature;
  const sigilSim = comparePalmSigils(probeSigil, candidate.palmSigil);

  // Best path: both have 16D skeletal landmark vectors
  if (
    probeSig.vec.length === VEC_TOLERANCES.length &&
    candSig &&
    candSig.vec.length === VEC_TOLERANCES.length
  ) {
    // Reject opposite hand (left vs right) cleanly
    if (
      probeSig.handedness !== 0 &&
      candSig.handedness !== 0 &&
      probeSig.handedness !== candSig.handedness
    ) {
      return 12;
    }

    let sumSq = 0;
    for (let i = 0; i < VEC_TOLERANCES.length; i++) {
      const z = (probeSig.vec[i] - candSig.vec[i]) / VEC_TOLERANCES[i];
      sumSq += z * z;
    }
    const rmsZ = Math.sqrt(sumSq / VEC_TOLERANCES.length);
    // Gaussian similarity kernel: rmsZ=0 -> 1.0, rmsZ=0.8 -> 0.78, rmsZ=1.5 -> 0.42, rmsZ=2.5 -> 0.09
    const geomSim = Math.exp(-0.38 * rmsZ * rmsZ);

    const combined =
      sigilSim !== null ? geomSim * 0.85 + sigilSim * 0.15 : geomSim;
    return Math.round(Math.max(0, Math.min(99, combined * 100)));
  }

  // Fallback path: compare fallback feature vector + palmSigil (lower cap so it's honest)
  if (
    candSig &&
    candSig.fallback.length === FALLBACK_TOLERANCES.length &&
    probeSig.fallback.length === FALLBACK_TOLERANCES.length
  ) {
    let sumSq = 0;
    for (let i = 0; i < FALLBACK_TOLERANCES.length; i++) {
      const z = (probeSig.fallback[i] - candSig.fallback[i]) / FALLBACK_TOLERANCES[i];
      sumSq += z * z;
    }
    const rmsZ = Math.sqrt(sumSq / FALLBACK_TOLERANCES.length);
    const fbSim = Math.exp(-0.45 * rmsZ * rmsZ);
    const combined = sigilSim !== null ? fbSim * 0.72 + sigilSim * 0.28 : fbSim;
    return Math.round(Math.max(0, Math.min(88, combined * 100)));
  }

  // Legacy mate in DB without handSignature yet: palmSigil only (low confidence)
  if (sigilSim !== null) {
    return Math.round(Math.max(0, Math.min(72, sigilSim * 72)));
  }

  return 0;
}

export interface HandMatchCandidate {
  character: PalmateCharacter;
  matchPct: number;
}

/**
 * Ranks stored characters by biometric similarity to the scanned hand.
 * Only returns plausible candidates above `minPct` (default 58%).
 */
export function rankHandMatches(
  probeSig: HandSignature,
  probeSigil: number[][] | undefined,
  candidates: PalmateCharacter[],
  minPct = 58,
  limit = 3
): HandMatchCandidate[] {
  const scored: HandMatchCandidate[] = [];
  for (const character of candidates) {
    const matchPct = scoreHandMatch(probeSig, probeSigil, character);
    if (matchPct >= minPct) {
      scored.push({ character, matchPct });
    }
  }
  scored.sort((a, b) => b.matchPct - a.matchPct);
  return scored.slice(0, limit);
}
