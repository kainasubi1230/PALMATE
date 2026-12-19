declare module 'jpeg-js' {
  export interface DecodeOptions {
    useTArray?: boolean;
    colorTransform?: boolean;
    formatAsRGBA?: boolean;
    tolerantDecoding?: boolean;
    maxResolutionInMP?: number;
    maxMemoryUsageInMB?: number;
  }

  export interface RawImageData {
    width: number;
    height: number;
    data: Uint8Array;
  }

  export function decode(jpegData: Uint8Array | ArrayBuffer, opts?: DecodeOptions): RawImageData;
}

