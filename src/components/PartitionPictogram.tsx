import { useEffect, useRef, useState } from 'react';

export function formatPartitionTuple(partition: readonly number[]): string {
  return partition.length === 0 ? '(∅)' : `(${partition.join(', ')})`;
}

interface PartitionPictogramProps {
  partition: readonly number[];
  /** Size of each square cell in px (default 7). */
  cellSize?: number;
  /** Gap between squares in px (default 2). */
  gap?: number;
  /** Optional extra label prefix in hover tooltip. */
  tooltipPrefix?: string;
  className?: string;
}

/**
 * Depicts an integer partition as rows of separated small squares
 * (one row per relator, square count = relator length).
 * Hovering reveals the plaintext tuple, e.g. "(4, 2)".
 */
export function PartitionPictogram({
  partition,
  cellSize = 7,
  gap = 2,
  tooltipPrefix,
  className = '',
}: PartitionPictogramProps) {
  const tupleText = formatPartitionTuple(partition);
  const tooltip = tooltipPrefix ? `${tooltipPrefix} ${tupleText}` : tupleText;

  if (partition.length === 0) {
    return (
      <span
        className={`partition-pictogram partition-pictogram-empty ${className}`}
        title={tooltip}
        aria-label={`Partition ${tupleText}`}
        data-tuple={tupleText}
      >
        <svg
          width={cellSize + 4}
          height={cellSize + 4}
          viewBox={`0 0 ${cellSize + 4} ${cellSize + 4}`}
          aria-hidden="true"
        >
          <rect
            x={1.5}
            y={1.5}
            width={cellSize + 1}
            height={cellSize + 1}
            rx={1.5}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.2}
            strokeDasharray="2 1.5"
            opacity={0.75}
          />
        </svg>
        <span className="partition-hover-tip" role="tooltip">
          {tupleText}
        </span>
      </span>
    );
  }

  const maxRow = Math.max(...partition);
  // Scale cell size slightly down for very long relators so the pictogram stays compact
  const effectiveCell =
    maxRow > 14 ? Math.max(4, cellSize - 2) : maxRow > 9 ? Math.max(5, cellSize - 1) : cellSize;
  const effectiveGap = maxRow > 14 ? Math.max(1.2, gap - 0.6) : gap;
  const step = effectiveCell + effectiveGap;
  const width = maxRow * step - effectiveGap;
  const height = partition.length * step - effectiveGap;

  return (
    <span
      className={`partition-pictogram ${className}`}
      title={tooltip}
      aria-label={`Partition ${tupleText}`}
      data-tuple={tupleText}
    >
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        aria-hidden="true"
      >
        {partition.map((rowLen, rowIdx) =>
          Array.from({ length: rowLen }, (_, colIdx) => (
            <rect
              key={`${rowIdx}-${colIdx}`}
              x={colIdx * step}
              y={rowIdx * step}
              width={effectiveCell}
              height={effectiveCell}
              rx={1.4}
              className="partition-cell"
            />
          ))
        )}
      </svg>
      <span className="partition-hover-tip" role="tooltip">
        {tupleText}
      </span>
    </span>
  );
}

interface PartitionPickerProps {
  partitions: readonly (readonly number[])[];
  selectedKey: string;
  onChange: (key: string) => void;
  disabled?: boolean;
}

/**
 * Visual dropdown picker displaying partitions as square-row pictograms
 * instead of plaintext tuples; hovering any pictogram reveals its tuple.
 */
export function PartitionPicker({
  partitions,
  selectedKey,
  onChange,
  disabled = false,
}: PartitionPickerProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const selected =
    partitions.find((p) => p.join('-') === selectedKey) ?? partitions[0] ?? [];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className="partition-picker" ref={rootRef}>
      <button
        type="button"
        className="select partition-picker-trigger"
        disabled={disabled || partitions.length === 0}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={`Partition ${formatPartitionTuple(selected)}`}
      >
        <PartitionPictogram partition={selected} cellSize={6} gap={1.8} />
        <span className="partition-picker-caret" aria-hidden="true">
          ▾
        </span>
      </button>

      {open && partitions.length > 0 && (
        <div className="partition-picker-menu" role="listbox" aria-label="Select partition">
          {partitions.map((part) => {
            const key = part.join('-');
            const isSelected = key === selectedKey;
            const tuple = formatPartitionTuple(part);
            return (
              <button
                key={key || 'empty'}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`partition-picker-option ${isSelected ? 'selected' : ''}`}
                title={`Partition ${tuple}`}
                onClick={() => {
                  onChange(key);
                  setOpen(false);
                }}
              >
                <PartitionPictogram partition={part} cellSize={6} gap={1.8} />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
