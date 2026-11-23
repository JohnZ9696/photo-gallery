import { useEffect, useMemo, useRef } from "react";
import { usePanController } from "../hooks/usePanController";
import { IncrementalPhotoPacker } from "../lib/infiniteLayout";
import type { Photo } from "../types";
import { CanvasPhotoItem, type CanvasTile } from "./CanvasPhotoItem";

type Props = {
  scope: "all" | "mine";
  photos: Photo[];
  cacheEpoch: number;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  onLoadMore: () => void;
  onRetry: () => void;
  onOpen: (photo: Photo) => void;
  onOpenUpload?: () => void;
};

export function InfiniteCanvas({
  scope,
  photos,
  cacheEpoch,
  hasNextPage,
  isFetchingNextPage,
  isLoading,
  isError,
  errorMessage,
  onLoadMore,
  onRetry,
  onOpen,
  onOpenUpload,
}: Props) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const packerRef = useRef(new IncrementalPhotoPacker());
  const lastScopeKeyRef = useRef("");

  const { viewportRect, isDragging, isPannedAway, recenter, consumeDragSuppression } =
    usePanController({
      viewportRef,
      worldRef,
      overscanPx: 480,
      resetKey: `${scope}:${cacheEpoch}`,
    });

  const photoById = useMemo(() => {
    const map = new Map<string, Photo>();
    for (const photo of photos) {
      map.set(photo.id, photo);
    }
    return map;
  }, [photos]);

  // Incrementally pack newly fetched unique photos; reset only on scope/epoch change or deletion.
  const { placed, bounds } = useMemo(() => {
    const scopeKey = `${scope}:${cacheEpoch}`;
    const packer = packerRef.current;

    if (lastScopeKeyRef.current !== scopeKey) {
      packer.reset();
      lastScopeKeyRef.current = scopeKey;
    } else {
      // If any previously placed photo was deleted or edited/restored (new version), repack cleanly.
      const needsRepack = packer.getPlaced().some((item) => {
        const current = photoById.get(item.id);
        return !current || current.currentVersion !== item.version;
      });
      if (needsRepack) {
        packer.reset();
      }
    }

    packer.addPhotos(photos);
    return {
      placed: packer.getPlaced(),
      bounds: packer.getBounds(),
    };
  }, [scope, cacheEpoch, photos, photoById]);

  // Load next page when the user pans near the outer edge of the packed photo cluster.
  useEffect(() => {
    if (photos.length === 0 || !hasNextPage || isFetchingNextPage) return;

    const edgeMargin = 360;
    const nearEdge =
      viewportRect.minX <= bounds.minX + edgeMargin ||
      viewportRect.maxX >= bounds.maxX - edgeMargin ||
      viewportRect.minY <= bounds.minY + edgeMargin ||
      viewportRect.maxY >= bounds.maxY - edgeMargin;

    if (nearEdge) {
      onLoadMore();
    }
  }, [viewportRect, bounds, photos.length, hasNextPage, isFetchingNextPage, onLoadMore]);

  // Virtualize DOM: only mount tiles intersecting the overscanned viewport.
  const visibleTiles = useMemo<CanvasTile[]>(() => {
    const result: CanvasTile[] = [];
    for (const item of placed) {
      if (
        item.x + item.width < viewportRect.minX ||
        item.x > viewportRect.maxX ||
        item.y + item.height < viewportRect.minY ||
        item.y > viewportRect.maxY
      ) {
        continue;
      }
      const photo = photoById.get(item.id);
      if (!photo) continue;
      result.push({
        key: item.id,
        photo,
        x: item.x,
        y: item.y,
        width: item.width,
        height: item.height,
      });
    }
    return result;
  }, [placed, viewportRect, photoById]);

  const handleOpenPhoto = (photo: Photo) => {
    if (consumeDragSuppression()) return;
    onOpen(photo);
  };

  return (
    <div
      ref={viewportRef}
      className={`infinite-viewport ${isDragging ? "is-dragging" : ""}`}
      role="region"
      aria-label={scope === "all" ? "Explore infinite photo canvas" : "My photos infinite canvas"}
    >
      <div ref={worldRef} className="infinite-world">
        {visibleTiles.map((tile) => (
          <CanvasPhotoItem key={tile.key} tile={tile} onOpen={handleOpenPhoto} />
        ))}
      </div>

      {isLoading ? (
        <div className="canvas-overlay-state" data-canvas-ui="true">
          <div className="canvas-state-card">
            <div className="canvas-spinner" aria-hidden="true" />
            <p>Loading gallery…</p>
          </div>
        </div>
      ) : null}

      {isError && photos.length === 0 ? (
        <div className="canvas-overlay-state" data-canvas-ui="true">
          <div className="canvas-state-card">
            <h2>Could not load gallery</h2>
            <p>{errorMessage || "Please check your connection and try again."}</p>
            <button type="button" className="btn btn-secondary" onClick={onRetry}>
              Retry
            </button>
          </div>
        </div>
      ) : null}

      {!isLoading && !isError && photos.length === 0 ? (
        <div className="canvas-overlay-state" data-canvas-ui="true">
          <div className="canvas-state-card">
            <h2>No photos here yet</h2>
            <p>
              {scope === "mine"
                ? "You haven't uploaded any photos yet. Add your first one to start your canvas."
                : "Be the first to share a moment on the canvas."}
            </p>
            {scope === "mine" && onOpenUpload ? (
              <button type="button" className="btn btn-primary" onClick={onOpenUpload}>
                + Upload photo
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {isPannedAway && photos.length > 0 ? (
        <button
          type="button"
          className="recenter-pill"
          data-canvas-ui="true"
          onClick={recenter}
          aria-label="Recenter canvas to origin"
        >
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
            <circle cx="10" cy="10" r="6" stroke="currentColor" strokeWidth="1.6" />
            <circle cx="10" cy="10" r="1.8" fill="currentColor" />
            <path
              d="M10 1.5v2.5M10 16v2.5M1.5 10H4M16 10h2.5"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
          <span>Recenter</span>
        </button>
      ) : null}
    </div>
  );
}
