import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

export type ViewportRect = {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
};

type Options = {
  viewportRef: RefObject<HTMLDivElement | null>;
  worldRef: RefObject<HTMLDivElement | null>;
  overscanPx?: number;
  resetKey: string;
};

const DRAG_THRESHOLD_PX = 6;
const FRICTION_PER_FRAME = 0.93;
const STOP_SPEED_THRESHOLD = 0.04;
const RECENTER_DISTANCE_THRESHOLD = 220;
const QUANTIZE_STEP = 200;

function computeViewportRect(
  camX: number,
  camY: number,
  viewportW: number,
  viewportH: number,
  overscanPx: number,
): ViewportRect {
  const halfW = viewportW / 2 + overscanPx;
  const halfH = viewportH / 2 + overscanPx;
  return {
    minX: Math.floor((camX - halfW) / QUANTIZE_STEP) * QUANTIZE_STEP,
    maxX: Math.ceil((camX + halfW) / QUANTIZE_STEP) * QUANTIZE_STEP,
    minY: Math.floor((camY - halfH) / QUANTIZE_STEP) * QUANTIZE_STEP,
    maxY: Math.ceil((camY + halfH) / QUANTIZE_STEP) * QUANTIZE_STEP,
  };
}

function rectsEqual(a: ViewportRect, b: ViewportRect): boolean {
  return (
    a.minX === b.minX &&
    a.maxX === b.maxX &&
    a.minY === b.minY &&
    a.maxY === b.maxY
  );
}

/**
 * Manages 2D pan-only camera state imperatively at 60fps with pointer drag,
 * momentum inertia, 2D wheel/trackpad scrolling, and smooth recentering.
 * Camera (0, 0) corresponds to the center of the viewport.
 */
export function usePanController({
  viewportRef,
  worldRef,
  overscanPx = 480,
  resetKey,
}: Options) {
  const camRef = useRef({ x: 0, y: 0 });
  const velRef = useRef({ vx: 0, vy: 0 });
  const rafRef = useRef<number | null>(null);
  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    lastX: number;
    lastY: number;
    lastTime: number;
    travel: number;
  }>({
    active: false,
    pointerId: -1,
    lastX: 0,
    lastY: 0,
    lastTime: 0,
    travel: 0,
  });
  const suppressClickRef = useRef(false);

  const [isDragging, setIsDragging] = useState(false);
  const [isPannedAway, setIsPannedAway] = useState(false);
  const [viewportRect, setViewportRect] = useState<ViewportRect>(() =>
    computeViewportRect(0, 0, window.innerWidth, window.innerHeight, overscanPx),
  );

  const cancelAnimation = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const syncDomAndRect = useCallback(() => {
    const { x, y } = camRef.current;
    const viewport = viewportRef.current;
    const world = worldRef.current;

    const vw = viewport?.clientWidth || window.innerWidth;
    const vh = viewport?.clientHeight || window.innerHeight;
    const tx = vw / 2 - x;
    const ty = vh / 2 - y;

    if (world) {
      world.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
    }
    if (viewport) {
      viewport.style.backgroundPosition = `${tx}px ${ty}px`;
    }

    const nextRect = computeViewportRect(x, y, vw, vh, overscanPx);
    setViewportRect((prev) => (rectsEqual(prev, nextRect) ? prev : nextRect));

    const away = Math.hypot(x, y) > RECENTER_DISTANCE_THRESHOLD;
    setIsPannedAway((prev) => (prev === away ? prev : away));
  }, [overscanPx, viewportRef, worldRef]);

  useEffect(() => {
    cancelAnimation();
    camRef.current = { x: 0, y: 0 };
    velRef.current = { vx: 0, vy: 0 };
    syncDomAndRect();
  }, [resetKey, cancelAnimation, syncDomAndRect]);

  useEffect(() => {
    const onResize = () => syncDomAndRect();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [syncDomAndRect]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const startInertia = () => {
      cancelAnimation();
      let lastTime = performance.now();

      const tick = (now: number) => {
        const dt = Math.min(32, Math.max(1, now - lastTime));
        lastTime = now;

        const { vx, vy } = velRef.current;
        if (Math.hypot(vx, vy) < STOP_SPEED_THRESHOLD) {
          velRef.current = { vx: 0, vy: 0 };
          rafRef.current = null;
          return;
        }

        camRef.current.x += vx * dt;
        camRef.current.y += vy * dt;

        const decay = Math.pow(FRICTION_PER_FRAME, dt / 16.667);
        velRef.current.vx *= decay;
        velRef.current.vy *= decay;

        syncDomAndRect();
        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 && event.pointerType === "mouse") return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("[data-canvas-ui='true']")) return;

      cancelAnimation();
      velRef.current = { vx: 0, vy: 0 };
      suppressClickRef.current = false;

      dragRef.current = {
        active: true,
        pointerId: event.pointerId,
        lastX: event.clientX,
        lastY: event.clientY,
        lastTime: performance.now(),
        travel: 0,
      };
      setIsDragging(true);
    };

    const onPointerMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag.active || drag.pointerId !== event.pointerId) return;

      const dx = event.clientX - drag.lastX;
      const dy = event.clientY - drag.lastY;
      const now = performance.now();
      const dt = Math.max(1, now - drag.lastTime);

      drag.travel += Math.hypot(dx, dy);
      if (drag.travel > DRAG_THRESHOLD_PX) {
        suppressClickRef.current = true;
        if (!viewport.hasPointerCapture(event.pointerId)) {
          try {
            viewport.setPointerCapture(event.pointerId);
          } catch {
            // Ignore if pointer capture is unavailable.
          }
        }
      }

      camRef.current.x -= dx;
      camRef.current.y -= dy;

      const instantVx = -dx / dt;
      const instantVy = -dy / dt;
      velRef.current.vx = velRef.current.vx * 0.55 + instantVx * 0.45;
      velRef.current.vy = velRef.current.vy * 0.55 + instantVy * 0.45;

      drag.lastX = event.clientX;
      drag.lastY = event.clientY;
      drag.lastTime = now;

      syncDomAndRect();
    };

    const finishDrag = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag.active || drag.pointerId !== event.pointerId) return;

      drag.active = false;
      setIsDragging(false);
      if (suppressClickRef.current) {
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }

      if (viewport.hasPointerCapture(event.pointerId)) {
        try {
          viewport.releasePointerCapture(event.pointerId);
        } catch {
          // Ignore release errors.
        }
      }

      if (performance.now() - drag.lastTime > 80) {
        velRef.current = { vx: 0, vy: 0 };
      } else if (Math.hypot(velRef.current.vx, velRef.current.vy) > STOP_SPEED_THRESHOLD) {
        startInertia();
      }
    };

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      cancelAnimation();
      velRef.current = { vx: 0, vy: 0 };

      const multiplier = event.deltaMode === 1 ? 24 : event.deltaMode === 2 ? 400 : 1;
      camRef.current.x += event.deltaX * multiplier;
      camRef.current.y += event.deltaY * multiplier;
      syncDomAndRect();
    };

    viewport.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", finishDrag);
    window.addEventListener("pointercancel", finishDrag);
    viewport.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      cancelAnimation();
      viewport.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", finishDrag);
      window.removeEventListener("pointercancel", finishDrag);
      viewport.removeEventListener("wheel", onWheel);
    };
  }, [cancelAnimation, syncDomAndRect, viewportRef]);

  const recenter = useCallback(() => {
    cancelAnimation();
    velRef.current = { vx: 0, vy: 0 };
    const startX = camRef.current.x;
    const startY = camRef.current.y;
    const startTime = performance.now();
    const duration = 480;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      camRef.current.x = startX * (1 - eased);
      camRef.current.y = startY * (1 - eased);
      syncDomAndRect();

      if (t < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        camRef.current = { x: 0, y: 0 };
        syncDomAndRect();
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [cancelAnimation, syncDomAndRect]);

  const consumeDragSuppression = useCallback(() => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return true;
    }
    return false;
  }, []);

  return {
    viewportRect,
    isDragging,
    isPannedAway,
    recenter,
    consumeDragSuppression,
  };
}
