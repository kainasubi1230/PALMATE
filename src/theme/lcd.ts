/**
 * Authentic monochrome reflective LCD + matte handheld shell palette & tokens.
 * Deliberately avoids neon/AI gradients, rounded cards, shadows, and clutter.
 */
export const LCD = {
  // Handheld outer casing (warm off-white / matte stone resin)
  shellBg: '#D9D7CB',
  shellShadow: '#BDBAA9',
  shellHighlight: '#EAE8DF',
  shellInk: '#3E4137',
  shellMuted: '#787A6F',

  // Recessed screen bezel
  bezelOuter: '#7F8376',
  bezelInner: '#2B3025',

  // Monochrome reflective dot-matrix LCD panel
  screenBg: '#C4CEB0',
  screenGhost: '#B7C2A2', // unlit LCD pixel dot
  screenMid: '#6D7A5B',   // subtle halftone / secondary ink
  screenInk: '#1C2416',   // active dark LCD pixel

  // Translucent LCD strip over live camera viewfinder
  screenOverlay: 'rgba(196, 206, 176, 0.90)',
  screenTint: 'rgba(196, 206, 176, 0.34)',

  // Tactile hardware buttons
  buttonBg: '#41453B',
  buttonPressed: '#292C25',
  buttonRing: '#ACA999',
  buttonText: '#EAE8DF',

  // Tiny hardware status LED
  ledIdle: '#959C86',
  ledActive: '#475639',
} as const;

export const MONO_FONT = 'monospace';

/** Strict 5-step retro LCD typography scale */
export const LCD_TYPE = {
  xs: 10,
  sm: 11,
  md: 13,
  lg: 17,
  xl: 20,
} as const;

/** Strict spacing & border tokens */
export const LCD_SPACE = {
  xs: 4,
  sm: 8,
  md: 10,
  lg: 14,
} as const;

export const LCD_BORDER = 2;

/** Fixed LCD chrome dimensions so borders never jump between screens */
export const LCD_LAYOUT = {
  headerH: 34,
  footerH: 30,
  dockH: 52,
} as const;

/** Consistent 24x24 sprite pixel scales */
export const SPRITE_PX = {
  mini: 1.6,
  card: 4.2,
  battle: 4.8,
  hero: 6.2,
} as const;
