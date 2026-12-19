import type {
  BioReadout,
  BodyStyle,
  CharacterGenes,
  HandArchetype,
  HandFeatures,
  MotionStyle,
  PalmateCharacter,
  PalmateStats,
  RivalRecord,
} from '../types/palmate';
import { getRivalMoves, getStarterMoves } from './moves';

export const ARCHETYPES: HandArchetype[] = ['FIST', 'BLADE', 'WAVE', 'CORE'];
export const BODY_STYLES: BodyStyle[] = [
  'PLUMP',
  'SLIM',
  'WINGED',
  'HORNED',
  'TAILED',
  'FLOAT',
  'STURDY',
  'QUIRK',
];
export const MOTION_STYLES: MotionStyle[] = ['BOUNCE', 'FLOAT', 'STOMP', 'QUIRK'];

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const SYLLABLES_A = [
  'ポ', 'キ', 'モ', 'ネ', 'ガ', 'テ', 'ル', 'ザ',
  'コ', 'ミ', 'タ', 'ス', 'パ', 'ノ', 'ロ', 'ヒ',
];
const SYLLABLES_B = [
  'ル', 'ザ', 'ク', 'ト', 'ム', 'ピ', 'ラ', 'ン',
  'チ', 'ボ', 'ケ', 'ナ', 'ド', 'メ', 'リ', 'ゴ',
];
const SYLLABLES_C = [
  'ク', 'ト', 'ン', 'ル', 'ス', 'モ', 'ラ', 'プ',
  'ガ', 'ニ', 'ロ', 'キ', 'パ', 'テ', 'ム', 'コ',
];

function clampInt(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(v)));
}

/**
 * Generates a short, human-friendly 6-char DB ID (XXX-XXX) for characters.
 */
export function generateMateId(): string {
  let raw = '';
  for (let i = 0; i < 6; i++) {
    raw += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return `${raw.slice(0, 3)}-${raw.slice(3, 6)}`;
}

export function vitGeneFromVitality(vitality: number): number {
  return clampInt((vitality - 15) / 12, 0, 7);
}

export function poiseFromSteadiness(steadiness: number): number {
  if (steadiness >= 0.8) return 0;
  if (steadiness >= 0.6) return 1;
  if (steadiness >= 0.4) return 2;
  return 3;
}

export function bioFromGenes(g: CharacterGenes): BioReadout {
  const vitality = Math.min(99, 18 + g.vitGene * 11);
  const bpm = 62 + g.vitGene * 3 + g.poise * 5;
  const wave: number[] = [];
  const cycles = (bpm / 60) * 2.2;
  for (let i = 0; i < 32; i++) {
    const phase = ((i / 31) * cycles) % 1;
    const sys = Math.exp(-Math.pow((phase - 0.22) / 0.09, 2));
    const dic = 0.42 * Math.exp(-Math.pow((phase - 0.46) / 0.13, 2));
    wave.push(Math.max(-1, Math.min(1, (sys + dic) * 1.4 - 0.45)));
  }
  return {
    bpm,
    vitality,
    steadiness: [0.88, 0.7, 0.5, 0.3][g.poise & 3],
    tremorHz: 6 + g.poise * 1.5,
    opticalLock: false,
    pulseWave: wave,
  };
}

export function statsFromGenes(g: CharacterGenes): PalmateStats {
  const arch = ARCHETYPES[g.archetype % 4];
  const hpBonus = arch === 'FIST' ? 4 : arch === 'CORE' ? 2 : 0;
  const atkBonus = arch === 'BLADE' ? 2 : arch === 'CORE' ? 1 : 0;
  const spdBonus = arch === 'WAVE' ? 2 : arch === 'BLADE' ? 1 : 0;
  const defBonus = arch === 'FIST' ? 2 : arch === 'WAVE' ? 1 : 0;

  return {
    hp: 20 + g.hpGene * 2 + hpBonus + (g.vitGene & 7),
    atk: 7 + g.atkGene + atkBonus,
    spd: 7 + g.spdGene + spdBonus + (g.poise === 3 ? 2 : g.poise === 2 ? 1 : 0),
    def: 5 + g.defGene + defBonus + (g.poise === 0 ? 1 : 0),
  };
}

export function totalStats(char: PalmateCharacter): PalmateStats {
  return {
    hp: char.baseStats.hp + char.bonusStats.hp,
    atk: char.baseStats.atk + char.bonusStats.atk,
    spd: char.baseStats.spd + char.bonusStats.spd,
    def: char.baseStats.def + char.bonusStats.def,
  };
}

export function deriveNameFromGenes(g: CharacterGenes): string {
  const a = (g.bodyShape * 3 + g.crestDna + g.asymQuirk * 2) % SYLLABLES_A.length;
  const b = (g.face * 2 + g.pattern * 3 + g.atkGene) % SYLLABLES_B.length;
  const c = (g.limbDna * 3 + g.spdGene + g.morphSeed) % SYLLABLES_C.length;
  const threeChar = (g.defGene + g.bodyShape) % 3 !== 0;
  return threeChar
    ? `${SYLLABLES_A[a]}${SYLLABLES_B[b]}${SYLLABLES_C[c]}`
    : `${SYLLABLES_A[a]}${SYLLABLES_C[c]}`;
}

export function deriveTraitsFromGenes(g: CharacterGenes): [string, string, string] {
  const shapeTags = [
    'まるて',
    'ほそて',
    'ひらき',
    'つのぐせ',
    'おやゆび',
    'ふわり',
    'がっしり',
    'かわり',
  ];
  const quirkTags = ['シンメ', 'ひだりくせ', 'みぎくせ', 'かしげ'];
  const lineTags = [
    'あっさり',
    'よこせん',
    'たてせん',
    'ななめ',
    'こまかめ',
    'ふかせん',
    'じゅうじ',
    'きらめき',
  ];
  return [
    shapeTags[g.bodyShape % shapeTags.length],
    quirkTags[g.asymQuirk % quirkTags.length],
    lineTags[g.pattern % lineTags.length],
  ];
}

function normRange(v: number, lo: number, hi: number): number {
  const t = (v - lo) / Math.max(1e-4, hi - lo);
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

/** Coarse quantization (0..bins-1) so tiny camera noise stays stable while different people separate cleanly. */
function qBin(v: number, lo: number, hi: number, bins: number): number {
  return clampInt(Math.floor(normRange(v, lo, hi) * bins), 0, bins - 1);
}

/**
 * Maps real measured 21-point hand anatomy, Frangi palm creases, rPPG vitality,
 * and IMU telemetry into rich, person-discriminating procedural creature DNA.
 * Uses human-hand calibrated ranges so different people's hands spread evenly
 * across all 8 body architectures, 8 headgear types, 8 faces, and 4 archetypes.
 */
export function genesFromHandFeatures(f: HandFeatures, bio: BioReadout): CharacterGenes {
  const [lenThumb, lenIdx, lenMid, lenRing, lenPinky] = f.fingerLengths;
  const [spTI, spIM, spMR, spRP] = f.fingerSplays;

  // Human-calibrated normalized axes (real open hands cluster tightly in raw space)
  const zAspect = normRange(f.aspectRatio, 1.04, 1.42);
  const zSolid = normRange(f.solidity, 0.38, 0.64);
  const zSpread = normRange(f.fingerSpread, 0.22, 0.72);
  const zFingerLen = normRange(f.fingerLength, 0.30, 0.72);
  const diff2D4D = lenIdx - lenRing;
  const z2D4D = normRange(diff2D4D, -0.14, 0.14);
  const zPinkyThumb = normRange(lenPinky - lenThumb, -0.22, 0.22);
  const zMidIdx = normRange(lenMid - lenIdx, 0.0, 0.22);
  const zHeartLife = normRange(f.heartVsLife, 0.34, 0.66);
  const zLineOrient = normRange(f.lineOrientation, -0.35, 0.35);
  const zHeadSlope = normRange(f.headLineSlope, -0.35, 0.35);
  const zLineDens = normRange(f.lineDensity, 0.20, 0.66);
  const zContrast = normRange(f.ridgeContrast, 0.18, 0.64);

  // Coarse person-specific palm & finger bins (stable for same hand, distinct across people)
  const b2D4D = qBin(diff2D4D, -0.14, 0.14, 5);
  const bPinky = qBin(lenPinky - lenThumb, -0.22, 0.22, 5);
  const bSplay = qBin((spTI + spIM + spMR + spRP) * 0.25, 0.18, 0.72, 5);
  const bCrease = (Math.floor(f.branchPoints / 2) + f.majorLines + qBin(f.lineLength, 0.2, 0.75, 4)) & 31;
  const bBpm = qBin(bio.bpm, 56, 112, 6);

  // 1. Body Architecture (0..7):
  // Sturdy/wide hands -> [0:BLOB, 6:GOLEM, 3:BEAST, 1:BIPED]
  // Slender/open hands -> [2:WISP, 4:WINGED, 7:SERPENT, 5:ORB]
  const sturdyIndex = zSolid * 0.55 + (1 - zAspect) * 0.45;
  const sturdyPool = [0, 6, 3, 1];
  const slenderPool = [2, 4, 7, 5];
  const subPick = (b2D4D + bPinky * 2 + (bCrease & 3) + (bBpm & 1)) & 3;
  const bodyShape =
    sturdyIndex >= 0.5 ? sturdyPool[subPick] : slenderPool[subPick];

  // 2. Bold Headgear / Ears / Horns (0..7) from 3 central fingers + splays + crease angle
  const crestScore =
    qBin((lenIdx + lenMid + lenRing) / 3, 0.26, 0.74, 4) * 2 +
    ((qBin(spIM - spMR, -0.25, 0.25, 4) + bCrease + bBpm) & 7);
  const crestDna = crestScore & 7;

  // 3. Real Asymmetry Quirk (0..3) calibrated to real human 2D:4D & silhouette lean
  let asymQuirk = 0;
  if (f.asymmetry >= 0.26 || Math.abs(diff2D4D) >= 0.09) {
    asymQuirk = 3; // quirky tilt / angled crest
  } else if (f.asymmetry >= 0.11 || Math.abs(diff2D4D) >= 0.035) {
    asymQuirk = diff2D4D + f.tiltSign * 0.08 < 0 ? 1 : 2; // left or right flop
  }

  // 4. Parametric Face (0..7) spread evenly across all 8 expressions
  const faceHash =
    qBin(f.heartVsLife, 0.34, 0.66, 4) * 2 +
    qBin(f.headLineSlope, -0.35, 0.35, 4) +
    qBin(bio.vitality, 25, 90, 4) +
    (bCrease & 3);
  const face = faceHash & 7;

  // 5. Limb / Tail / Wing / Ring DNA (0..7) from thumb & pinky anatomy
  const limbHash =
    qBin(lenThumb, 0.22, 0.76, 4) * 2 +
    qBin(lenPinky, 0.22, 0.76, 4) +
    bSplay +
    (b2D4D & 1);
  const limbDna = limbHash & 7;

  // 6. Texture / Pattern / Aura DNA (0..7) from Frangi palm lines
  const patHash =
    qBin(f.lineDensity, 0.20, 0.66, 4) * 2 +
    qBin(f.lineOrientation, -0.35, 0.35, 4) +
    qBin(f.ridgeContrast, 0.18, 0.64, 4) +
    (f.majorLines & 3);
  const pattern = patHash & 7;

  // 7. Personality Motion Style (0..3: BOUNCE / FLOAT / STOMP / QUIRK)
  let motion = 0;
  if (bodyShape === 2 || bodyShape === 5) motion = 1; // Wisp / Orb naturally float
  else if (bodyShape === 6 || bodyShape === 3) motion = 2; // Golem / Beast stomp
  else if (asymQuirk === 3 || f.asymmetry >= 0.22) motion = 3; // Quirk
  else if (zSpread >= 0.5) motion = 0; // Bounce
  else motion = (bSplay + bBpm) & 3;

  // 8. Combat Archetype (0..3: FIST / BLADE / WAVE / CORE) via balanced 4-way competition
  const archScores = [
    zSolid * 0.55 + (1 - zAspect) * 0.35 + (1 - zSpread) * 0.10, // 0: FIST
    zFingerLen * 0.45 + zContrast * 0.35 + zMidIdx * 0.20,       // 1: BLADE
    zLineDens * 0.45 + zSpread * 0.35 + zPinkyThumb * 0.20,      // 2: WAVE
    zHeartLife * 0.35 + zLineOrient * 0.35 + (1 - Math.abs(z2D4D - 0.5) * 2) * 0.30, // 3: CORE
  ];
  let archetype = 0;
  for (let i = 1; i < 4; i++) {
    if (archScores[i] > archScores[archetype]) archetype = i;
  }

  // 9. Balanced stats + rPPG vitality + IMU poise
  const hpGene = clampInt(1 + zSolid * 4.2 + (1 - zHeartLife) * 2.2, 1, 7);
  const atkGene = clampInt(1 + zContrast * 3.8 + normRange(f.thumbProtrusion, 0.18, 0.72) * 2.6, 1, 7);
  const spdGene = clampInt(1 + zFingerLen * 3.4 + zSpread * 3.0, 1, 7);
  const defGene = clampInt(1 + normRange(f.symmetry, 0.55, 0.96) * 3.8 + (1 - zSpread) * 2.6, 1, 7);
  const vitGene = vitGeneFromVitality(bio.vitality);
  const poise = poiseFromSteadiness(bio.steadiness);

  if (poise === 3 && motion === 2) motion = 3;

  // 10. 5-bit deterministic morphSeed directly derived from exact 5-finger vector + palm seed
  const morphSeed =
    ((f.seed ^
      (b2D4D << 1) ^
      (bPinky << 2) ^
      (bCrease << 3) ^
      bBpm) >>>
      0) &
    31;

  return {
    bodyShape,
    crestDna,
    asymQuirk,
    face,
    limbDna,
    pattern,
    motion,
    archetype,
    hpGene,
    atkGene,
    spdGene,
    defGene,
    vitGene,
    poise,
    morphSeed,
  };
}

export function createCharacterFromHand(
  features: HandFeatures,
  bio: BioReadout
): PalmateCharacter {
  const genes = genesFromHandFeatures(features, bio);
  const code = generateMateId();
  const baseStats = statsFromGenes(genes);
  const archetype = ARCHETYPES[genes.archetype];
  const starters = getStarterMoves(archetype);

  return {
    id: `pm_${Date.now().toString(36)}_${(features.seed & 0xffff).toString(16)}`,
    name: deriveNameFromGenes(genes),
    code,
    archetype,
    bodyStyle: BODY_STYLES[genes.bodyShape],
    motionStyle: MOTION_STYLES[genes.motion],
    genes,
    baseStats,
    bonusStats: { hp: 0, atk: 0, spd: 0, def: 0 },
    traits: deriveTraitsFromGenes(genes),
    bio,
    palmSigil: features.palmSigil,
    unlockedMoves: [...starters],
    equippedMoves: [...starters],
    level: 1,
    exp: 0,
    statPoints: 0,
    mood: 3,
    wins: 0,
    losses: 0,
    gamesPlayed: 0,
    palmPreview: features.palmPreview,
    createdAt: Date.now(),
  };
}

export function createRivalFromHand(features: HandFeatures, bio: BioReadout): RivalRecord {
  const genes = genesFromHandFeatures(features, bio);
  const code = generateMateId();
  const archetype = ARCHETYPES[genes.archetype];
  return {
    id: `rv_${Date.now().toString(36)}_${(features.seed & 0xffff).toString(16)}`,
    name: deriveNameFromGenes(genes),
    code,
    archetype,
    bodyStyle: BODY_STYLES[genes.bodyShape],
    motionStyle: MOTION_STYLES[genes.motion],
    genes,
    stats: statsFromGenes(genes),
    traits: deriveTraitsFromGenes(genes),
    bio,
    palmSigil: features.palmSigil,
    equippedMoves: getRivalMoves(archetype, genes),
    palmPreview: features.palmPreview,
    scannedAt: Date.now(),
    source: 'scan',
  };
}

export function createStarterRivals(): RivalRecord[] {
  const presets: Array<{ name: string; genes: CharacterGenes }> = [
    {
      name: 'ノラテ',
      genes: {
        bodyShape: 6,
        crestDna: 5,
        asymQuirk: 1,
        face: 2,
        limbDna: 5,
        pattern: 1,
        motion: 2,
        archetype: 0,
        hpGene: 4,
        atkGene: 3,
        spdGene: 3,
        defGene: 4,
        vitGene: 4,
        poise: 1,
        morphSeed: 7,
      },
    },
    {
      name: 'カゲテ',
      genes: {
        bodyShape: 1,
        crestDna: 6,
        asymQuirk: 2,
        face: 6,
        limbDna: 3,
        pattern: 5,
        motion: 1,
        archetype: 1,
        hpGene: 3,
        atkGene: 5,
        spdGene: 5,
        defGene: 2,
        vitGene: 2,
        poise: 2,
        morphSeed: 19,
      },
    },
  ];

  return presets.map((p, i) => {
    const archetype = ARCHETYPES[p.genes.archetype];
    return {
      id: `stray_${i}`,
      name: p.name,
      code: `NPC-00${i + 1}`,
      archetype,
      bodyStyle: BODY_STYLES[p.genes.bodyShape],
      motionStyle: MOTION_STYLES[p.genes.motion],
      genes: p.genes,
      stats: statsFromGenes(p.genes),
      traits: deriveTraitsFromGenes(p.genes),
      bio: bioFromGenes(p.genes),
      equippedMoves: getRivalMoves(archetype, p.genes),
      scannedAt: 0,
      source: 'stray',
    };
  });
}

export function getArchetypeMultiplier(attacker: HandArchetype, defender: HandArchetype): number {
  if (
    (attacker === 'FIST' && defender === 'WAVE') ||
    (attacker === 'WAVE' && defender === 'BLADE') ||
    (attacker === 'BLADE' && defender === 'FIST')
  ) {
    return 1.2;
  }
  if (
    (defender === 'FIST' && attacker === 'WAVE') ||
    (defender === 'WAVE' && attacker === 'BLADE') ||
    (defender === 'BLADE' && attacker === 'FIST')
  ) {
    return 0.85;
  }
  if (attacker === 'CORE' && defender !== 'CORE') {
    return 1.05;
  }
  return 1.0;
}
