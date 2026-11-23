import { memo } from "react";
import type { Photo } from "../types";

export type CanvasTile = {
  key: string;
  photo: Photo;
  x: number;
  y: number;
  width: number;
  height: number;
};

type Props = {
  tile: CanvasTile;
  onOpen: (photo: Photo) => void;
};

export const CanvasPhotoItem = memo(function CanvasPhotoItem({ tile, onOpen }: Props) {
  const { photo, x, y, width, height } = tile;
  const variants = [...photo.variants].sort((a, b) => a.width - b.width);
  const preferred =
    variants.find((variant) => variant.kind === "medium") ??
    variants.find((variant) => variant.width >= width) ??
    variants[variants.length - 1] ??
    variants[0];

  if (!preferred) return null;

  const srcSet = variants.map((variant) => `${variant.url} ${variant.width}w`).join(", ");

  return (
    <button
      type="button"
      className="canvas-photo-tile"
      data-photo-id={photo.id}
      style={{
        transform: `translate3d(${x}px, ${y}px, 0)`,
        width: `${width}px`,
        height: `${height}px`,
      }}
      onClick={() => onOpen(photo)}
      aria-label={photo.title || photo.alt}
    >
      <img
        src={preferred.url}
        srcSet={srcSet}
        sizes={`(max-width: 767px) 100vw, ${width}px`}
        width={preferred.width}
        height={preferred.height}
        loading="eager"
        decoding="async"
        draggable={false}
        alt={photo.alt}
      />
      <div className="canvas-photo-overlay">
        <span className="canvas-photo-title">{photo.title || photo.alt}</span>
        <span className="canvas-photo-author">
          {photo.owner.displayName}
          {photo.canEdit ? " · Yours" : ""}
        </span>
      </div>
    </button>
  );
});
