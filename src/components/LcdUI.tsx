import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import {
  LCD,
  LCD_BORDER,
  LCD_LAYOUT,
  LCD_SPACE,
  LCD_TYPE,
  MONO_FONT,
} from '../theme/lcd';

interface LcdHeaderProps {
  left: React.ReactNode;
  right?: React.ReactNode;
  overlay?: boolean;
}

/**
 * Fixed-height 34px retro LCD header bar with crisp 2px bottom rule.
 * Ensures screen-to-screen transitions never shift the top frame line.
 */
export const LcdHeader: React.FC<LcdHeaderProps> = ({
  left,
  right,
  overlay = false,
}) => (
  <View style={[styles.header, overlay && styles.overlayBg]}>
    <View style={styles.headerSide}>
      {typeof left === 'string' ? (
        <Text style={styles.headerText} numberOfLines={1}>
          {left}
        </Text>
      ) : (
        left
      )}
    </View>
    {right !== undefined ? (
      <View style={styles.headerSideRight}>
        {typeof right === 'string' ? (
          <Text style={styles.headerTag} numberOfLines={1}>
            {right}
          </Text>
        ) : (
          right
        )}
      </View>
    ) : null}
  </View>
);

interface LcdFooterProps {
  children: React.ReactNode;
  overlay?: boolean;
}

/**
 * Fixed-height 30px retro LCD footer bar with crisp 2px top rule.
 */
export const LcdFooter: React.FC<LcdFooterProps> = ({
  children,
  overlay = false,
}) => (
  <View style={[styles.footer, overlay && styles.overlayBg]}>
    {typeof children === 'string' ? (
      <Text style={styles.footerText} numberOfLines={1}>
        {children}
      </Text>
    ) : (
      children
    )}
  </View>
);

interface LcdBarProps {
  label?: string;
  value: number;
  max: number;
  segments?: number;
  height?: number;
  showValue?: boolean;
  style?: ViewStyle;
}

/**
 * Unified discrete dot-matrix segmented meter (HP, stats, VIT, STB, scan progress).
 */
export const LcdBar: React.FC<LcdBarProps> = ({
  label,
  value,
  max,
  segments = 12,
  height = 8,
  showValue = false,
  style,
}) => {
  const safeMax = Math.max(1, max);
  const ratio = Math.max(0, Math.min(1, value / safeMax));
  const filled = value <= 0 ? 0 : Math.max(1, Math.round(ratio * segments));

  return (
    <View style={[styles.barRow, style]}>
      {label ? <Text style={styles.barLabel}>{label}</Text> : null}
      <View style={styles.barTrack}>
        {Array.from({ length: segments }).map((_, i) => (
          <View
            key={i}
            style={[
              styles.barSeg,
              { height },
              i < filled ? styles.barSegOn : styles.barSegOff,
            ]}
          />
        ))}
      </View>
      {showValue ? (
        <Text style={styles.barNum}>{String(Math.round(value)).padStart(2, '0')}</Text>
      ) : null}
    </View>
  );
};

interface LcdTimingBarProps {
  slots: number;
  activeIndex: number;
  zoneStart: number;
  zoneEnd: number;
  centerIndex?: number;
  onPressIn?: () => void;
}

/**
 * Shared retro reflex/CRIT bar used identically by BattleScreen and TimingSlashGame.
 */
export const LcdTimingBar: React.FC<LcdTimingBarProps> = ({
  slots,
  activeIndex,
  zoneStart,
  zoneEnd,
  centerIndex,
  onPressIn,
}) => (
  <Pressable style={styles.timingWrap} onPressIn={onPressIn}>
    {Array.from({ length: slots }).map((_, i) => {
      const inZone = i >= zoneStart && i <= zoneEnd;
      const isCenter = centerIndex !== undefined && i === centerIndex;
      const isActive = i === activeIndex;
      return (
        <View
          key={i}
          style={[
            styles.timingSlot,
            inZone && styles.timingSlotZone,
            isCenter && styles.timingSlotCenter,
            isActive && styles.timingSlotActive,
          ]}
        />
      );
    })}
  </Pressable>
);

interface LcdSegmentedTabsProps<T extends string> {
  items: Array<{ key: T; label: string }>;
  activeKey: T;
  onSelect: (key: T) => void;
}

/**
 * 2px-bordered retro LCD tab switcher with crisp ink-inverted active state.
 */
export function LcdSegmentedTabs<T extends string>({
  items,
  activeKey,
  onSelect,
}: LcdSegmentedTabsProps<T>) {
  return (
    <View style={styles.tabs}>
      {items.map((item) => {
        const active = item.key === activeKey;
        return (
          <Pressable
            key={item.key}
            style={[styles.tabBtn, active && styles.tabBtnActive]}
            onPress={() => onSelect(item.key)}
          >
            <Text style={[styles.tabText, active && styles.textInverted]}>
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

interface LcdActionButtonProps {
  label: string;
  inverted?: boolean;
  onPress: () => void;
  style?: ViewStyle;
}

export const LcdActionButton: React.FC<LcdActionButtonProps> = ({
  label,
  inverted = false,
  onPress,
  style,
}) => (
  <Pressable
    style={[styles.actionBtn, inverted && styles.actionBtnInverted, style]}
    onPress={onPress}
  >
    <Text style={[styles.actionBtnText, inverted && styles.textInverted]}>
      {label}
    </Text>
  </Pressable>
);

interface LcdChipProps {
  label: string;
  active?: boolean;
  onPress?: () => void;
}

export const LcdChip: React.FC<LcdChipProps> = ({
  label,
  active = false,
  onPress,
}) => {
  if (onPress) {
    return (
      <Pressable
        style={[styles.chip, active && styles.chipActive]}
        onPress={onPress}
      >
        <Text style={[styles.chipText, active && styles.textInverted]}>
          {label}
        </Text>
      </Pressable>
    );
  }
  return (
    <View style={[styles.chip, active && styles.chipActive]}>
      <Text style={[styles.chipText, active && styles.textInverted]}>
        {label}
      </Text>
    </View>
  );
};

/**
 * Tiny crisp retro corner-frame box for sprites, palm maps, and oscilloscope cards.
 */
export const LcdBox: React.FC<{
  children: React.ReactNode;
  style?: ViewStyle;
}> = ({ children, style }) => (
  <View style={[styles.box, style]}>{children}</View>
);

const styles = StyleSheet.create({
  header: {
    height: LCD_LAYOUT.headerH,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: LCD_SPACE.md,
    borderBottomWidth: LCD_BORDER,
    borderBottomColor: LCD.screenInk,
  },
  overlayBg: {
    backgroundColor: LCD.screenOverlay,
  },
  headerSide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: LCD_SPACE.sm,
    flexShrink: 1,
  },
  headerSideRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: LCD_SPACE.sm,
  },
  headerText: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.md,
    fontWeight: '700',
    letterSpacing: 1.5,
    color: LCD.screenInk,
  },
  headerTag: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.sm,
    fontWeight: '700',
    letterSpacing: 1.5,
    color: LCD.screenInk,
  },
  footer: {
    height: LCD_LAYOUT.footerH,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: LCD_SPACE.md,
    borderTopWidth: LCD_BORDER,
    borderTopColor: LCD.screenInk,
  },
  footerText: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.sm,
    fontWeight: '700',
    letterSpacing: 1.2,
    color: LCD.screenInk,
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: LCD_SPACE.sm,
  },
  barLabel: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.sm,
    fontWeight: '700',
    width: 28,
    color: LCD.screenInk,
  },
  barTrack: {
    flex: 1,
    flexDirection: 'row',
    gap: 2,
  },
  barSeg: {
    flex: 1,
  },
  barSegOn: {
    backgroundColor: LCD.screenInk,
  },
  barSegOff: {
    backgroundColor: LCD.screenGhost,
  },
  barNum: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.sm,
    fontWeight: '700',
    width: 24,
    textAlign: 'right',
    color: LCD.screenInk,
  },
  timingWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    gap: 2,
  },
  timingSlot: {
    flex: 1,
    height: 22,
    backgroundColor: LCD.screenGhost,
  },
  timingSlotZone: {
    borderWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    backgroundColor: LCD.screenBg,
  },
  timingSlotCenter: {
    backgroundColor: LCD.screenMid,
  },
  timingSlotActive: {
    backgroundColor: LCD.screenInk,
  },
  tabs: {
    flexDirection: 'row',
    borderWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBtnActive: {
    backgroundColor: LCD.screenInk,
  },
  tabText: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.sm,
    fontWeight: '700',
    letterSpacing: 1.2,
    color: LCD.screenInk,
  },
  actionBtn: {
    borderWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    paddingHorizontal: LCD_SPACE.lg,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnInverted: {
    backgroundColor: LCD.screenInk,
  },
  actionBtnText: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.sm,
    fontWeight: '700',
    letterSpacing: 1.5,
    color: LCD.screenInk,
  },
  chip: {
    borderWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    paddingHorizontal: LCD_SPACE.sm,
    paddingVertical: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: {
    backgroundColor: LCD.screenInk,
  },
  chipText: {
    fontFamily: MONO_FONT,
    fontSize: LCD_TYPE.xs,
    fontWeight: '700',
    letterSpacing: 1,
    color: LCD.screenInk,
  },
  box: {
    borderWidth: LCD_BORDER,
    borderColor: LCD.screenInk,
    padding: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textInverted: {
    color: LCD.screenBg,
  },
});
