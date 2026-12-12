import React, { useState, useEffect, useCallback, useRef } from 'react';
import { GripVertical } from 'lucide-react';

interface UseResizablePaneSizeOptions {
  storageKey: string;
  defaultValue: number;
  min: number;
  max: number;
}

export function useResizablePaneSize({
  storageKey,
  defaultValue,
  min,
  max,
}: UseResizablePaneSizeOptions): [number, (next: number) => void, () => void] {
  const clamp = useCallback(
    (val: number) => Math.min(max, Math.max(min, val)),
    [min, max]
  );

  const [size, setSizeState] = useState<number>(() => {
    if (typeof window === 'undefined') return defaultValue;
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw !== null) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) {
          return Math.min(max, Math.max(min, parsed));
        }
      }
    } catch {
      // Ignore storage access failures in restricted environments
    }
    return defaultValue;
  });

  const setSize = useCallback(
    (next: number) => {
      const clamped = clamp(Math.round(next * 10) / 10);
      setSizeState(clamped);
      try {
        window.localStorage.setItem(storageKey, String(clamped));
      } catch {
        // Ignore storage write errors
      }
    },
    [clamp, storageKey]
  );

  const resetSize = useCallback(() => {
    setSizeState(defaultValue);
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // Ignore storage delete errors
    }
  }, [defaultValue, storageKey]);

  return [size, setSize, resetSize];
}

export interface SectionResizerProps {
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  onChange: (nextValue: number) => void;
  onReset?: () => void;
  /** 'px' for pixel-width panes (default), '%' for proportional panes inside containerRef */
  unit?: 'px' | '%';
  /** Required when unit === '%' so pointer delta px converts cleanly to percentage */
  containerRef?: React.RefObject<HTMLElement | null>;
  /** +1 when resizing preceding/left pane (default), -1 when resizing following/right pane */
  direction?: 1 | -1;
  /** Keyboard arrow increment step */
  step?: number;
  /** Accessible label for the separator control */
  label?: string;
  /** Responsive visibility or wrapper className (e.g., "hidden lg:flex") */
  className?: string;
  /** Hairline color class at rest (defaults to "bg-slate-200 dark:bg-slate-800") */
  lineClassName?: string;
  /** Notifies parent when dragging begins/ends so CSS transitions can pause smoothly */
  onDraggingChange?: (isDragging: boolean) => void;
  /** Keeps the hover grip handle sticky inside tall scrolling split containers */
  stickyHandle?: boolean;
}

export const SectionResizer: React.FC<SectionResizerProps> = ({
  value,
  min,
  max,
  defaultValue,
  onChange,
  onReset,
  unit = 'px',
  containerRef,
  direction = 1,
  step,
  label = 'Resize section',
  className = '',
  lineClassName = 'bg-slate-200 dark:bg-slate-800',
  onDraggingChange,
  stickyHandle = false,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const cleanupRef = useRef<(() => void) | null>(null);

  const clampValue = useCallback(
    (next: number) => Math.min(max, Math.max(min, next)),
    [min, max]
  );

  const handleReset = useCallback(() => {
    if (onReset) {
      onReset();
    } else {
      onChange(defaultValue);
    }
  }, [onReset, onChange, defaultValue]);

  useEffect(() => {
    return () => {
      if (cleanupRef.current) {
        cleanupRef.current();
        cleanupRef.current = null;
      }
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();

    const startX = e.clientX;
    const startValue = value;
    const containerWidth =
      unit === '%' && containerRef?.current
        ? Math.max(containerRef.current.getBoundingClientRect().width, 320)
        : 1;

    setIsDragging(true);
    onDraggingChange?.(true);

    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const deltaPx = (moveEvent.clientX - startX) * direction;
      const delta = unit === '%' ? (deltaPx / containerWidth) * 100 : deltaPx;
      onChange(clampValue(startValue + delta));
    };

    const finishDrag = () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      setIsDragging(false);
      onDraggingChange?.(false);
      cleanupRef.current = null;
    };

    cleanupRef.current = finishDrag;
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const baseStep = step ?? (unit === '%' ? 2 : 16);
    const amount = e.shiftKey ? baseStep * 2 : baseStep;

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onChange(clampValue(value - amount * direction));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      onChange(clampValue(value + amount * direction));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(min);
    } else if (e.key === 'End') {
      e.preventDefault();
      onChange(max);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      handleReset();
    }
  };

  const gripCapsule = (
    <div
      aria-hidden="true"
      className={`pointer-events-none flex items-center justify-center w-3.5 h-8 rounded-full border shadow-sm transition-all duration-150 ${
        isDragging
          ? 'opacity-100 scale-105 bg-blue-600 border-blue-600 text-white shadow-md'
          : 'opacity-0 scale-90 group-hover/resizer:opacity-100 group-hover/resizer:scale-100 group-focus-visible/resizer:opacity-100 group-focus-visible/resizer:scale-100 bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600 text-slate-400 dark:text-slate-400 group-hover/resizer:border-blue-500 group-hover/resizer:text-blue-600 dark:group-hover/resizer:text-blue-400'
      }`}
    >
      <GripVertical className="w-3 h-3 shrink-0" />
    </div>
  );

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      tabIndex={0}
      title="Drag divider to resize · Double-click to reset"
      onPointerDown={handlePointerDown}
      onDoubleClick={handleReset}
      onKeyDown={handleKeyDown}
      className={`group/resizer relative shrink-0 w-[1px] select-none touch-none cursor-col-resize z-20 focus:outline-none ${className}`}
    >
      {/* Expanded Invisible Hit Area Over the Hairline Divider */}
      <div
        aria-hidden="true"
        className="absolute inset-y-0 -left-1.5 -right-1.5 cursor-col-resize"
      />

      {/* Hairline Divider (1px at rest, highlights cleanly on hover/focus/drag) */}
      <div
        aria-hidden="true"
        className={`absolute inset-y-0 left-1/2 -translate-x-1/2 transition-all duration-150 pointer-events-none ${
          isDragging
            ? 'w-[2.5px] bg-blue-600 dark:bg-blue-400'
            : `${lineClassName} w-[1px] group-hover/resizer:w-[2.5px] group-hover/resizer:bg-blue-500 dark:group-hover/resizer:bg-blue-400 group-focus-visible/resizer:w-[2.5px] group-focus-visible/resizer:bg-blue-500 dark:group-focus-visible/resizer:bg-blue-400`
        }`}
      />

      {/* Hover-Revealed Center Grip Handle */}
      {stickyHandle ? (
        <div
          aria-hidden="true"
          className="h-full w-full flex justify-center pointer-events-none"
        >
          <div className="sticky top-1/2 -translate-y-1/2 h-fit shrink-0 z-30 pointer-events-none">
            {gripCapsule}
          </div>
        </div>
      ) : (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-30"
        >
          {gripCapsule}
        </div>
      )}
    </div>
  );
};
