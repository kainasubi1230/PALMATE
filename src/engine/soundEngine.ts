import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createAudioPlayer,
  setAudioModeAsync,
  type AudioPlayer,
} from 'expo-audio';

export type SfxName =
  | 'btn'
  | 'confirm'
  | 'back'
  | 'pet'
  | 'pulse'
  | 'scan'
  | 'birth'
  | 'hit'
  | 'super'
  | 'miss'
  | 'heal'
  | 'buff'
  | 'debuff'
  | 'coin'
  | 'jump'
  | 'get'
  | 'lose'
  | 'memo0'
  | 'memo1'
  | 'memo2';

const SFX_SOURCES: Record<SfxName, number> = {
  btn: require('../../assets/sfx/btn.wav'),
  confirm: require('../../assets/sfx/confirm.wav'),
  back: require('../../assets/sfx/back.wav'),
  pet: require('../../assets/sfx/pet.wav'),
  pulse: require('../../assets/sfx/pulse.wav'),
  scan: require('../../assets/sfx/scan.wav'),
  birth: require('../../assets/sfx/birth.wav'),
  hit: require('../../assets/sfx/hit.wav'),
  super: require('../../assets/sfx/super.wav'),
  miss: require('../../assets/sfx/miss.wav'),
  heal: require('../../assets/sfx/heal.wav'),
  buff: require('../../assets/sfx/buff.wav'),
  debuff: require('../../assets/sfx/debuff.wav'),
  coin: require('../../assets/sfx/coin.wav'),
  jump: require('../../assets/sfx/jump.wav'),
  get: require('../../assets/sfx/get.wav'),
  lose: require('../../assets/sfx/lose.wav'),
  memo0: require('../../assets/sfx/memo0.wav'),
  memo1: require('../../assets/sfx/memo1.wav'),
  memo2: require('../../assets/sfx/memo2.wav'),
};

const MUTE_KEY = 'palmate_sound_muted_v1';

let muted = false;
let initialized = false;
const players = new Map<SfxName, AudioPlayer>();
const listeners = new Set<(isMuted: boolean) => void>();

function notifyListeners() {
  for (const fn of listeners) fn(muted);
}

export function isSoundMuted(): boolean {
  return muted;
}

export function subscribeSoundMute(listener: (isMuted: boolean) => void): () => void {
  listeners.add(listener);
  listener(muted);
  return () => {
    listeners.delete(listener);
  };
}

export function setSoundMuted(next: boolean): void {
  muted = next;
  notifyListeners();
  AsyncStorage.setItem(MUTE_KEY, next ? '1' : '0').catch(() => {});
  if (!next) {
    playSfx('confirm');
  }
}

export function toggleSoundMuted(): boolean {
  setSoundMuted(!muted);
  return muted;
}

/**
 * Configures native audio session (works even when iOS silent switch is on)
 * and pre-warms frequently used SFX players for snappy handheld latency.
 */
export async function initSoundEngine(): Promise<void> {
  if (initialized) return;
  initialized = true;

  try {
    const saved = await AsyncStorage.getItem(MUTE_KEY);
    if (saved === '1') {
      muted = true;
      notifyListeners();
    }
  } catch {
    // Non-fatal
  }

  try {
    await setAudioModeAsync({
      playsInSilentMode: true,
      interruptionMode: 'mixWithOthers',
    });
  } catch {
    // Non-fatal on environments without audio session
  }

  // Pre-warm the core UI/action players so first button press has zero delay
  const prewarm: SfxName[] = ['btn', 'confirm', 'back', 'coin', 'hit', 'pet'];
  for (const name of prewarm) {
    getOrCreatePlayer(name);
  }
}

function getOrCreatePlayer(name: SfxName): AudioPlayer | null {
  let player = players.get(name);
  if (player) return player;
  try {
    player = createAudioPlayer(SFX_SOURCES[name]);
    player.volume = 0.85;
    players.set(name, player);
    return player;
  } catch {
    return null;
  }
}

/**
 * Fire-and-forget retro 8-bit sound effect playback.
 */
export function playSfx(name: SfxName): void {
  if (muted) return;
  const player = getOrCreatePlayer(name);
  if (!player) return;

  try {
    if (player.currentTime > 0 || player.playing) {
      player
        .seekTo(0)
        .then(() => {
          try {
            player.play();
          } catch {
            // Non-fatal
          }
        })
        .catch(() => {
          try {
            player.play();
          } catch {
            // Non-fatal
          }
        });
    } else {
      player.play();
    }
  } catch {
    // Non-fatal
  }
}
