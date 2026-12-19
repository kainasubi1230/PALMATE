import React from 'react';
import Svg, { Rect } from 'react-native-svg';
import { LCD } from '../theme/lcd';

interface PulseScopeProps {
  /** Normalized waveform samples (-1 .. +1), typically 24-32 points */
  values: number[];
  width?: number;
  height?: number;
  rows?: number;
}

/**
 * Monochrome dot-matrix oscilloscope strip for displaying live/captured rPPG pulse waves.
 */
export const PulseScope: React.FC<PulseScopeProps> = React.memo(
  ({ values, width = 224, height = 38, rows = 9 }) => {
    const cols = Math.max(16, values.length);
    const cellW = width / cols;
    const cellH = height / rows;
    const midRow = Math.floor(rows / 2);

    const rects: React.ReactElement[] = [];

    // Faint baseline dotted grid
    for (let c = 0; c < cols; c++) {
      rects.push(
        <Rect
          key={`g_${c}`}
          x={c * cellW + 0.5}
          y={midRow * cellH + 0.5}
          width={Math.max(1, cellW - 1.5)}
          height={Math.max(1, cellH - 1.5)}
          fill={LCD.screenGhost}
        />
      );
    }

    // Lit waveform pixels + vertical connector dots for crisp ECG look
    let prevRow = midRow;
    for (let c = 0; c < cols; c++) {
      const v = Math.max(-1, Math.min(1, values[c] ?? 0));
      const r = Math.max(0, Math.min(rows - 1, Math.round(midRow - v * midRow)));

      const rMin = c === 0 ? r : Math.min(prevRow, r);
      const rMax = c === 0 ? r : Math.max(prevRow, r);
      for (let ry = rMin; ry <= rMax; ry++) {
        rects.push(
          <Rect
            key={`p_${c}_${ry}`}
            x={c * cellW + 0.5}
            y={ry * cellH + 0.5}
            width={Math.max(1.5, cellW - 1.2)}
            height={Math.max(1.5, cellH - 1.2)}
            fill={ry === r ? LCD.screenInk : LCD.screenMid}
          />
        );
      }
      prevRow = r;
    }

    return (
      <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        {rects}
      </Svg>
    );
  }
);
