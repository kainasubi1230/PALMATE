import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import jpeg from 'jpeg-js';
import type { HandFeatures } from '../types/palmate';
import {
  analyzeHandRgba,
  base64ToUint8Array,
  type AnalyzeOptions,
} from './handPixelCore';

export { analyzeHandRgba, base64ToUint8Array, type AnalyzeOptions };

const ANALYSIS_SIZE = 128;

export interface DecodedHandBuffer {
  rgba: Uint8Array;
  width: number;
  height: number;
}

/**
 * Crops the central hand-reticle square of a captured photo, mirrors front-camera
 * captures so PALM MAP matches the viewfinder, and decodes to a 128x128 RGBA buffer.
 */
export async function decodeHandImageUri(
  uri: string,
  options?: {
    sourceWidth?: number;
    sourceHeight?: number;
    mirrorHorizontal?: boolean;
  }
): Promise<DecodedHandBuffer> {
  const ctx = ImageManipulator.manipulate(uri);
  const sw = options?.sourceWidth;
  const sh = options?.sourceHeight;

  // Crop strictly around the central square reticle region (~76% of shortest edge)
  if (sw && sh && sw > ANALYSIS_SIZE && sh > ANALYSIS_SIZE) {
    const side = Math.floor(Math.min(sw, sh) * 0.76);
    const originX = Math.max(0, Math.floor((sw - side) / 2));
    const originY = Math.max(0, Math.floor((sh - side) / 2));
    ctx.crop({ originX, originY, width: side, height: side });
  }

  if (options?.mirrorHorizontal) {
    ctx.flip('horizontal');
  }

  ctx.resize({ width: ANALYSIS_SIZE, height: ANALYSIS_SIZE });
  const rendered = await ctx.renderAsync();
  const saved = await rendered.saveAsync({
    format: SaveFormat.JPEG,
    compress: 0.94,
    base64: true,
  });

  if (!saved.base64) {
    throw new Error('Failed to extract image bytes for hand analysis');
  }

  const jpegBytes = base64ToUint8Array(saved.base64);
  const decoded = jpeg.decode(jpegBytes, { useTArray: true, formatAsRGBA: true });
  return {
    rgba: decoded.data,
    width: decoded.width,
    height: decoded.height,
  };
}

/**
 * Decodes an already-cropped 128x128 base64 JPEG (e.g. from the live WebView rPPG sensor)
 * directly into an RGBA buffer with zero file I/O.
 */
export function decodeHandBase64Jpeg(base64: string): DecodedHandBuffer {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64;
  const jpegBytes = base64ToUint8Array(clean);
  const decoded = jpeg.decode(jpegBytes, { useTArray: true, formatAsRGBA: true });
  return {
    rgba: decoded.data,
    width: decoded.width,
    height: decoded.height,
  };
}

/**
 * Convenience helper: decode + analyze in one call.
 */
export async function analyzeHandImageUri(
  uri: string,
  options?: {
    sourceWidth?: number;
    sourceHeight?: number;
    mirrorHorizontal?: boolean;
    sensitivity?: -1 | 0 | 1;
  }
): Promise<{ features: HandFeatures; buffer: DecodedHandBuffer }> {
  const buffer = await decodeHandImageUri(uri, options);
  const features = analyzeHandRgba(buffer.rgba, buffer.width, buffer.height, {
    sensitivity: options?.sensitivity ?? 0,
  });
  return { features, buffer };
}
