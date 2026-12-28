import { useMemo, useState } from 'react';
import {
  decodeStandardId,
  formatStandardPresentation,
} from '../math/representation/standardId';
import type { SampledClassSummary } from '../math/graph/statistics';
import { buildClassHref, navigateTo } from '../state/router';

type BubbleItem =
  | {
      kind: 'single';
      key: string;
      radius: number;
      cls: SampledClassSummary;
    }
  | {
      kind: 'group';
      key: string;
      radius: number;
      classSize: number;
      classCount: number;
      totalPresentations: number;
      classes: SampledClassSummary[];
    };

interface PlacedBubble {
  item: BubbleItem;
  x: number;
  y: number;
}

const MAX_INDIVIDUAL_BUBBLES = 36;
const MAX_TIER_UNGROUPED = 14;

function packCircles(items: readonly BubbleItem[]): {
  placed: PlacedBubble[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} {
  const sorted = items.slice().sort((a, b) => b.radius - a.radius);
  const placed: PlacedBubble[] = [];
  const pad = 5;

  for (const item of sorted) {
    if (placed.length === 0) {
      placed.push({ item, x: 0, y: 0 });
      continue;
    }

    let bestX = 0;
    let bestY = 0;
    let found = false;
    // Archimedean spiral search for tight, deterministic non-overlapping placement
    const maxSteps = 2200;
    for (let step = 1; step <= maxSteps; step++) {
      const angle = step * 0.34;
      const dist = 3.2 * Math.sqrt(step) * 2.2;
      // Slightly wider horizontal aspect ratio (1.55:1) to fit landscape cards nicely
      const x = dist * Math.cos(angle) * 1.45;
      const y = dist * Math.sin(angle) * 0.88;
      let overlaps = false;
      for (let j = 0; j < placed.length; j++) {
        const other = placed[j];
        const dx = x - other.x;
        const dy = y - other.y;
        const minDist = item.radius + other.item.radius + pad;
        if (dx * dx + dy * dy < minDist * minDist) {
          overlaps = true;
          break;
        }
      }
      if (!overlaps) {
        bestX = x;
        bestY = y;
        found = true;
        break;
      }
    }
    if (!found) {
      bestX = placed[placed.length - 1].x + item.radius * 2 + pad;
      bestY = 0;
    }
    placed.push({ item, x: bestX, y: bestY });
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of placed) {
    minX = Math.min(minX, p.x - p.item.radius);
    maxX = Math.max(maxX, p.x + p.item.radius);
    minY = Math.min(minY, p.y - p.item.radius);
    maxY = Math.max(maxY, p.y + p.item.radius);
  }
  if (!Number.isFinite(minX)) {
    minX = -60;
    maxX = 60;
    minY = -40;
    maxY = 40;
  }
  return { placed, minX, maxX, minY, maxY };
}

function finitenessColors(finiteness: 'finite' | 'infinite' | 'unknown'): {
  fill: string;
  stroke: string;
  text: string;
} {
  switch (finiteness) {
    case 'finite':
      return { fill: '#dcfce7', stroke: '#15803d', text: '#14532d' };
    case 'infinite':
      return { fill: '#dbeafe', stroke: '#1d4ed8', text: '#1e3a8a' };
    case 'unknown':
      return { fill: '#f1f5f9', stroke: '#64748b', text: '#334155' };
  }
}

interface ClassBubbleChartProps {
  classes: readonly SampledClassSummary[];
  wordStyle: 'case' | 'inverse';
}

export function ClassBubbleChart({ classes, wordStyle }: ClassBubbleChartProps) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [expandedGroupSize, setExpandedGroupSize] = useState<number | null>(null);

  const { bubbles, layout } = useMemo(() => {
    if (classes.length === 0) {
      return {
        bubbles: [] as BubbleItem[],
        layout: packCircles([]),
      };
    }

    // Group classes by sampleCount (size) from largest to smallest
    const bySize = new Map<number, SampledClassSummary[]>();
    for (const c of classes) {
      let arr = bySize.get(c.sampleCount);
      if (!arr) {
        arr = [];
        bySize.set(c.sampleCount, arr);
      }
      arr.push(c);
    }
    const sizesDesc = Array.from(bySize.keys()).sort((a, b) => b - a);
    const maxSingleSize = sizesDesc[0] ?? 1;

    const singleRadius = (size: number): number => {
      if (maxSingleSize <= 1) return 18;
      // Area proportional to class size, clamped to [14, 52]
      const ratio = Math.sqrt(size / maxSingleSize);
      return Math.max(14, Math.min(52, 14 + ratio * 38));
    };

    const items: BubbleItem[] = [];
    let individualUsed = 0;

    for (const size of sizesDesc) {
      const tier = bySize.get(size)!;
      const fitsIndividually =
        tier.length <= MAX_TIER_UNGROUPED &&
        individualUsed + tier.length <= MAX_INDIVIDUAL_BUBBLES;

      if (fitsIndividually) {
        for (const cls of tier) {
          items.push({
            kind: 'single',
            key: `single:${cls.componentId}`,
            radius: singleRadius(cls.sampleCount),
            cls,
          });
        }
        individualUsed += tier.length;
      } else {
        const totalPresentations = tier.length * size;
        // Scale grouped summary bubble sublinearly so it feels substantial without eclipsing big classes
        const radius = Math.max(
          28,
          Math.min(56, 26 + Math.log10(tier.length + 1) * 9.5 + Math.sqrt(size) * 2.2)
        );
        items.push({
          kind: 'group',
          key: `group:${size}`,
          radius,
          classSize: size,
          classCount: tier.length,
          totalPresentations,
          classes: tier,
        });
      }
    }

    return {
      bubbles: items,
      layout: packCircles(items),
    };
  }, [classes]);

  const hoveredItem = useMemo(
    () => bubbles.find((b) => b.key === hoveredKey) ?? null,
    [bubbles, hoveredKey]
  );

  const expandedGroup = useMemo(() => {
    if (expandedGroupSize === null) return null;
    const found = bubbles.find(
      (b): b is Extract<BubbleItem, { kind: 'group' }> =>
        b.kind === 'group' && b.classSize === expandedGroupSize
    );
    return found ?? null;
  }, [bubbles, expandedGroupSize]);

  if (classes.length === 0) return null;

  const pad = 16;
  const vbX = layout.minX - pad;
  const vbY = layout.minY - pad;
  const vbW = Math.max(240, layout.maxX - layout.minX + pad * 2);
  const vbH = Math.max(140, layout.maxY - layout.minY + pad * 2);

  const formatRep = (id: string): string => {
    try {
      return formatStandardPresentation(decodeStandardId(id), wordStyle);
    } catch {
      return id;
    }
  };

  return (
    <div className="bubble-chart-container">
      <div className="bubble-legend">
        <span className="bubble-legend-item">
          <span className="bubble-swatch" style={{ background: '#dbeafe', borderColor: '#1d4ed8' }} />
          Infinite class
        </span>
        <span className="bubble-legend-item">
          <span className="bubble-swatch" style={{ background: '#dcfce7', borderColor: '#15803d' }} />
          Finite class
        </span>
        <span className="bubble-legend-item">
          <span className="bubble-swatch" style={{ background: '#f1f5f9', borderColor: '#64748b' }} />
          Unknown finiteness
        </span>
        <span className="bubble-legend-item">
          <span
            className="bubble-swatch"
            style={{
              background: '#fef3c7',
              borderColor: '#b45309',
              borderStyle: 'dashed',
            }}
          />
          Multi-class summary bubble
        </span>
      </div>

      <svg
        viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
        className="bubble-chart-svg"
        role="img"
        aria-label="Isomorphism classes bubble visualization"
      >
        {layout.placed.map(({ item, x, y }) => {
          const isHovered = hoveredKey === item.key;

          if (item.kind === 'single') {
            const colors = finitenessColors(item.cls.finiteness);
            const r = item.radius;
            const shortId =
              item.cls.standardRepresentativeId.length > 9
                ? `${item.cls.standardRepresentativeId.slice(0, 8)}…`
                : item.cls.standardRepresentativeId;

            return (
              <g
                key={item.key}
                className="bubble-node"
                transform={`translate(${x}, ${y})`}
                onMouseEnter={() => setHoveredKey(item.key)}
                onMouseLeave={() => setHoveredKey(null)}
                onClick={() => navigateTo(buildClassHref(item.cls.standardRepresentativeId))}
              >
                <circle
                  r={isHovered ? r + 2 : r}
                  fill={colors.fill}
                  stroke={colors.stroke}
                  strokeWidth={isHovered ? 2.6 : 1.6}
                />
                {r >= 22 ? (
                  <>
                    <text
                      y={-3}
                      textAnchor="middle"
                      fontSize={Math.min(13, r * 0.42)}
                      fontWeight={700}
                      fill={colors.text}
                    >
                      {item.cls.sampleCount}
                    </text>
                    <text
                      y={10}
                      textAnchor="middle"
                      fontSize={Math.min(9.5, r * 0.28)}
                      fontFamily="var(--mono)"
                      fill={colors.text}
                      opacity={0.85}
                    >
                      {shortId}
                    </text>
                  </>
                ) : (
                  <text
                    dy="0.34em"
                    textAnchor="middle"
                    fontSize={Math.min(11, r * 0.6)}
                    fontWeight={700}
                    fill={colors.text}
                  >
                    {item.cls.sampleCount}
                  </text>
                )}
              </g>
            );
          }

          // Multi-class summary bubble (depicts many classes of the same size)
          const r = item.radius;
          const isExpanded = expandedGroupSize === item.classSize;
          // Decorative inner mini-dots suggesting many packed classes inside
          const dotAngles = [0, 1, 2, 3, 4, 5, 6, 7];

          return (
            <g
              key={item.key}
              className="bubble-node bubble-node-group"
              transform={`translate(${x}, ${y})`}
              onMouseEnter={() => setHoveredKey(item.key)}
              onMouseLeave={() => setHoveredKey(null)}
              onClick={() =>
                setExpandedGroupSize((prev) =>
                  prev === item.classSize ? null : item.classSize
                )
              }
            >
              <circle
                r={isHovered || isExpanded ? r + 2.5 : r}
                fill="#fffbeb"
                stroke="#b45309"
                strokeWidth={isHovered || isExpanded ? 2.5 : 1.7}
                strokeDasharray="5 3"
              />
              {dotAngles.map((idx) => {
                const a = (idx * Math.PI * 2) / dotAngles.length;
                const dr = r * 0.72;
                return (
                  <circle
                    key={idx}
                    cx={Math.cos(a) * dr}
                    cy={Math.sin(a) * dr}
                    r={2.1}
                    fill="#d97706"
                    opacity={0.35}
                  />
                );
              })}
              <text
                y={-5}
                textAnchor="middle"
                fontSize={Math.min(12.5, r * 0.3)}
                fontWeight={700}
                fill="#92400e"
              >
                {item.classCount.toLocaleString()}×
              </text>
              <text
                y={9}
                textAnchor="middle"
                fontSize={Math.min(10.5, r * 0.25)}
                fontWeight={600}
                fill="#92400e"
              >
                size {item.classSize}
              </text>
              {r >= 38 && (
                <text
                  y={21}
                  textAnchor="middle"
                  fontSize={8.5}
                  fill="#b45309"
                  opacity={0.85}
                >
                  ({item.totalPresentations.toLocaleString()} pres.)
                </text>
              )}
            </g>
          );
        })}
      </svg>

      <div className="bubble-status-bar muted">
        {hoveredItem ? (
          hoveredItem.kind === 'single' ? (
            <span>
              Class <strong>{hoveredItem.cls.standardRepresentativeId}</strong> (
              <span className="math-expr" style={{ fontSize: '0.84rem' }}>
                {formatRep(hoveredItem.cls.standardRepresentativeId)}
              </span>
              ) · <strong>{hoveredItem.cls.sampleCount}</strong>{' '}
              {hoveredItem.cls.sampleCount === 1 ? 'presentation' : 'presentations'} in sample ·
              G/[G,G] = <code>{hoveredItem.cls.abelianization}</code> ·{' '}
              {hoveredItem.cls.finiteness} (click to open class page)
            </span>
          ) : (
            <span>
              <strong>Multi-class summary bubble:</strong> depicts{' '}
              <strong>{hoveredItem.classCount.toLocaleString()}</strong> distinct classes of size{' '}
              <strong>{hoveredItem.classSize}</strong> ({hoveredItem.totalPresentations.toLocaleString()}{' '}
              total presentations in sample). Click to browse examples.
            </span>
          )
        ) : (
          <span>
            Each ball represents an isomorphism class sized by member count in this sample. Large
            counts of small classes are grouped into dashed summary bubbles. Click any ball to inspect.
          </span>
        )}
      </div>

      {expandedGroup && (
        <div className="bubble-group-drawer">
          <div className="flex-between" style={{ marginBottom: '0.5rem' }}>
            <strong>
              {expandedGroup.classCount.toLocaleString()} classes of size {expandedGroup.classSize}{' '}
              ({expandedGroup.totalPresentations.toLocaleString()} presentations)
            </strong>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setExpandedGroupSize(null)}
            >
              Close
            </button>
          </div>
          <div className="chips" style={{ marginTop: 0 }}>
            {expandedGroup.classes.slice(0, 40).map((cls) => (
              <a
                key={cls.componentId}
                href={buildClassHref(cls.standardRepresentativeId)}
                className="chip"
                title={`G/[G,G] = ${cls.abelianization} (${cls.finiteness})`}
              >
                {cls.standardRepresentativeId}
              </a>
            ))}
            {expandedGroup.classes.length > 40 && (
              <span className="muted" style={{ fontSize: '0.8rem', alignSelf: 'center' }}>
                +{expandedGroup.classes.length - 40} more
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
