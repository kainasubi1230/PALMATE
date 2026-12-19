import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LcdMatrix } from '../components/LcdMatrix';
import { LcdFooter, LcdHeader } from '../components/LcdUI';
import type { DeckControls } from '../components/HandheldShell';
import type { PixelGrid } from '../engine/spriteRenderer';
import { LCD, LCD_SPACE, LCD_TYPE, MONO_FONT } from '../theme/lcd';

interface TitleScreenProps {
  onStart: () => void;
  onControlsChange: (controls: DeckControls) => void;
}

function parseGrid(rows: string[]): PixelGrid {
  return rows.map((row) =>
    row.split('').map((ch) => (ch === '#' ? 2 : ch === '+' ? 1 : 0))
  );
}

const PALM_FRAME_A = parseGrid([
  '......##........',
  '....#.##.#......',
  '....#.##.#..#...',
  '....#.##.#..#...',
  '.#..#.##.#..#...',
  '.##.#.##.#.##...',
  '..#.########....',
  '..##........#...',
  '...#..++++..#...',
  '...#.#....#.#...',
  '...#..+##...#...',
  '....#..+#..#....',
  '....#..+...#....',
  '.....#....#.....',
  '.....######.....',
  '................',
]);

const PALM_FRAME_B = parseGrid([
  '......##........',
  '....#.##.#......',
  '....#.##.#..#...',
  '....#.##.#..#...',
  '.#..#.##.#..#...',
  '.##.#.##.#.##...',
  '..#.########....',
  '..##........#...',
  '...#..####..#...',
  '...#+......+#...',
  '...#..+##+..#...',
  '....#..##..#....',
  '....#..#...#....',
  '.....#....#.....',
  '.....######.....',
  '................',
]);

export const TitleScreen: React.FC<TitleScreenProps> = ({
  onStart,
  onControlsChange,
}) => {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setTick((t) => (t + 1) % 2), 620);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    onControlsChange({
      leftLabel: '',
      centerLabel: 'START',
      rightLabel: '',
      onCenter: onStart,
    });
  }, [onControlsChange, onStart]);

  return (
    <Pressable style={styles.root} onPress={onStart}>
      <LcdHeader left="PALMATE" right="VER 1.0" />

      <View style={styles.center}>
        <Text style={styles.logo}>PALMATE</Text>
        <View style={styles.palmBox}>
          <LcdMatrix
            grid={tick === 0 ? PALM_FRAME_A : PALM_FRAME_B}
            pixelSize={7.5}
            gap={1}
          />
        </View>
        <Text style={styles.tagline}>PALM → MATE</Text>
      </View>

      <LcdFooter>
        <Text style={[styles.startText, tick === 1 && styles.startTextDim]}>
          ▶ PRESS START
        </Text>
      </LcdFooter>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'space-between',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: LCD_SPACE.lg,
    paddingHorizontal: LCD_SPACE.md,
  },
  logo: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xl,
    fontWeight: '700',
    letterSpacing: 5,
    color: LCD.screenInk,
  },
  palmBox: {
    padding: LCD_SPACE.xs,
  },
  tagline: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.sm,
    fontWeight: '700',
    letterSpacing: 2,
    color: LCD.screenInk,
  },
  startText: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.sm,
    fontWeight: '700',
    letterSpacing: 2,
    color: LCD.screenInk,
  },
  startTextDim: {
    color: LCD.screenMid,
  },
});
