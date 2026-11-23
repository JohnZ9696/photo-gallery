import { useEffect, useState } from "react";
import type { Photo } from "../types";

type Props = {
  photo: Photo;
  onClose: () => void;
  onEdit: () => void;
  onRestore: () => Promise<void>;
  onDelete: () => Promise<void>;
};

const SIZES = "(max-width: 900px) 100vw, 70vw";

export function PhotoViewer({ photo, onClose, onEdit, onRestore, onDelete }: Props) {
  const [working, setWorking] = useState<"restore" | "delete" | null>(null);
  const [error, setError] = useState("");

  const variants = [...photo.variants].sort((a, b) => a.width - b.width);
  const fallback =
    variants.find((variant) => variant.kind === "medium") ??
    variants[variants.length - 1] ??
    variants[0];
  const srcSet = variants.map((variant) => `${variant.url} ${variant.width}w`).join(", ");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  const handleRestore = async () => {
    if (!window.confirm("Restore this photo to its normalized original? A new version will be created.")) {
      return;
    }
    setWorking("restore");
    setError("");
    try {
      await onRestore();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not restore photo");
    } finally {
      setWorking(null);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm("Delete this photo from the gallery and remove all related files?")) {
      return;
    }
    setWorking("delete");
    setError("");
    try {
      await onDelete();
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete photo");
    } finally {
      setWorking(null);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="viewer-panel"
        role="dialog"
        aria-modal="true"
        aria-label={photo.alt}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button className="modal-close" onClick={onClose} aria-label="Close">
          ×
        </button>

        <div className="viewer-image-wrap">
          <img
            src={fallback?.url ?? ""}
            srcSet={srcSet}
            sizes={SIZES}
            width={fallback?.width ?? photo.width}
            height={fallback?.height ?? photo.height}
            loading="eager"
            decoding="async"
            alt={photo.alt}
          />
        </div>

        <aside className="viewer-info">
          <p className="eyebrow">Shared photo</p>
          <h2>{photo.title || photo.alt}</h2>
          <dl className="meta-list">
            <div>
              <dt>Description (alt)</dt>
              <dd>{photo.alt}</dd>
            </div>
            <div>
              <dt>Author</dt>
              <dd>{photo.owner.displayName}</dd>
            </div>
            <div>
              <dt>Dimensions</dt>
              <dd>
                {photo.width} × {photo.height}
              </dd>
            </div>
            <div>
              <dt>Version</dt>
              <dd>v{photo.currentVersion}</dd>
            </div>
            <div>
              <dt>Uploaded</dt>
              <dd>{new Date(photo.createdAt).toLocaleString()}</dd>
            </div>
          </dl>

          <div className="variant-list">
            {[...photo.variants]
              .sort((a, b) => a.width - b.width)
              .map((variant) => (
                <span key={variant.kind}>
                  {variant.kind} · {variant.width}w
                </span>
              ))}
          </div>

          {error ? <p className="form-error">{error}</p> : null}

          {photo.canEdit ? (
            <div className="viewer-actions">
              <button className="btn btn-primary" onClick={onEdit}>
                Edit photo
              </button>
              <button
                className="btn btn-secondary"
                onClick={handleRestore}
                disabled={working !== null}
              >
                {working === "restore" ? "Restoring…" : "Restore original"}
              </button>
              <button
                className="btn btn-danger-ghost"
                onClick={handleDelete}
                disabled={working !== null}
              >
                {working === "delete" ? "Deleting…" : "Delete photo"}
              </button>
            </div>
          ) : (
            <p className="viewer-note">
              You are viewing {photo.owner.displayName}'s photo. Only the owner can edit or delete it.
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
