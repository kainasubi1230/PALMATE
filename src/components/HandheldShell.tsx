import React, { useEffect, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import {
  isSoundMuted,
  playSfx,
  subscribeSoundMute,
  toggleSoundMuted,
} from '../engine/soundEngine';
import { LCD, MONO_FONT } from '../theme/lcd';

export interface DeckControls {
  leftLabel?: string;
  centerLabel?: string;
  rightLabel?: string;
  onLeft?: () => void;
  onCenter?: () => void;
  onRight?: () => void;
  leftDisabled?: boolean;
  centerDisabled?: boolean;
  rightDisabled?: boolean;
  /** Fire on press-in for snappy arcade controls */
  instantTrigger?: boolean;
}

interface HandheldShellProps {
  ledActive?: boolean;
  statusTag?: string;
  controls: DeckControls;
  children: React.ReactNode;
}

function fireHaptic(heavy = false) {
  Haptics.impactAsync(
    heavy ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light
  ).catch(() => {});
}

export const HandheldShell: React.FC<HandheldShellProps> = ({
  ledActive = false,
  statusTag,
  controls,
  children,
}) => {
  const [muted, setMuted] = useState(isSoundMuted());

  useEffect(() => subscribeSoundMute(setMuted), []);

  const makeHandler = (
    fn?: () => void,
    heavy = false,
    sfx: 'btn' | 'confirm' | 'back' = 'btn'
  ) => {
    if (!fn) return undefined;
    return (_e: GestureResponderEvent) => {
      fireHaptic(heavy);
      if (!controls.instantTrigger) {
        playSfx(sfx);
      }
      fn();
    };
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.shell}>
        {/* Top Hardware Header */}
        <View style={styles.topStrip}>
          <View style={styles.brandRow}>
            <View
              style={[
                styles.led,
                { backgroundColor: ledActive ? LCD.ledActive : LCD.ledIdle },
              ]}
            />
            <Text style={styles.brandText}>PALMATE</Text>
          </View>

          <View style={styles.topRight}>
            {statusTag ? <Text style={styles.statusTag}>{statusTag}</Text> : null}
            <Pressable
              style={styles.soundToggle}
              onPress={() => {
                fireHaptic(false);
                toggleSoundMuted();
              }}
              hitSlop={8}
            >
              <Text style={[styles.soundIcon, muted && styles.soundIconMuted]}>
                {muted ? '✕♪' : '♪'}
              </Text>
              <View style={styles.speakerGrill}>
                {[0, 1, 2, 3].map((i) => (
                  <View
                    key={i}
                    style={[styles.speakerDot, !muted && styles.speakerDotOn]}
                  />
                ))}
              </View>
            </Pressable>
          </View>
        </View>

        {/* Recessed LCD Bezel */}
        <View style={styles.bezelOuter}>
          <View style={styles.bezelInner}>
            <View style={styles.lcdScreen}>{children}</View>
          </View>
        </View>

        {/* Tactile 3-Button Deck */}
        <View style={styles.deck}>
          <HardwareButton
            keyChar="A"
            label={controls.leftLabel ?? ''}
            disabled={!controls.onLeft || controls.leftDisabled}
            instant={controls.instantTrigger}
            onTrigger={makeHandler(controls.onLeft, false, 'btn')}
          />
          <HardwareButton
            keyChar="B"
            label={controls.centerLabel ?? ''}
            primary
            disabled={!controls.onCenter || controls.centerDisabled}
            instant={controls.instantTrigger}
            onTrigger={makeHandler(controls.onCenter, true, 'confirm')}
          />
          <HardwareButton
            keyChar="C"
            label={controls.rightLabel ?? ''}
            disabled={!controls.onRight || controls.rightDisabled}
            instant={controls.instantTrigger}
            onTrigger={makeHandler(
              controls.onRight,
              false,
              controls.rightLabel === 'BACK' ||
                controls.rightLabel === 'EXIT' ||
                controls.rightLabel === 'RUN'
                ? 'back'
                : 'btn'
            )}
          />
        </View>
      </View>
    </SafeAreaView>
  );
};

interface HardwareButtonProps {
  keyChar: string;
  label: string;
  primary?: boolean;
  disabled?: boolean;
  instant?: boolean;
  onTrigger?: (e: GestureResponderEvent) => void;
}

const HardwareButton: React.FC<HardwareButtonProps> = ({
  keyChar,
  label,
  primary = false,
  disabled = false,
  instant = false,
  onTrigger,
}) => {
  return (
    <View style={styles.btnCol}>
      <View style={[styles.btnRing, primary && styles.btnRingPrimary]}>
        <Pressable
          disabled={disabled}
          onPressIn={instant ? onTrigger : undefined}
          onPress={instant ? undefined : onTrigger}
          style={({ pressed }) => [
            styles.btnCap,
            primary && styles.btnCapPrimary,
            pressed && !disabled && styles.btnCapPressed,
            disabled && styles.btnCapDisabled,
          ]}
        >
          <Text style={[styles.btnKeyChar, disabled && styles.btnKeyCharDisabled]}>
            {keyChar}
          </Text>
        </Pressable>
      </View>
      <Text style={styles.btnSubLabel} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: LCD.shellBg,
  },
  shell: {
    flex: 1,
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 14,
    justifyContent: 'space-between',
    backgroundColor: LCD.shellBg,
  },
  topStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
    marginBottom: 8,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  led: {
    width: 7,
    height: 7,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: LCD.shellInk,
  },
  brandText: {
    fontFamily: MONO_FONT,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 3,
    color: LCD.shellInk,
  },
  topRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  statusTag: {
    fontFamily: MONO_FONT,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.5,
    color: LCD.shellMuted,
  },
  soundToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: LCD.shellShadow,
    borderRadius: 4,
  },
  soundIcon: {
    fontFamily: MONO_FONT,
    fontSize: 11,
    fontWeight: '700',
    color: LCD.shellInk,
  },
  soundIconMuted: {
    color: LCD.shellMuted,
  },
  speakerGrill: {
    flexDirection: 'row',
    gap: 4,
  },
  speakerDot: {
    width: 3.5,
    height: 3.5,
    borderRadius: 2,
    backgroundColor: LCD.shellShadow,
  },
  speakerDotOn: {
    backgroundColor: LCD.shellInk,
  },
  bezelOuter: {
    flex: 1,
    backgroundColor: LCD.bezelOuter,
    borderRadius: 14,
    padding: 10,
    borderWidth: 2,
    borderColor: LCD.shellShadow,
  },
  bezelInner: {
    flex: 1,
    backgroundColor: LCD.bezelInner,
    borderRadius: 6,
    padding: 4,
  },
  lcdScreen: {
    flex: 1,
    backgroundColor: LCD.screenBg,
    borderRadius: 3,
    overflow: 'hidden',
  },
  deck: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-around',
    paddingTop: 18,
    paddingBottom: 6,
    paddingHorizontal: 8,
  },
  btnCol: {
    alignItems: 'center',
    width: 96,
  },
  btnRing: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: LCD.buttonRing,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: LCD.shellShadow,
  },
  btnRingPrimary: {
    width: 72,
    height: 72,
    borderRadius: 36,
    marginBottom: 4,
  },
  btnCap: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: LCD.buttonBg,
    alignItems: 'center',
    justifyContent: 'center',
    borderTopWidth: 2,
    borderTopColor: '#5B6053',
    borderBottomWidth: 3,
    borderBottomColor: '#22251E',
  },
  btnCapPrimary: {
    width: 62,
    height: 62,
    borderRadius: 31,
  },
  btnCapPressed: {
    backgroundColor: LCD.buttonPressed,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    transform: [{ translateY: 1 }],
  },
  btnCapDisabled: {
    opacity: 0.35,
  },
  btnKeyChar: {
    fontFamily: MONO_FONT,
    fontSize: 16,
    fontWeight: '700',
    color: LCD.buttonText,
  },
  btnKeyCharDisabled: {
    opacity: 0.6,
  },
  btnSubLabel: {
    marginTop: 7,
    fontFamily: MONO_FONT,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    color: LCD.shellInk,
    height: 16,
  },
});

