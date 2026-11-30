import { useEffect } from "react";
import { UploadPanel } from "./UploadPanel";

type Props = {
  onClose: () => void;
  onUploaded: () => void;
};

export function UploadModal({ onClose, onUploaded }: Props) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="upload-modal-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Upload photos"
      >
        <button
          type="button"
          className="modal-close"
          onClick={onClose}
          aria-label="Close upload dialog"
        >
          ×
        </button>
        <UploadPanel onUploaded={onUploaded} />
      </div>
    </div>
  );
}
