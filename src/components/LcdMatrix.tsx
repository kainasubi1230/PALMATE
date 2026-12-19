import React from 'react';
import Svg, { Rect } from 'react-native-svg';
import type { PixelGrid } from '../engine/spriteRenderer';
import { LCD } from '../theme/lcd';

interface LcdMatrixProps {
  grid: PixelGrid;
  pixelSize?: number;
  gap?: number;
  showGhostGrid?: boolean;
  flipX?: boolean;
  inkColor?: string;
  midColor?: string;
  ghostColor?: string;
}

/**
 * Renders any 2D pixel matrix (8x8 icons, 16x16 sprites, 16x16 palm scans)
 * as authentic separated dot-matrix LCD segments.
 */
export const LcdMatrix: React.FC<LcdMatrixProps> = React.memo(
  ({
    grid,
    pixelSize = 8,
    gap = 1,
    showGhostGrid = false,
    flipX = false,
    inkColor = LCD.screenInk,
    midColor = LCD.screenMid,
    ghostColor = LCD.screenGhost,
  }) => {
    const rows = grid.length;
    const cols = rows > 0 ? grid[0].length : 0;
    const step = pixelSize + gap;
    const width = cols * step - gap;
    const height = rows * step - gap;

    const rects: React.ReactElement[] = [];

    for (let y = 0; y < rows; y++) {
      const row = grid[y];
      for (let x = 0; x < cols; x++) {
        const val = row[flipX ? cols - 1 - x : x];
        if (val === 0 && !showGhostGrid) continue;
        const fill = val === 2 ? inkColor : val === 1 ? midColor : ghostColor;
        rects.push(
          <Rect
            key={`${x}_${y}`}
            x={x * step}
            y={y * step}
            width={pixelSize}
            height={pixelSize}
            fill={fill}
          />
        );
      }
    }

    return (
      <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        {rects}
      </Svg>
    );
  }
);

