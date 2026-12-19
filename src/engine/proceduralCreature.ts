import type { CharacterGenes, SpritePose } from '../types/palmate';

export type PixelGrid = number[][];

type Pt = [number, number, number];

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** Deterministic PRNG seeded by the creature's morph DNA. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Polynomial smooth-minimum (Inigo Quilez) for organic SDF blending. */
function smin(a: number, b: number, k: number): number {
  if (k <= 0.001) return Math.min(a, b);
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return b * (1 - h) + a * h - k * h * (1 - h);
}

/** Signed distance to an axis-aligned ellipse centered at (cx, cy). */
function sdEllipse(
  x: number,
  y: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number
): number {
  const nx = (x - cx) / Math.max(0.5, rx);
  const ny = (y - cy) / Math.max(0.5, ry);
  const d = Math.hypot(nx, ny);
  return (d - 1) * Math.min(rx, ry);
}

/** Signed distance to a rounded rectangle (for boxy golems, shells, visors). */
function sdRoundBox(
  x: number,
  y: number,
  cx: number,
  cy: number,
  hx: number,
  hy: number,
  r: number
): number {
  const qx = Math.abs(x - cx) - Math.max(0.2, hx - r);
  const qy = Math.abs(y - cy) - Math.max(0.2, hy - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/** Signed distance to a tapered capsule between (ax, ay, ra) and (bx, by, rb). */
function sdCapsule(
  x: number,
  y: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  ra: number,
  rb: number
): number {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy;
  const t = len2 > 1e-5 ? clamp(((x - ax) * vx + (y - ay) * vy) / len2, 0, 1) : 0;
  const cx = ax + vx * t;
  const cy = ay + vy * t;
  const r = ra + (rb - ra) * t;
  return Math.hypot(x - cx, y - cy) - r;
}

/** Signed distance to a quadratic Bezier tapered tube sampled into 6 segments. */
function sdBezierTube(
  x: number,
  y: number,
  p0x: number,
  p0y: number,
  p1x: number,
  p1y: number,
  p2x: number,
  p2y: number,
  rStart: number,
  rEnd: number
): number {
  let minD = 1e6;
  let prevX = p0x;
  let prevY = p0y;
  let prevR = rStart;
  const steps = 6;
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const it = 1 - t;
    const nx = it * it * p0x + 2 * it * t * p1x + t * t * p2x;
    const ny = it * it * p0y + 2 * it * t * p1y + t * t * p2y;
    const nr = rStart + (rEnd - rStart) * t;
    const d = sdCapsule(x, y, prevX, prevY, nx, ny, prevR, nr);
    if (d < minD) minD = d;
    prevX = nx;
    prevY = ny;
    prevR = nr;
  }
  return minD;
}

/**
 * Generates a 100% original 24x24 monochrome LCD creature with 8 radically distinct
 * procedural SDF body architectures (Blob, Biped, Wisp, Quadruped Beast, Winged Bat/Bird,
 * Floating Orb, Armored Golem, Coiled Serpent) combined with 8 bold headgear styles,
 * 8 limb/tail variations, 8 expressive faces, Bayer dithering, and real palm-line etching.
 */
export function synthesizeOriginalCreature(
  genes: CharacterGenes,
  pose: SpritePose = 'idle1',
  palmSigil?: number[][]
): PixelGrid {
  const N = 24;
  const seed =
    ((genes.morphSeed & 0xfff) << 12) ^
    (genes.bodyShape * 73856093) ^
    (genes.crestDna * 19349663) ^
    (genes.limbDna * 83492791) ^
    (genes.pattern * 2654435761) ^
    (genes.face * 49979687);
  const rand = mulberry32(seed);

  const archType = genes.bodyShape & 7; // 8 totally distinct silhouettes!
  const crestType = genes.crestDna & 7; // 8 distinct headgear/ear/horn types!
  const limbType = genes.limbDna & 7;
  const patType = genes.pattern & 7;
  const asym = genes.asymQuirk & 3; // 0=sym, 1=left flop, 2=right flop, 3=head quirk

  const breath = pose === 'idle2' ? 1 : 0;
  const happy = pose === 'happy' ? 1 : 0;
  const atk = pose === 'attack' ? 1 : 0;
  const hit = pose === 'hit' ? 1 : 0;

  const shiftX = atk ? 1.3 : hit ? -1.2 : 0;
  const cx = 11.5 + shiftX;
  const baseShiftY = happy ? -1.4 : breath ? (archType === 2 || archType === 5 ? -0.9 : 0.6) : 0;

  // Per-architecture head anchor (for headgear + face auto-anchoring) and belly anchor
  let headCx = cx;
  let headCy = 10.0 + baseShiftY;
  let headRx = 4.8;
  let headRy = 4.0;
  let bellyCx = cx;
  let bellyCy = 15.5 + baseShiftY;

  // Fine continuous variation within each architecture
  const v1 = (rand() - 0.5) * 1.1;
  const v2 = (rand() - 0.5) * 1.1;

  if (archType === 0) {
    // 0: MOCHI / BLOB (wide low jelly teardrop)
    headCx = cx;
    headCy = 13.8 + baseShiftY;
    headRx = 6.5 + v1 * 0.6;
    headRy = 5.0 + v2 * 0.5;
    bellyCx = cx;
    bellyCy = 17.5;
  } else if (archType === 1) {
    // 1: BIPED / CRITTER (classic upright creature)
    headCx = cx;
    headCy = 8.4 + baseShiftY;
    headRx = 4.7 + v1 * 0.4;
    headRy = 3.8 + v2 * 0.3;
    bellyCx = cx;
    bellyCy = 15.0 + baseShiftY;
  } else if (archType === 2) {
    // 2: WISP / SPIRIT (tall hovering ghost cloak)
    headCx = cx;
    headCy = 8.0 + baseShiftY;
    headRx = 4.5 + v1 * 0.4;
    headRy = 4.0 + v2 * 0.3;
    bellyCx = cx;
    bellyCy = 14.2 + baseShiftY;
  } else if (archType === 3) {
    // 3: QUADRUPED / BEAST (horizontal 4-legged creature facing left!)
    headCx = cx - 4.5;
    headCy = 10.2 + baseShiftY;
    headRx = 3.9 + v1 * 0.3;
    headRy = 3.4 + v2 * 0.3;
    bellyCx = cx + 1.6;
    bellyCy = 14.0 + baseShiftY;
  } else if (archType === 4) {
    // 4: WINGED / AVIAN-BAT (compact body + huge sweeping wings)
    headCx = cx;
    headCy = 10.4 + baseShiftY;
    headRx = 4.2 + v1 * 0.3;
    headRy = 3.9 + v2 * 0.3;
    bellyCx = cx;
    bellyCy = 14.6 + baseShiftY;
  } else if (archType === 5) {
    // 5: ORB / PLANETOID (floating geometric sphere + satellites)
    headCx = cx;
    headCy = 11.6 + baseShiftY;
    headRx = 5.4 + v1 * 0.4;
    headRy = 5.3 + v2 * 0.4;
    bellyCx = cx;
    bellyCy = 15.2 + baseShiftY;
  } else if (archType === 6) {
    // 6: GOLEM / TANK (broad boxy armored shoulders + heavy legs)
    headCx = cx;
    headCy = 9.8 + baseShiftY;
    headRx = 5.8 + v1 * 0.4;
    headRy = 4.0 + v2 * 0.3;
    bellyCx = cx;
    bellyCy = 14.6 + baseShiftY;
  } else {
    // 7: SERPENT / DRAGON (coiled S-curve body + raised head!)
    headCx = cx - 2.6;
    headCy = 7.6 + baseShiftY;
    headRx = 4.0 + v1 * 0.3;
    headRy = 3.2 + v2 * 0.25;
    bellyCx = cx + 1.8;
    bellyCy = 16.8 + baseShiftY;
  }

  const earWiggle = breath || happy ? -0.6 : 0;
  const wingFlap = breath || happy || atk ? -1.8 : 0.7;

  // --- Stage A: Evaluate Continuous Architecture SDF onto 24x24 grid ---
  const sdf = new Float32Array(N * N);
  const partTag = new Uint8Array(N * N); // 1=core, 2=appendage/accent

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let dCore = 1e6;
      let dAppend = 1e6;

      if (archType === 0) {
        // 0: MOCHI / BLOB — wide flat-bottomed teardrop jelly
        const tY = clamp((y - (headCy - 5.5)) / 11.5, 0, 1);
        const dynamicRx = headRx * (0.68 + 0.44 * tY) + (breath ? 0.45 : 0);
        const dDome = sdEllipse(x, y, headCx, headCy + 1.0, dynamicRx, headRy + 0.9);
        const dBase = sdRoundBox(x, y, headCx, 18.2 + baseShiftY * 0.4, headRx * 1.05, 2.4, 1.4);
        dCore = smin(dDome, dBase, 1.6);
        // Cute side jelly stubs or bouncy tail depending on limbType
        if (limbType >= 4) {
          const dStubL = sdEllipse(x, y, headCx - headRx * 0.95, 16.4, 1.8, 1.3);
          const dStubR = sdEllipse(x, y, headCx + headRx * 0.95, 16.4, 1.8, 1.3);
          dAppend = Math.min(dStubL, dStubR);
        }
      } else if (archType === 1) {
        // 1: BIPED / CRITTER — distinct head, pear body, arms, feet, tail
        const dHead = sdEllipse(x, y, headCx, headCy, headRx, headRy);
        const bodyRx = 4.9 + (limbType & 1) * 0.7;
        const bodyRy = 4.2;
        const dBody = sdEllipse(x, y, bellyCx, bellyCy, bodyRx, bodyRy);
        dCore = smin(dHead, dBody, 1.3);

        // Two distinct feet
        const footBot = clamp(20.6 + (breath ? -0.4 : 0), 18, 22);
        const dFL = sdCapsule(x, y, bellyCx - 2.6, bellyCy + 2.8, bellyCx - 3.0, footBot, 1.35, 1.25);
        const dFR = sdCapsule(x, y, bellyCx + 2.6, bellyCy + 2.8, bellyCx + 3.0, footBot, 1.35, 1.25);
        dCore = smin(dCore, Math.min(dFL, dFR), 0.6);

        // Arms (raised when happy/atk)
        const armTipY = bellyCy - 0.8 + (happy || atk ? -2.4 : 0.8);
        const dAL = sdCapsule(x, y, bellyCx - bodyRx + 0.5, bellyCy - 0.8, bellyCx - bodyRx - 2.4, armTipY, 1.15, 0.95);
        const dAR = sdCapsule(x, y, bellyCx + bodyRx - 0.5, bellyCy - 0.8, bellyCx + bodyRx + 2.4, armTipY, 1.15, 0.95);
        dAppend = Math.min(dAL, dAR);

        // Curled expressive tail on right
        if (limbType >= 2) {
          const dTail = sdBezierTube(
            x,
            y,
            bellyCx + bodyRx - 0.8,
            bellyCy + 1.4,
            bellyCx + bodyRx + 3.6,
            bellyCy + 1.8,
            clamp(bellyCx + bodyRx + 3.2, 4, 21.8),
            bellyCy - 2.6 + earWiggle,
            1.1,
            limbType >= 5 ? 1.45 : 0.65
          );
          dAppend = Math.min(dAppend, dTail);
        }
      } else if (archType === 2) {
        // 2: WISP / SPIRIT — slender tall cloak floating with scalloped ghost hem & twin ribbons
        const dHead = sdEllipse(x, y, headCx, headCy, headRx, headRy);
        const tY = clamp((y - headCy) / 11.5, 0, 1);
        const robeRx = headRx * (0.72 + 0.35 * tY);
        const wave = Math.sin((x - headCx) * 1.45 + (breath ? 0.6 : 0)) * 1.45;
        const dRobe = sdEllipse(x, y - wave * 0.45, headCx, headCy + 6.4, robeRx, 5.2);
        dCore = smin(dHead, dRobe, 1.4);

        // Twin floating sleeve-ribbons
        const tipY = headCy + 5.6 + wingFlap * 0.6;
        const dRibL = sdBezierTube(x, y, headCx - 3.6, headCy + 3.0, headCx - 7.4, headCy + 2.4, headCx - 8.2, tipY, 1.2, 0.55);
        const dRibR = sdBezierTube(x, y, headCx + 3.6, headCy + 3.0, headCx + 7.4, headCy + 2.4, headCx + 8.2, tipY, 1.2, 0.55);
        dAppend = Math.min(dRibL, dRibR);
      } else if (archType === 3) {
        // 3: QUADRUPED / BEAST — horizontal 4-legged animal facing LEFT!
        const dHead = sdEllipse(x, y, headCx, headCy, headRx, headRy);
        // Cute snout jutting left
        const dSnout = sdEllipse(x, y, headCx - 3.2, headCy + 1.1, 1.8, 1.4);
        const dTorso = sdEllipse(x, y, bellyCx, bellyCy, 5.8, 3.3);
        const dNeck = sdCapsule(x, y, headCx + 1.5, headCy + 1.5, bellyCx - 3.4, bellyCy - 0.5, 2.3, 2.5);
        dCore = smin(smin(dHead, dSnout, 0.8), smin(dTorso, dNeck, 1.0), 1.0);

        // 4 distinct legs on the ground
        const groundY = clamp(20.6 + (breath ? -0.3 : 0), 18.5, 21.8);
        const dL1 = sdCapsule(x, y, bellyCx - 4.0, bellyCy + 2.0, bellyCx - 4.6, groundY, 1.15, 0.95);
        const dL2 = sdCapsule(x, y, bellyCx - 1.6, bellyCy + 2.2, bellyCx - 1.4, groundY, 1.05, 0.9);
        const dL3 = sdCapsule(x, y, bellyCx + 2.2, bellyCy + 2.2, bellyCx + 2.0, groundY, 1.05, 0.9);
        const dL4 = sdCapsule(x, y, bellyCx + 4.4, bellyCy + 2.0, bellyCx + 5.0, groundY, 1.15, 0.95);
        dCore = smin(dCore, Math.min(Math.min(dL1, dL2), Math.min(dL3, dL4)), 0.5);

        // Big fluffy/curled tail on the right
        const dTail = sdBezierTube(
          x,
          y,
          bellyCx + 5.0,
          bellyCy - 0.6,
          clamp(bellyCx + 8.6, 4, 22.0),
          bellyCy - 1.2,
          clamp(bellyCx + 7.2, 4, 21.6),
          bellyCy - 5.4 + earWiggle,
          1.2,
          limbType >= 4 ? 1.55 : 0.7
        );
        dAppend = Math.min(dAppend, dTail);
      } else if (archType === 4) {
        // 4: WINGED / AVIAN-BAT — oval body + MASSIVE outstretched pixel wings!
        const dBody = sdEllipse(x, y, headCx, headCy + 1.8, headRx, 5.4);
        dCore = dBody;

        // Perched claws/feet
        const dFL = sdCapsule(x, y, headCx - 1.9, headCy + 6.5, headCx - 2.3, 20.6, 0.95, 0.85);
        const dFR = sdCapsule(x, y, headCx + 1.9, headCy + 6.5, headCx + 2.3, 20.6, 0.95, 0.85);
        dCore = smin(dCore, Math.min(dFL, dFR), 0.45);

        // Huge sweeping bat/bird wings spanning x = 1.5 .. 22.5!
        const wingY = headCy + 1.2;
        const tipY = clamp(wingY - 3.6 + wingFlap, 3.0, 15.0);
        const dWL1 = sdBezierTube(x, y, headCx - 3.2, wingY, headCx - 7.8, tipY - 1.0, 1.6, tipY + 1.6, 1.6, 0.85);
        const dWL2 = sdCapsule(x, y, headCx - 3.4, wingY + 1.6, 3.2, tipY + 4.4, 1.3, 0.75);
        const dWR1 = sdBezierTube(x, y, headCx + 3.2, wingY, headCx + 7.8, tipY - 1.0, 22.2, tipY + 1.6, 1.6, 0.85);
        const dWR2 = sdCapsule(x, y, headCx + 3.4, wingY + 1.6, 20.6, tipY + 4.4, 1.3, 0.75);
        dAppend = Math.min(smin(dWL1, dWL2, 1.1), smin(dWR1, dWR2, 1.1));
      } else if (archType === 5) {
        // 5: ORB / PLANETOID — crisp hovering circular core + orbital spikes/ring
        const dSphere = sdEllipse(x, y, headCx, headCy, headRx, headRy);
        dCore = dSphere;

        if (limbType % 2 === 0) {
          // Tilted planetary ring sweeping across left & right
          const rx = (x - headCx) * 0.92 + (y - headCy) * 0.38;
          const ry = -(x - headCx) * 0.38 + (y - headCy) * 0.92;
          const ringD = Math.abs(Math.hypot(rx / 9.2, ry / 2.3) - 1) * 2.1 - 0.65;
          // Only show ring outside the sphere (front/sides silhouette)
          if (dSphere > -0.2) dAppend = Math.min(dAppend, ringD);
        } else {
          // 4 floating radial crystal spikes around the orb
          const angOff = breath ? 0.25 : 0;
          for (let k = 0; k < 4; k++) {
            const ang = (k * Math.PI) / 2 + Math.PI / 4 + angOff;
            const sx = headCx + Math.cos(ang) * 8.4;
            const sy = headCy + Math.sin(ang) * 7.8;
            dAppend = Math.min(dAppend, sdEllipse(x, y, sx, sy, 1.35, 1.35));
          }
        }
      } else if (archType === 6) {
        // 6: GOLEM / TANK — wide angular rounded-box armored shoulders + heavy pillar legs!
        const dChest = sdRoundBox(x, y, headCx, headCy + 2.4, headRx + 0.6, 5.2, 1.8);
        const dShoulderL = sdRoundBox(x, y, headCx - 6.8, headCy + 1.6, 2.3, 2.8, 0.9);
        const dShoulderR = sdRoundBox(x, y, headCx + 6.8, headCy + 1.6, 2.3, 2.8, 0.9);
        const dFistL = sdRoundBox(x, y, headCx - 7.8, headCy + 5.6 + (atk ? -2.2 : 0), 1.8, 2.0, 0.7);
        const dFistR = sdRoundBox(x, y, headCx + 7.8, headCy + 5.6 + (atk ? -2.2 : 0), 1.8, 2.0, 0.7);
        const dLegL = sdRoundBox(x, y, headCx - 3.4, 19.2, 2.0, 2.4, 0.7);
        const dLegR = sdRoundBox(x, y, headCx + 3.4, 19.2, 2.0, 2.4, 0.7);

        dCore = smin(dChest, Math.min(dLegL, dLegR), 0.7);
        dAppend = Math.min(Math.min(dShoulderL, dShoulderR), Math.min(dFistL, dFistR));
      } else {
        // 7: SERPENT / DRAGON — S-curved coiled Bezier body rising up to elevated crested head!
        const dHead = sdEllipse(x, y, headCx, headCy, headRx, headRy);
        const dNeck = sdBezierTube(
          x,
          y,
          headCx + 1.0,
          headCy + 2.0,
          headCx + 6.6,
          headCy + 4.4,
          headCx + 2.0,
          headCy + 9.2,
          2.2,
          2.8
        );
        const dCoil = sdBezierTube(
          x,
          y,
          headCx + 2.0,
          headCy + 9.2,
          headCx - 3.8,
          18.8,
          clamp(headCx + 9.4, 6, 21.6),
          18.6 + (breath ? -0.5 : 0),
          2.8,
          1.35
        );
        const dTailTip = sdBezierTube(
          x,
          y,
          clamp(headCx + 9.0, 6, 21.4),
          18.4,
          clamp(headCx + 11.4, 8, 22.4),
          15.2,
          clamp(headCx + 9.8, 8, 21.8),
          12.6 + earWiggle,
          1.2,
          0.65
        );
        dCore = smin(dHead, smin(dNeck, dCoil, 1.0), 1.0);
        dAppend = Math.min(dAppend, dTailTip);
      }

      // --- 8 Bold Headgear / Ears / Horns anchored to (headCx, headCy) ---
      const topY = headCy - headRy * 0.78;
      const flopL = asym === 1;
      const flopR = asym === 2;

      if (crestType === 0) {
        // 0: Tall Bunny / Fox upright ears
        const eLx = headCx - headRx * 0.48;
        const eRx = headCx + headRx * 0.48;
        const dEL = sdBezierTube(
          x,
          y,
          eLx,
          topY,
          eLx - (flopL ? 3.5 : 1.0),
          flopL ? topY - 0.5 : topY - 3.0,
          clamp(eLx - (flopL ? 4.4 : 1.4), 1.2, 22.5),
          clamp(flopL ? topY + 2.0 : topY - 5.4 + earWiggle, 1.0, 21),
          1.35,
          0.75
        );
        const dER = sdBezierTube(
          x,
          y,
          eRx,
          topY,
          eRx + (flopR ? 3.5 : 1.0),
          flopR ? topY - 0.5 : topY - 3.0,
          clamp(eRx + (flopR ? 4.4 : 1.4), 1.2, 22.5),
          clamp(flopR ? topY + 2.0 : topY - 5.4 + earWiggle, 1.0, 21),
          1.35,
          0.75
        );
        dAppend = Math.min(dAppend, dEL, dER);
      } else if (crestType === 1) {
        // 1: Wide curved Bull / Demon horns
        const eLx = headCx - headRx * 0.65;
        const eRx = headCx + headRx * 0.65;
        const dHL = sdBezierTube(
          x,
          y,
          eLx,
          topY + 0.6,
          clamp(eLx - 3.6, 1.2, 22.5),
          topY - 0.8,
          clamp(eLx - 2.0, 1.4, 22.5),
          clamp(topY - 4.4 + earWiggle, 1.0, 20),
          1.4,
          0.6
        );
        const dHR = sdBezierTube(
          x,
          y,
          eRx,
          topY + 0.6,
          clamp(eRx + 3.6, 1.2, 22.5),
          topY - 0.8,
          clamp(eRx + 2.0, 1.4, 22.5),
          clamp(topY - 4.4 + earWiggle, 1.0, 20),
          1.4,
          0.6
        );
        dAppend = Math.min(dAppend, dHL, dHR);
      } else if (crestType === 2) {
        // 2: Bug / Alien Bulb Antennae
        const eLx = headCx - headRx * 0.4;
        const eRx = headCx + headRx * 0.4;
        const tipLx = clamp(eLx - 2.4, 1.5, 22.2);
        const tipRx = clamp(eRx + 2.4, 1.5, 22.2);
        const tipY = clamp(topY - 4.2 + earWiggle, 1.5, 19);
        const dSL = sdCapsule(x, y, eLx, topY, tipLx, tipY, 0.7, 0.65);
        const dSR = sdCapsule(x, y, eRx, topY, tipRx, tipY, 0.7, 0.65);
        const dBL = sdEllipse(x, y, tipLx, tipY, 1.35, 1.35);
        const dBR = sdEllipse(x, y, tipRx, tipY, 1.35, 1.35);
        dAppend = Math.min(dAppend, dSL, dSR, dBL, dBR);
      } else if (crestType === 3) {
        // 3: 3-Point Royal Crown / Flame Spikes
        const dMid = sdCapsule(x, y, headCx, topY, headCx + (asym === 3 ? 1.0 : 0), clamp(topY - 4.5 + earWiggle, 1.0, 18), 1.3, 0.55);
        const dLeft = sdCapsule(x, y, headCx - 2.4, topY + 0.4, clamp(headCx - 3.8, 1.4, 22), clamp(topY - 3.2 + earWiggle, 1.2, 18), 1.15, 0.55);
        const dRight = sdCapsule(x, y, headCx + 2.4, topY + 0.4, clamp(headCx + 3.8, 1.4, 22), clamp(topY - 3.2 + earWiggle, 1.2, 18), 1.15, 0.55);
        dAppend = Math.min(dAppend, dMid, dLeft, dRight);
      } else if (crestType === 4) {
        // 4: Wide Mushroom / Wizard Brim Cap overhanging head
        const dBrim = sdEllipse(x, y, headCx, topY + 0.2, headRx * 1.42, 2.3);
        const dDome = sdEllipse(x, y, headCx, topY - 1.4, headRx * 0.95, 2.5);
        dAppend = Math.min(dAppend, smin(dBrim, dDome, 0.8));
      } else if (crestType === 5) {
        // 5: Swept-Back Shark / Dragon Dorsal Fin
        const dFin1 = sdBezierTube(x, y, headCx - 1.2, topY, headCx + 1.8, clamp(topY - 4.4, 1.0, 18), clamp(headCx + 4.4, 2, 22), clamp(topY - 2.2, 1.5, 18), 1.5, 0.6);
        const dFin2 = sdCapsule(x, y, headCx + 2.2, topY + 1.2, clamp(headCx + 5.2, 2, 22), topY + 0.2, 1.2, 0.55);
        dAppend = Math.min(dAppend, dFin1, dFin2);
      } else if (crestType === 6) {
        // 6: Single Bold Unicorn / Drill Horn
        const lean = asym === 1 ? -1.4 : asym === 2 ? 1.4 : 0;
        const dHorn = sdCapsule(
          x,
          y,
          headCx,
          topY + 0.4,
          clamp(headCx + lean, 2, 22),
          clamp(topY - 5.2 + earWiggle, 1.0, 18),
          1.75,
          0.5
        );
        dAppend = Math.min(dAppend, dHorn);
      } else {
        // 7: Floating Halo / Crown Ring hovering above head!
        const haloY = clamp(topY - 2.8 + earWiggle, 1.6, 15);
        const hDist = Math.abs(Math.hypot((x - headCx) / 3.8, (y - haloY) / 1.1) - 1) * 1.1 - 0.45;
        dAppend = Math.min(dAppend, hDist);
      }

      const dFinal = crestType === 7 ? Math.min(dCore, dAppend) : smin(dCore, dAppend, 0.65);
      sdf[y * N + x] = dFinal;
      partTag[y * N + x] = dAppend < dCore ? 2 : 1;
    }
  }

  // --- Stage B: Binary Silhouette + 1-Step Pixel-Art Smoothing ---
  const rawMask = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) {
    rawMask[i] = sdf[i] <= 0.12 ? 1 : 0;
  }

  const mask = new Uint8Array(rawMask);
  for (let y = 1; y < N - 1; y++) {
    for (let x = 1; x < N - 1; x++) {
      const i = y * N + x;
      const n4 = rawMask[i - 1] + rawMask[i + 1] + rawMask[i - N] + rawMask[i + N];
      if (rawMask[i] === 1 && n4 <= 1 && crestType !== 2 && crestType !== 7) {
        mask[i] = 0;
      } else if (rawMask[i] === 0 && n4 >= 3) {
        mask[i] = 1;
      }
    }
  }

  // --- Stage C: Crisp 1px Outline + Volumetric Bayer 2x2 Halftone Shading ---
  const grid: PixelGrid = Array.from({ length: N }, () => Array(N).fill(0));
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      if (!mask[i]) continue;

      const isBorder =
        x === 0 ||
        x === N - 1 ||
        y === 0 ||
        y === N - 1 ||
        !mask[i - 1] ||
        !mask[i + 1] ||
        !mask[i - N] ||
        !mask[i + N];

      if (isBorder) {
        grid[y][x] = 2;
      } else {
        const bayer = ((x & 1) ^ (y & 1)) === 0;
        const isStripe = patType === 1 && y % 3 === 0;
        const isSpot = patType === 4 && ((x + y * 2) % 5 === 0);
        const isDarkBody = patType === 5 && bayer && y > headCy + 2;
        const isCapShade = crestType === 4 && y < headCy - headRy * 0.25 && bayer;
        const isAppendShade = partTag[i] === 2 && bayer;

        if (isCapShade || isAppendShade || isStripe || isSpot || isDarkBody) {
          grid[y][x] = 1;
        } else {
          grid[y][x] = 0;
        }
      }
    }
  }

  // --- Stage D: Auto-Anchored Expressive Face inside Actual Head Cavity ---
  const faceY = clamp(Math.round(headCy + (archType === 0 ? 0.5 : 0.2)), 5, 16);
  const startScanX = clamp(Math.round(headCx), 2, N - 3);
  let leftEdge = startScanX - 3;
  let rightEdge = startScanX + 3;
  for (let x = startScanX; x >= 0; x--) {
    if (!mask[faceY * N + x]) {
      leftEdge = x + 1;
      break;
    }
  }
  for (let x = startScanX; x < N; x++) {
    if (!mask[faceY * N + x]) {
      rightEdge = x - 1;
      break;
    }
  }
  const fCx = clamp(Math.round((leftEdge + rightEdge) * 0.5), 4, N - 5);
  const halfSpan = Math.max(2, Math.floor((rightEdge - leftEdge - 2) * 0.5));
  const eyeOff = clamp(Math.min(3, halfSpan - 1), 2, 3);

  // Clear interior halftone around face for crisp eye readability
  for (let dy = -2; dy <= 3; dy++) {
    for (let dx = -eyeOff - 1; dx <= eyeOff + 1; dx++) {
      const fx = fCx + dx;
      const fy = faceY + dy;
      if (
        fx > 0 &&
        fx < N - 1 &&
        fy > 0 &&
        fy < N - 1 &&
        mask[fy * N + fx] &&
        grid[fy][fx] === 1
      ) {
        grid[fy][fx] = 0;
      }
    }
  }

  const facePts = buildParametricFace(genes.face, fCx, faceY, eyeOff, pose, asym);
  for (const [fx, fy, v] of facePts) {
    if (fx > 0 && fx < N - 1 && fy > 0 && fy < N - 1 && mask[fy * N + fx]) {
      grid[fy][fx] = v;
    }
  }

  // --- Stage E: Real Frangi Palm-Line Body Imprint (where torso cavity exists) ---
  const bCx = clamp(Math.round(bellyCx), 4, N - 5);
  const bCy = clamp(Math.round(bellyCy - 1.0), 6, N - 5);
  const hasRealSigil =
    Array.isArray(palmSigil) &&
    palmSigil.length >= 4 &&
    palmSigil.some((row) => row.some((v) => v > 0));

  if (hasRealSigil && palmSigil && Math.abs(bCy - faceY) >= 3) {
    const sigH = Math.min(4, palmSigil.length);
    const sigW = Math.min(5, palmSigil[0].length);
    const startX = bCx - Math.floor(sigW / 2);
    for (let sy = 0; sy < sigH; sy++) {
      for (let sx = 0; sx < sigW; sx++) {
        if (palmSigil[sy][sx] > 0) {
          const tx = startX + sx;
          const ty = bCy + sy;
          if (tx > 1 && tx < N - 2 && ty > 1 && ty < N - 2 && mask[ty * N + tx] && grid[ty][tx] !== 2) {
            const inner =
              mask[ty * N + tx - 1] &&
              mask[ty * N + tx + 1] &&
              mask[(ty - 1) * N + tx] &&
              mask[(ty + 1) * N + tx];
            if (inner) grid[ty][tx] = 2;
          }
        }
      }
    }
  }

  // --- Stage F: Vitality Aura & Pose FX ---
  const vit = genes.vitGene ?? 4;
  if (vit >= 6 || patType === 7) {
    const sparks: Pt[] =
      breath || happy
        ? [[1, 3, 2], [2, 2, 1], [22, 3, 2], [21, 2, 1], [1, 20, 1], [22, 20, 1]]
        : [[2, 4, 1], [21, 4, 1], [2, 19, 2], [21, 19, 2]];
    for (const [sx, sy, v] of sparks) {
      if (grid[sy][sx] === 0) grid[sy][sx] = v;
    }
  }

  if (happy) {
    const fx: Pt[] = [
      [19, 1, 2], [21, 1, 2],
      [18, 2, 2], [19, 2, 2], [20, 2, 2], [21, 2, 2], [22, 2, 2],
      [19, 3, 2], [20, 3, 2], [21, 3, 2],
      [20, 4, 2],
    ];
    for (const [x, y, v] of fx) grid[y][x] = v;
  } else if (atk) {
    const fx: Pt[] = [
      [22, 6, 2], [23, 7, 2], [21, 10, 2], [22, 11, 2], [23, 12, 2], [22, 15, 2],
    ];
    for (const [x, y, v] of fx) grid[y][x] = v;
  } else if (hit) {
    const fx: Pt[] = [
      [1, 2, 2], [2, 3, 2], [22, 2, 2], [21, 3, 2], [1, 18, 2],
    ];
    for (const [x, y, v] of fx) grid[y][x] = v;
  }

  return grid;
}

/**
 * Parametric expressive eyes & mouth anchored cleanly to the auto-detected head center.
 */
function buildParametricFace(
  faceStyle: number,
  cx: number,
  cy: number,
  eyeOff: number,
  pose: SpritePose,
  asym: number
): Pt[] {
  const lx = cx - eyeOff;
  const rx = cx + eyeOff;
  const yR = asym === 3 ? cy - 1 : cy;

  if (pose === 'happy') {
    return [
      [lx - 1, cy, 2], [lx, cy - 1, 2], [lx + 1, cy, 2],
      [rx - 1, cy, 2], [rx, cy - 1, 2], [rx + 1, cy, 2],
      [cx - 1, cy + 2, 2], [cx, cy + 2, 2], [cx + 1, cy + 2, 2],
    ];
  }
  if (pose === 'hit') {
    return [
      [lx - 1, cy - 1, 2], [lx + 1, cy - 1, 2], [lx, cy, 2], [lx - 1, cy + 1, 2], [lx + 1, cy + 1, 2],
      [rx - 1, cy - 1, 2], [rx + 1, cy - 1, 2], [rx, cy, 2], [rx - 1, cy + 1, 2], [rx + 1, cy + 1, 2],
      [cx - 1, cy + 2, 2], [cx, cy + 2, 2], [cx + 1, cy + 2, 2],
    ];
  }
  if (pose === 'attack') {
    return [
      [lx - 1, cy - 1, 2], [lx, cy, 2], [lx + 1, cy, 2],
      [rx + 1, cy - 1, 2], [rx, cy, 2], [rx - 1, cy, 2],
      [cx - 1, cy + 2, 2], [cx, cy + 2, 2], [cx + 1, cy + 2, 2],
      [cx, cy + 3, 2],
    ];
  }

  switch (faceStyle & 7) {
    case 0: // Big bright sparkling 2x2 eyes + cat "w" mouth
      return [
        [lx - 1, cy - 1, 2], [lx, cy - 1, 0], [lx - 1, cy, 2], [lx, cy, 2],
        [rx, yR - 1, 2], [rx + 1, yR - 1, 0], [rx, yR, 2], [rx + 1, yR, 2],
        [cx - 1, cy + 2, 2], [cx, cy + 1, 2], [cx + 1, cy + 2, 2],
      ];
    case 1: // Cool sleepy half-lidded eyes
      return [
        [lx - 1, cy - 1, 2], [lx, cy - 1, 2], [lx + 1, cy - 1, 2], [lx, cy, 2],
        [rx - 1, yR - 1, 2], [rx, yR - 1, 2], [rx + 1, yR - 1, 2], [rx, yR, 2],
        [cx, cy + 2, 2], [cx + 1, cy + 2, 2],
      ];
    case 2: // Fierce angled brows + cute little fang
      return [
        [lx - 1, cy - 1, 2], [lx, cy, 2], [lx, cy - 1, 1],
        [rx + 1, yR - 1, 2], [rx, yR, 2], [rx, yR - 1, 1],
        [cx - 1, cy + 2, 2], [cx, cy + 2, 2], [cx + 1, cy + 2, 2], [cx + 1, cy + 3, 2],
      ];
    case 3: // Cute tall dot eyes + rosy halftone cheeks
      return [
        [lx, cy - 1, 2], [lx, cy, 2],
        [rx, yR - 1, 2], [rx, yR, 2],
        [lx - 1, cy + 1, 1], [rx + 1, yR + 1, 1],
        [cx, cy + 2, 2], [cx + 1, cy + 2, 2],
      ];
    case 4: // Mysterious gleaming cyclops eye
      return [
        [cx - 1, cy - 1, 2], [cx, cy - 1, 2], [cx + 1, cy - 1, 2],
        [cx - 1, cy, 2], [cx, cy, 0], [cx + 1, cy, 2],
        [cx - 1, cy + 1, 2], [cx, cy + 1, 2], [cx + 1, cy + 1, 2],
        [cx, cy + 3, 2],
      ];
    case 5: // Gentle cozy smiling eyes
      return [
        [lx - 1, cy, 2], [lx, cy - 1, 2], [lx + 1, cy, 2],
        [rx - 1, yR, 2], [rx, yR - 1, 2], [rx + 1, yR, 2],
        [cx, cy + 2, 2],
      ];
    case 6: // Retro pixel visor / shades
      return [
        [lx - 1, cy - 1, 2], [lx, cy - 1, 2], [lx + 1, cy - 1, 2],
        [lx - 1, cy, 2], [lx + 1, cy, 2],
        [lx - 1, cy + 1, 2], [lx, cy + 1, 2], [lx + 1, cy + 1, 2],
        [cx, cy, 2],
        [rx - 1, cy - 1, 2], [rx, cy - 1, 2], [rx + 1, cy - 1, 2],
        [rx - 1, cy, 2], [rx + 1, cy, 2],
        [rx - 1, cy + 1, 2], [rx, cy + 1, 2], [rx + 1, cy + 1, 2],
        [cx, cy + 2, 2],
      ];
    default: // Playful wink + crooked smirk
      return [
        [lx, cy - 1, 2], [lx, cy, 2],
        [rx - 1, yR, 2], [rx, yR - 1, 2], [rx + 1, yR, 2],
        [cx - 1, cy + 2, 2], [cx, cy + 2, 2], [cx + 1, cy + 1, 2],
      ];
  }
}
