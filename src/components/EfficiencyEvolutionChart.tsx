import { useMemo, useState } from 'react';
import type {
  EfficiencyEvolutionPoint,
  EfficiencyEvolutionSeries,
} from '../math/graph/statistics';

interface EfficiencyEvolutionChartProps {
  evolution: EfficiencyEvolutionSeries;
  /** 0-based global/interval start offset so X-axis shows 1-based positions. */
  startOffset: number;
}

function formatPct(x: number): string {
  return `${(x * 100).toFixed(1)}%`;
}

export function EfficiencyEvolutionChart({
  evolution,
  startOffset,
}: EfficiencyEvolutionChartProps) {
  const [mode, setMode] = useState<'cumulative' | 'binned'>('cumulative');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const points: readonly EfficiencyEvolutionPoint[] =
    mode === 'cumulative' ? evolution.cumulative : evolution.binned;

  const widestGapIdx = useMemo(() => {
    if (points.length === 0) return -1;
    let bestIdx = -1;
    let bestGap = 0;
    points.forEach((p, idx) => {
      if (p.gap > bestGap + 1e-12) {
        bestGap = p.gap;
        bestIdx = idx;
      }
    });
    return bestIdx;
  }, [points]);

  if (points.length === 0) return null;

  const width = 760;
  const height = 235;
  const padLeft = 46;
  const padRight = 22;
  const padTop = 16;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const minPos = startOffset + 1;
  const maxPos = startOffset + (points[points.length - 1]?.endIndex ?? 0) + 1;
  const spanPos = Math.max(1, maxPos - minPos);

  const xForPoint = (pt: EfficiencyEvolutionPoint): number => {
    if (points.length === 1) return padLeft + plotW / 2;
    if (mode === 'cumulative') {
      const pos = startOffset + pt.endIndex + 1;
      return padLeft + ((pos - minPos) / spanPos) * plotW;
    }
    const mid = startOffset + (pt.startIndex + pt.endIndex) / 2 + 1;
    return padLeft + ((mid - minPos) / spanPos) * plotW;
  };

  const yForVal = (v: number): number => {
    const clamped = Math.max(0, Math.min(1, v));
    return padTop + (1 - clamped) * plotH;
  };

  const coords = points.map((pt) => ({
    pt,
    x: xForPoint(pt),
    yMin: yForVal(pt.efficiencyMin),
    yMax: yForVal(pt.efficiencyMax),
  }));

  const upperPath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.yMax.toFixed(1)}`)
    .join(' ');
  const lowerPath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.yMin.toFixed(1)}`)
    .join(' ');

  const bandPolygon =
    coords.length >= 2
      ? [
          ...coords.map((c) => `${c.x.toFixed(1)},${c.yMax.toFixed(1)}`),
          ...coords
            .slice()
            .reverse()
            .map((c) => `${c.x.toFixed(1)},${c.yMin.toFixed(1)}`),
        ].join(' ')
      : '';

  const activeIdx =
    hoverIdx !== null && hoverIdx < points.length
      ? hoverIdx
      : widestGapIdx >= 0
        ? widestGapIdx
        : points.length - 1;
  const active = coords[activeIdx];

  const yTicks = [0, 0.25, 0.5, 0.75, 1];
  const xTickIndices =
    coords.length <= 5
      ? coords.map((_, i) => i)
      : [0, Math.floor(coords.length / 4), Math.floor(coords.length / 2), Math.floor((3 * coords.length) / 4), coords.length - 1];

  return (
    <div className="evolution-chart-wrap">
      <div className="flex-between" style={{ marginBottom: '0.55rem', flexWrap: 'wrap', gap: '0.5rem' }}>
        <div className="evolution-legend">
          <span className="evolution-legend-item">
            <span className="evolution-line-swatch" style={{ background: '#2457c5' }} />
            Lower bound (η_min)
          </span>
          <span className="evolution-legend-item">
            <span className="evolution-line-swatch" style={{ background: '#d97706' }} />
            Upper bound (η_max)
          </span>
          <span className="evolution-legend-item">
            <span className="evolution-band-swatch" />
            Uncertainty gap (work remaining)
          </span>
        </div>

        <div className="segmented-toggle" role="tablist" aria-label="Efficiency evolution mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'cumulative'}
            className={`segmented-btn ${mode === 'cumulative' ? 'active' : ''}`}
            onClick={() => {
              setMode('cumulative');
              setHoverIdx(null);
            }}
          >
            Cumulative [start..k]
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'binned'}
            className={`segmented-btn ${mode === 'binned' ? 'active' : ''}`}
            onClick={() => {
              setMode('binned');
              setHoverIdx(null);
            }}
          >
            Local Slices
          </button>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="evolution-chart-svg"
        role="img"
        aria-label="Efficiency lower and upper bound evolution graph"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Horizontal gridlines & Y labels */}
        {yTicks.map((t) => {
          const y = yForVal(t);
          return (
            <g key={t}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="#e2e8f0"
                strokeWidth={1}
              />
              <text
                x={padLeft - 8}
                y={y + 3.5}
                textAnchor="end"
                fontSize={10}
                fill="#64748b"
              >
                {Math.round(t * 100)}%
              </text>
            </g>
          );
        })}

        {/* Shaded uncertainty band */}
        {bandPolygon && (
          <polygon
            points={bandPolygon}
            fill="#f59e0b"
            fillOpacity={0.22}
          />
        )}

        {/* Per-slice gap bars in binned mode so widest-work slices jump out visually */}
        {mode === 'binned' &&
          coords.map((c, idx) => {
            const isWidest = idx === widestGapIdx && c.pt.gap > 0;
            const barW = Math.max(4, Math.min(18, (plotW / coords.length) * 0.48));
            const topY = Math.min(c.yMax, c.yMin);
            const h = Math.max(2, Math.abs(c.yMin - c.yMax));
            return (
              <rect
                key={`bar-${idx}`}
                x={c.x - barW / 2}
                y={topY}
                width={barW}
                height={h}
                rx={2}
                fill={isWidest ? '#d97706' : '#f59e0b'}
                fillOpacity={isWidest ? 0.55 : 0.25}
                stroke={isWidest ? '#b45309' : 'none'}
                strokeWidth={isWidest ? 1.2 : 0}
              />
            );
          })}

        {/* Upper & Lower bound curves */}
        {coords.length >= 2 && (
          <>
            <path
              d={upperPath}
              fill="none"
              stroke="#d97706"
              strokeWidth={2.2}
              strokeLinejoin="round"
            />
            <path
              d={lowerPath}
              fill="none"
              stroke="#2457c5"
              strokeWidth={2.2}
              strokeLinejoin="round"
            />
          </>
        )}

        {/* Active vertical crosshair */}
        {active && (
          <line
            x1={active.x}
            y1={padTop}
            x2={active.x}
            y2={padTop + plotH}
            stroke="#94a3b8"
            strokeWidth={1}
            strokeDasharray="3 3"
          />
        )}

        {/* Points & generous hit strips */}
        {coords.map((c, idx) => {
          const isActive = idx === activeIdx;
          const isWidest = idx === widestGapIdx && c.pt.gap > 0;
          const prevX = idx > 0 ? (coords[idx - 1].x + c.x) / 2 : padLeft;
          const nextX =
            idx < coords.length - 1 ? (c.x + coords[idx + 1].x) / 2 : width - padRight;

          return (
            <g
              key={idx}
              onMouseEnter={() => setHoverIdx(idx)}
              style={{ cursor: 'crosshair' }}
            >
              <rect
                x={prevX}
                y={padTop}
                width={Math.max(6, nextX - prevX)}
                height={plotH}
                fill="transparent"
              />
              <circle
                cx={c.x}
                cy={c.yMax}
                r={isActive ? 4.5 : isWidest ? 3.5 : 2.3}
                fill="#d97706"
                stroke="#fff"
                strokeWidth={1.2}
              />
              <circle
                cx={c.x}
                cy={c.yMin}
                r={isActive ? 4.5 : isWidest ? 3.5 : 2.3}
                fill="#2457c5"
                stroke="#fff"
                strokeWidth={1.2}
              />
            </g>
          );
        })}

        {/* X-axis ticks */}
        {Array.from(new Set(xTickIndices)).map((idx) => {
          const c = coords[idx];
          if (!c) return null;
          const label =
            mode === 'cumulative'
              ? `#${(startOffset + c.pt.endIndex + 1).toLocaleString()}`
              : `#${(startOffset + c.pt.startIndex + 1).toLocaleString()}–${(startOffset + c.pt.endIndex + 1).toLocaleString()}`;
          return (
            <text
              key={`xt-${idx}`}
              x={c.x}
              y={height - 10}
              textAnchor="middle"
              fontSize={9.5}
              fill="#64748b"
            >
              {label}
            </text>
          );
        })}
      </svg>

      {active && (
        <div className="evolution-readout">
          <div>
            <strong>
              {mode === 'cumulative'
                ? `Prefix #${(startOffset + 1).toLocaleString()} – #${(startOffset + active.pt.endIndex + 1).toLocaleString()}`
                : `Slice #${(startOffset + active.pt.startIndex + 1).toLocaleString()} – #${(startOffset + active.pt.endIndex + 1).toLocaleString()}`}
            </strong>{' '}
            <span className="muted">({active.pt.count.toLocaleString()} pres.)</span>
            {activeIdx === widestGapIdx && active.pt.gap > 0 && hoverIdx === null && (
              <span className="muted" style={{ marginLeft: 6, fontSize: '0.8rem' }}>
                · widest gap
              </span>
            )}
          </div>
          <div className="flex-row" style={{ gap: '0.85rem', fontSize: '0.84rem' }}>
            <span>
              Lower: <strong>{formatPct(active.pt.efficiencyMin)}</strong> (
              {active.pt.provablyDistinctCount})
            </span>
            <span>
              Upper: <strong>{formatPct(active.pt.efficiencyMax)}</strong> (
              {active.pt.knownClassCount})
            </span>
            <span>
              Gap:{' '}
              <strong style={{ color: active.pt.gap > 0 ? '#b45309' : '#166534' }}>
                {formatPct(active.pt.gap)}
              </strong>{' '}
              ({active.pt.knownClassCount - active.pt.provablyDistinctCount} unresolved)
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
