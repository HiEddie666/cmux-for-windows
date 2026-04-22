import { useEffect, useRef } from 'react';
import { BinarySplitDirection } from '../types';

interface ResizeHandleProps {
  direction: BinarySplitDirection;
  ratio: number;
  onRatioChange: (ratio: number) => void;
}

const MIN_RATIO = 0.2;
const MAX_RATIO = 0.8;
const KEYBOARD_STEP = 0.05;

const clampRatio = (ratio: number) => Math.max(MIN_RATIO, Math.min(MAX_RATIO, ratio));

export function ResizeHandle({ direction, ratio, onRatioChange }: ResizeHandleProps) {
  const isHorizontal = direction === 'horizontal';
  const pointerIdRef = useRef<number | null>(null);
  const startPositionRef = useRef(0);
  const startRatioRef = useRef(ratio);
  const containerSizeRef = useRef(0);

  const resetDragState = () => {
    pointerIdRef.current = null;
    containerSizeRef.current = 0;
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  };

  useEffect(() => {
    return () => {
      resetDragState();
    };
  }, []);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const container = event.currentTarget.parentElement;
    if (!container) return;

    const bounds = container.getBoundingClientRect();
    const size = isHorizontal ? bounds.width : bounds.height;
    if (size <= 0) return;

    pointerIdRef.current = event.pointerId;
    startPositionRef.current = isHorizontal ? event.clientX : event.clientY;
    startRatioRef.current = ratio;
    containerSizeRef.current = size;

    document.body.style.cursor = isHorizontal ? 'col-resize' : 'row-resize';
    document.body.style.userSelect = 'none';

    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== event.pointerId || containerSizeRef.current <= 0) return;

    const currentPosition = isHorizontal ? event.clientX : event.clientY;
    const delta = currentPosition - startPositionRef.current;
    onRatioChange(clampRatio(startRatioRef.current + delta / containerSizeRef.current));
  };

  const handlePointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;

    event.currentTarget.releasePointerCapture?.(event.pointerId);
    resetDragState();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const decreaseKey = isHorizontal ? 'ArrowLeft' : 'ArrowUp';
    const increaseKey = isHorizontal ? 'ArrowRight' : 'ArrowDown';

    if (event.key !== decreaseKey && event.key !== increaseKey) return;

    event.preventDefault();
    onRatioChange(clampRatio(ratio + (event.key === increaseKey ? KEYBOARD_STEP : -KEYBOARD_STEP)));
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={isHorizontal ? 'vertical' : 'horizontal'}
      aria-label={isHorizontal ? 'Resize columns' : 'Resize rows'}
      aria-valuemin={MIN_RATIO * 100}
      aria-valuemax={MAX_RATIO * 100}
      aria-valuenow={Math.round(clampRatio(ratio) * 100)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onLostPointerCapture={resetDragState}
      onKeyDown={handleKeyDown}
      className={[
        'group relative flex items-center justify-center rounded-full bg-transparent outline-none',
        'focus-visible:ring-2 focus-visible:ring-sky-400/60 focus-visible:ring-offset-0',
        isHorizontal ? 'h-full w-[10px] cursor-col-resize' : 'h-[10px] w-full cursor-row-resize',
      ].join(' ')}
    >
      <div
        className={[
          'rounded-full bg-zinc-800/90 transition-colors duration-150 group-hover:bg-sky-400/80 group-focus-visible:bg-sky-400/80',
          isHorizontal ? 'h-12 w-[2px]' : 'h-[2px] w-12',
        ].join(' ')}
      />
    </div>
  );
}
