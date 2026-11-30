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

const BASE_AREA = 250 * 250; // ~62,500 px^2 per tile
const MIN_DIM = 145;
const MAX_DIM = 420;
const BASE_GAP = 14;
const GRID_CELL_SIZE = MAX_DIM + BASE_GAP;
const GRID_KEY_OFFSET = 32768;
const GRID_KEY_STRIDE = 65536;

function cellKey(cx: number, cy: number): number {
  return (cx + GRID_KEY_OFFSET) * GRID_KEY_STRIDE + (cy + GRID_KEY_OFFSET);
}

class SpatialGrid {
  private cells = new Map<number, PlacedPhoto[]>();

  clear(): void {
    this.cells.clear();
  }

  insert(item: PlacedPhoto): void {
    const minCx = Math.floor(item.x / GRID_CELL_SIZE);
    const maxCx = Math.floor((item.x + item.width) / GRID_CELL_SIZE);
    const minCy = Math.floor(item.y / GRID_CELL_SIZE);
    const maxCy = Math.floor((item.y + item.height) / GRID_CELL_SIZE);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const key = cellKey(cx, cy);
        let bucket = this.cells.get(key);
        if (!bucket) {
          bucket = [];
          this.cells.set(key, bucket);
        }
        bucket.push(item);
      }
    }
  }

  hasOverlap(x: number, y: number, width: number, height: number, gap: number): boolean {
    const minCx = Math.floor((x - gap) / GRID_CELL_SIZE);
    const maxCx = Math.floor((x + width + gap) / GRID_CELL_SIZE);
    const minCy = Math.floor((y - gap) / GRID_CELL_SIZE);
    const maxCy = Math.floor((y + height + gap) / GRID_CELL_SIZE);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const bucket = this.cells.get(cellKey(cx, cy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const other = bucket[i];
          if (
            x < other.x + other.width + gap &&
            x + width + gap > other.x &&
            y < other.y + other.height + gap &&
            y + height + gap > other.y
          ) {
            return true;
          }
        }
      }
    }
    return false;
  }

  queryRect(minX: number, minY: number, maxX: number, maxY: number): PlacedPhoto[] {
    const minCx = Math.floor(minX / GRID_CELL_SIZE);
    const maxCx = Math.floor(maxX / GRID_CELL_SIZE);
    const minCy = Math.floor(minY / GRID_CELL_SIZE);
    const maxCy = Math.floor(maxY / GRID_CELL_SIZE);

    const seen = new Set<PlacedPhoto>();
    const result: PlacedPhoto[] = [];

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const bucket = this.cells.get(cellKey(cx, cy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const item = bucket[i];
          if (seen.has(item)) continue;
          seen.add(item);
          if (
            item.x + item.width >= minX &&
            item.x <= maxX &&
            item.y + item.height >= minY &&
            item.y <= maxY
          ) {
            result.push(item);
          }
        }
      }
    }
    return result;
  }
}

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

/**
 * Incrementally packs unique photos into a tight, non-overlapping 2D cluster around (0, 0).
 * Already-placed photos keep their exact positions when new pages arrive.
 */
export class IncrementalPhotoPacker {
  private placed: PlacedPhoto[] = [];
  private placedIds = new Set<string>();
  private grid = new SpatialGrid();
  private bounds: WorldBounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

  reset() {
    this.placed = [];
    this.placedIds.clear();
    this.grid.clear();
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

  queryVisible(minX: number, minY: number, maxX: number, maxY: number): PlacedPhoto[] {
    return this.grid.queryRect(minX, minY, maxX, maxY);
  }

  private placeOne(photo: Photo): void {
    const rand = mulberry32(hashString(photo.id));
    const { width, height } = computeTileSize(photo, rand);
    const gap = BASE_GAP + Math.round(rand() * 6); // 14..20px tight gap
    const halfW = width / 2;
    const halfH = height / 2;

    let chosenX = Math.round(-halfW);
    let chosenY = Math.round(-halfH);

    if (this.placed.length > 0) {
      let bestDistSq = Infinity;

      const tryCandidate = (cx: number, cy: number) => {
        const centerX = cx + halfW;
        const centerY = cy + halfH;
        // Slight directional bias keeps aspect ratio of the overall cluster balanced.
        const distSq = centerX * centerX + centerY * centerY * 1.08;
        if (distSq >= bestDistSq) return;

        if (!this.grid.hasOverlap(cx, cy, width, height, BASE_GAP)) {
          bestDistSq = distSq;
          chosenX = Math.round(cx);
          chosenY = Math.round(cy);
        }
      };

      for (let i = 0; i < this.placed.length; i++) {
        const p = this.placed[i];

        // Lower-bound distance check: skip tiles whose closest possible candidate is already worse.
        const minCenterX = p.x - gap - halfW;
        const maxCenterX = p.x + p.width + gap + halfW;
        const minAbsX =
          minCenterX <= 0 && maxCenterX >= 0
            ? 0
            : Math.min(Math.abs(minCenterX), Math.abs(maxCenterX));

        const minCenterY = p.y - gap - halfH;
        const maxCenterY = p.y + p.height + gap + halfH;
        const minAbsY =
          minCenterY <= 0 && maxCenterY >= 0
            ? 0
            : Math.min(Math.abs(minCenterY), Math.abs(maxCenterY));

        if (minAbsX * minAbsX + minAbsY * minAbsY * 1.08 >= bestDistSq) {
          continue;
        }

        // Right of p, aligned top or bottom
        tryCandidate(p.x + p.width + gap, p.y);
        tryCandidate(p.x + p.width + gap, p.y + p.height - height);
        // Left of p, aligned top or bottom
        tryCandidate(p.x - width - gap, p.y);
        tryCandidate(p.x - width - gap, p.y + p.height - height);
        // Below p, aligned left or right
        tryCandidate(p.x, p.y + p.height + gap);
        tryCandidate(p.x + p.width - width, p.y + p.height + gap);
        // Above p, aligned left or right
        tryCandidate(p.x, p.y - height - gap);
        tryCandidate(p.x + p.width - width, p.y - height - gap);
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
    this.grid.insert(item);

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
