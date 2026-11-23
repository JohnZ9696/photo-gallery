import type { Photo } from "../types";

export type PlacedPhoto = {
  id: string;
  version: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type WorldBounds = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
};

type Rect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

const BASE_AREA = 250 * 250; // ~62,500 px^2 per tile
const MIN_DIM = 145;
const MAX_DIM = 420;
const BASE_GAP = 14;

/** Deterministic FNV-1a 32-bit hash for a photo ID string. */
function hashString(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Returns the current version's display dimensions from variants (reflecting crops/rotations),
 * falling back to master dimensions if no variants are present.
 */
function getDisplayDimensions(photo: Photo): { width: number; height: number } {
  const bestVariant =
    photo.variants.find((v) => v.kind === "large") ??
    photo.variants.find((v) => v.kind === "medium") ??
    photo.variants[photo.variants.length - 1];

  if (bestVariant && bestVariant.width > 0 && bestVariant.height > 0) {
    return { width: bestVariant.width, height: bestVariant.height };
  }
  return { width: photo.width, height: photo.height };
}

/**
 * Computes a tile's dimensions preserving the photo's current display aspect ratio
 * so portrait photos render tall and landscape photos render wide.
 */
function computeTileSize(photo: Photo, rand: () => number): { width: number; height: number } {
  const dims = getDisplayDimensions(photo);
  const aspect = dims.width > 0 && dims.height > 0 ? dims.width / dims.height : 1;
  const scaleFactor = 0.86 + rand() * 0.3; // subtle organic size variation
  const targetArea = BASE_AREA * scaleFactor;

  let width = Math.sqrt(targetArea * aspect);
  let height = width / aspect;

  if (width > MAX_DIM) {
    width = MAX_DIM;
    height = width / aspect;
  }
  if (height > MAX_DIM) {
    height = MAX_DIM;
    width = height * aspect;
  }
  if (width < MIN_DIM) {
    width = MIN_DIM;
    height = width / aspect;
  }
  if (height < MIN_DIM) {
    height = MIN_DIM;
    width = height * aspect;
  }

  return {
    width: Math.round(width),
    height: Math.round(height),
  };
}

function rectsOverlap(a: Rect, b: Rect, gap: number): boolean {
  return (
    a.x < b.x + b.width + gap &&
    a.x + a.width + gap > b.x &&
    a.y < b.y + b.height + gap &&
    a.y + a.height + gap > b.y
  );
}

/**
 * Incrementally packs unique photos into a tight, non-overlapping 2D cluster around (0, 0).
 * Already-placed photos keep their exact positions when new pages arrive.
 */
export class IncrementalPhotoPacker {
  private placed: PlacedPhoto[] = [];
  private placedIds = new Set<string>();
  private bounds: WorldBounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

  reset() {
    this.placed = [];
    this.placedIds.clear();
    this.bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }

  addPhotos(photos: Photo[]): void {
    for (const photo of photos) {
      if (this.placedIds.has(photo.id)) continue;
      this.placeOne(photo);
    }
  }

  getPlaced(): PlacedPhoto[] {
    return this.placed;
  }

  getBounds(): WorldBounds {
    return this.bounds;
  }

  private placeOne(photo: Photo): void {
    const rand = mulberry32(hashString(photo.id));
    const { width, height } = computeTileSize(photo, rand);
    const gap = BASE_GAP + Math.round(rand() * 6); // 14..20px tight gap

    let chosenX = Math.round(-width / 2);
    let chosenY = Math.round(-height / 2);

    if (this.placed.length > 0) {
      let bestDistSq = Infinity;

      // Generate tight candidate positions adjacent to existing rects.
      // Check from the most recent/outer rects inward as well as all rects for tightest fit.
      for (let i = 0; i < this.placed.length; i++) {
        const p = this.placed[i];
        const candidates: Array<[number, number]> = [
          // Right of p, aligned top or bottom
          [p.x + p.width + gap, p.y],
          [p.x + p.width + gap, p.y + p.height - height],
          // Left of p, aligned top or bottom
          [p.x - width - gap, p.y],
          [p.x - width - gap, p.y + p.height - height],
          // Below p, aligned left or right
          [p.x, p.y + p.height + gap],
          [p.x + p.width - width, p.y + p.height + gap],
          // Above p, aligned left or right
          [p.x, p.y - height - gap],
          [p.x + p.width - width, p.y - height - gap],
        ];

        for (const [cx, cy] of candidates) {
          const centerX = cx + width / 2;
          const centerY = cy + height / 2;
          // Slight directional bias keeps aspect ratio of the overall cluster balanced.
          const distSq = centerX * centerX + centerY * centerY * 1.08;
          if (distSq >= bestDistSq) continue;

          const candidateRect: Rect = { x: cx, y: cy, width, height };
          let collides = false;
          for (let j = 0; j < this.placed.length; j++) {
            if (rectsOverlap(candidateRect, this.placed[j], BASE_GAP)) {
              collides = true;
              break;
            }
          }

          if (!collides) {
            bestDistSq = distSq;
            chosenX = Math.round(cx);
            chosenY = Math.round(cy);
          }
        }
      }
    }

    const item: PlacedPhoto = {
      id: photo.id,
      version: photo.currentVersion,
      x: chosenX,
      y: chosenY,
      width,
      height,
    };

    this.placed.push(item);
    this.placedIds.add(photo.id);

    if (this.placed.length === 1) {
      this.bounds = {
        minX: item.x,
        minY: item.y,
        maxX: item.x + item.width,
        maxY: item.y + item.height,
      };
    } else {
      this.bounds = {
        minX: Math.min(this.bounds.minX, item.x),
        minY: Math.min(this.bounds.minY, item.y),
        maxX: Math.max(this.bounds.maxX, item.x + item.width),
        maxY: Math.max(this.bounds.maxY, item.y + item.height),
      };
    }
  }
}
