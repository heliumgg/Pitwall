export type GraphicsQuality = "low" | "medium" | "high";

export interface QualitySettings {
  pixelRatio: number;
  shadowMap: number;
  /** Half-width of the shadow frustum, in metres, centred on the camera target. */
  shadowExtent: number;
  bloom: boolean;
  aa: "none" | "fxaa" | "smaa";
  trees: number;
  crowd: boolean;
}

export const QUALITY: Record<GraphicsQuality, QualitySettings> = {
  low: {
    pixelRatio: 1,
    shadowMap: 1024,
    shadowExtent: 48,
    bloom: false,
    aa: "none",
    trees: 36,
    crowd: false,
  },
  medium: {
    pixelRatio: 1.25,
    shadowMap: 2048,
    shadowExtent: 64,
    bloom: true,
    aa: "fxaa",
    trees: 80,
    crowd: true,
  },
  high: {
    pixelRatio: 1.5,
    shadowMap: 2048,
    shadowExtent: 84,
    bloom: true,
    aa: "smaa",
    trees: 140,
    crowd: true,
  },
};

export function isGraphicsQuality(value: string | null): value is GraphicsQuality {
  return value === "low" || value === "medium" || value === "high";
}
