import type { MouseEvent as ReactMouseEvent } from 'react';
import { BinarySplitDirection } from '../types';

interface ResizeHandleProps {
  direction: BinarySplitDirection;
  ratio: number;
  onRatioChange: (ratio: number) => void;
}

const MIN_RATIO = 0.2;
const MAX_RATIO = 0.8;

const clampRatio = (ratio: number) => Math.max(MIN_RATIO, Math.min(MAX_RATIO, ratio));

export function ResizeHandle({ direction, ratio, onRatioChange }: ResizeHandleProps) {
  const isHorizontal = direction === 'horizontal';

  const handleMouseDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault();

    const container = event.currentTarget.parentElement;
    if (!container) return;

    const bounds = container.getBoundingClientRect();
    const startPosition = isHorizontal ? event.clientX : event.clientY;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const currentPosition = isHorizontal ? moveEvent.clientX : moveEvent.clientY;
      const delta = currentPosition - startPosition;
      const size = isHorizontal ? bounds.width : bounds.height;

      if (size <= 0) return;

      onRatioChange(clampRatio(ratio + delta / size));
    };

    const handleMouseUp = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    document.body.style.cursor = isHorizontal ? 'col-resize' : 'row-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  return (
    <div
      role="separator"
      aria-orientation={isHorizontal ? 'vertical' : 'horizontal'}
      aria-label={isHorizontal ? 'Resize columns' : 'Resize rows'}
      onMouseDown={handleMouseDown}
      className={[
        'group relative flex items-center justify-center rounded-full bg-transparent',
        isHorizontal ? 'h-full w-[10px] cursor-col-resize' : 'h-[10px] w-full cursor-row-resize',
      ].join(' ')}
    >
      <div
        className={[
          'rounded-full bg-zinc-800/90 transition-colors duration-150 group-hover:bg-sky-400/80',
          isHorizontal ? 'h-12 w-[2px]' : 'h-[2px] w-12',
        ].join(' ')}
      />
    </div>
  );
}
