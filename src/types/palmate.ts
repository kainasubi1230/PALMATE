export type HandArchetype = 'FIST' | 'BLADE' | 'WAVE' | 'CORE';

export type BodyStyle =
  | 'SLIM'
  | 'PLUMP'
  | 'WINGED'
  | 'HORNED'
  | 'TAILED'
  | 'FLOAT'
  | 'STURDY'
  | 'QUIRK';

export type MotionStyle = 'BOUNCE' | 'FLOAT' | 'STOMP' | 'QUIRK';

export type SpritePose = 'idle1' | 'idle2' | 'happy' | 'attack' | 'hit';

export type ScanQualityHint = 'OK' | 'LOW_CONTRAST' | 'TOO_SMALL' | 'TOO_CLOSE';

export type MoveKind = 'ATK' | 'BUFF' | 'DEBUFF' | 'HEAL';
export type StatKey = 'atk' | 'def' | 'spd';
export type MinigameId =
  | 'CATCH'
  | 'STOP'
  | 'BEAT'
  | 'JUMP'
  | 'MEMO'
  | 'RUSH'
  | 'GUARD';

export interface MoveDef {
  id: string;
  /** Retro katakana short name */
  name: string;
  type: HandArchetype;
  kind: MoveKind;
  /** Base attack power (0 for pure status/heal) */
  power: number;
  /** Accuracy percentage (70..100) */
  accuracy: number;
  /** Max PP per battle */
  pp: number;
  /** Optional stat buff/debuff target & delta (+1/+2 or -1/-2) */
  statEffect?: {
    target: 'self' | 'enemy';
    stat: StatKey;
    delta: number;
    chance?: number; // 0..1 (default 1)
  };
  /** Optional heal fraction of max HP (0..1) */
  healRatio?: number;
  /** Special scaling flag: BPM-powered pulse move */
  scalesWithBpm?: boolean;
  /** Guaranteed hit */
  neverMiss?: boolean;
  /** Turn priority (+1 strikes first regardless of SPD) */
  priority?: number;
  /** Boosted critical-hit ratio */
  highCrit?: boolean;
  /** Fraction of dealt damage restored to attacker (0..1) */
  drainRatio?: number;
  /** Fraction of dealt damage taken as recoil (0..1) */
  recoilRatio?: number;
  /** Multi-hit range [minHits, maxHits], e.g. [2, 3] */
  hits?: [number, number];
  /** Drop source pool */
  source: 'STARTER' | MinigameId;
  /** Minimum minigame score required to roll this move */
  minScore: number;
  /** Compact symbol-first spec fallback */
  desc: string;
}

/** Single 3D MediaPipe hand landmark in normalized cropped-hand image coords (0..1). */
export interface HandLandmark {
  x: number;
  y: number;
  z: number;
}

export interface HandFeatures {
  /** Height / Width ratio of hand-only mask after wrist trim (0.65 - 1.85) */
  aspectRatio: number;
  /** Ratio of hand foreground area to bounding box (0.25 - 0.90) */
  solidity: number;
  /** Finger spread / separation index from upper radial profile (0 - 1) */
  fingerSpread: number;
  /** Finger reach relative to inscribed palm radius (0 - 1) */
  fingerLength: number;
  /** Left-right silhouette asymmetry / tilt quirk (0 - 1) */
  asymmetry: number;
  /** Dominant lean direction: -1 left, 0 balanced, +1 right */
  tiltSign: -1 | 0 | 1;
  /** Side thumb protrusion strength (0 - 1) */
  thumbProtrusion: number;
  /** Left-right silhouette symmetry (0 - 1, inverse of asymmetry) */
  symmetry: number;
  /** Palm crease density inside eroded inner palm circle (0 - 1) */
  lineDensity: number;
  /** Dominant palm line orientation: -1 vertical(fate) .. +1 horizontal(heart/head) */
  lineOrientation: number;
  /** Upper palm vs lower palm crease balance: 0 lower(life) .. 1 upper(heart) */
  heartVsLife: number;
  /** Diagonal slant of central palm lines (-1..+1) */
  headLineSlope: number;
  /** Crease valley depth / contrast strength (0 - 1) */
  ridgeContrast: number;
  /** Number of skeleton branch points in the thinned palm-line graph */
  branchPoints: number;
  /** Number of major connected palm lines (skeleton components >= 8px) */
  majorLines: number;
  /** Longest single palm line length relative to palm size (0 - 1) */
  lineLength: number;
  /** Palm skin perfusion redness proxy from learned Cr chroma (0 - 1) */
  palmRedness: number;
  /** 8x6 thinned palm-line skeleton imprint stamped onto the character's body */
  palmSigil: number[][];
  /** Overall hand cutout confidence (0 - 1) */
  confidence: number;
  /** True when 21-point neural hand landmarks drove the cutout */
  landmarkLocked: boolean;
  /** Per-finger normalized lengths [thumb, index, middle, ring, pinky] (0..1) */
  fingerLengths: [number, number, number, number, number];
  /** Per-gap normalized splay angles [thumb-idx, idx-mid, mid-ring, ring-pinky] (0..1) */
  fingerSplays: [number, number, number, number];
  /** Human-readable minimal capture quality verdict */
  qualityHint: ScanQualityHint;
  /** Deterministic 32-bit seed from quantized hand features */
  seed: number;
  /** 32x32 3-tone LCD preview: 0=bg, 1=hand fill, 2=clean contour & palm lines */
  palmPreview: number[][];
}

export interface CharacterGenes {
  /** Continuous metaball head-vs-torso & body aspect DNA (0..7) */
  bodyShape: number;   // 0..7 (width/height & lobe ratio from palm aspect + solidity)
  /** Continuous ear/horn/crest length & curve from index/middle/ring fingers (0..7) */
  crestDna: number;    // 0..7
  /** Continuous left-right asymmetry & ear-flop / tilt from 2D:4D & hand lean (0..3) */
  asymQuirk: number;   // 0..3
  /** Continuous parametric eye & mouth expression DNA (0..7) */
  face: number;        // 0..7
  /** Continuous side wing/arm/tail Bezier curve DNA from thumb & pinky (0..7) */
  limbDna: number;     // 0..7
  /** Procedural texture/dither/belly/aura DNA from Frangi palm lines (0..7) */
  pattern: number;     // 0..7
  /** Personality motion style (0..3: BOUNCE / FLOAT / STOMP / QUIRK) */
  motion: number;      // 0..3
  /** Combat archetype (0..3: FIST / BLADE / WAVE / CORE) */
  archetype: number;   // 0..3
  hpGene: number;      // 0..7
  atkGene: number;     // 0..7
  spdGene: number;     // 0..7
  defGene: number;     // 0..7
  vitGene: number;     // 0..7 (rPPG vitality / 生命力)
  poise: number;       // 0..3 (IMU stance: 0 = rock steady .. 3 = restless)
  /** 12-bit continuous silhouette variation seed (0..4095) from exact 5-finger geometry */
  morphSeed: number;
}

/** Biometric readout captured during the scan (rPPG + IMU). */
export interface BioReadout {
  bpm: number;
  vitality: number;
  steadiness: number;
  tremorHz: number;
  /** True when the pulse was optically measured; false = estimated */
  opticalLock: boolean;
  /** 32-point normalized pulse waveform (-1..1) */
  pulseWave: number[];
}

export interface PalmateStats {
  hp: number;
  atk: number;
  spd: number;
  def: number;
}

export interface MinigameReward {
  move: MoveDef | null;
  expGained: number;
  leveledUp: boolean;
  newLevel: number;
}

/** Scale/rotation-invariant biometric signature used for Hand Login matching. */
export interface HandSignature {
  /** Schema version for forward compatibility */
  v: 1;
  /** 16D skeletal bone-ratio vector from 21 MediaPipe landmarks (empty if fallback) */
  vec: number[];
  /** Left/right orientation sign from palm cross product (-1 | 0 | 1) */
  handedness: -1 | 0 | 1;
  /** 6D silhouette/crease fallback features from HandFeatures */
  fallback: number[];
  /** Number of confirmed scans blended via EMA */
  samples: number;
}

export interface PalmateCharacter {
  id: string;
  name: string;
  code: string;
  archetype: HandArchetype;
  bodyStyle: BodyStyle;
  motionStyle: MotionStyle;
  genes: CharacterGenes;
  baseStats: PalmateStats;
  bonusStats: PalmateStats;
  traits: [string, string, string];
  bio: BioReadout;
  palmSigil?: number[][];
  handSignature?: HandSignature;
  unlockedMoves: string[];
  equippedMoves: string[];
  level: number;       // 1..10
  exp: number;         // current EXP within level
  statPoints: number;  // unspent points allocatable to ATK / SPD / DEF
  mood: number;        // 1..3
  wins: number;
  losses: number;
  gamesPlayed: number;
  palmPreview?: number[][];
  createdAt: number;
}

export interface RivalRecord {
  id: string;
  name: string;
  code: string;
  archetype: HandArchetype;
  bodyStyle: BodyStyle;
  motionStyle: MotionStyle;
  genes: CharacterGenes;
  stats: PalmateStats;
  traits: [string, string, string];
  bio: BioReadout;
  palmSigil?: number[][];
  equippedMoves?: string[];
  palmPreview?: number[][];
  scannedAt: number;
  source: 'scan' | 'code' | 'stray' | 'db';
}

export type AppScreen =
  | 'TITLE'
  | 'HOME'
  | 'SCAN_SELF'
  | 'SCAN_RIVAL'
  | 'SCAN_FRIEND'
  | 'FRIEND_ZOO'
  | 'VS_MENU'
  | 'BATTLE'
  | 'MINIGAME_MENU'
  | 'GAME_CATCH'
  | 'GAME_TIMING'
  | 'GAME_BEAT'
  | 'GAME_JUMP'
  | 'GAME_MEMO'
  | 'GAME_RUSH'
  | 'GAME_GUARD'
  | 'INFO';
