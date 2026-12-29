import { useMemo, useState } from 'react';
import {
  decodeStandardId,
  formatStandardPresentation,
} from '../math/representation/standardId';
import type {
  BubbleBooleanInvariantProperty,
  InvariantStatusValue,
  PotentialIsomorphismPair,
  SampledClassSummary,
} from '../math/graph/statistics';
import { buildClassHref, buildConnectHref, navigateTo } from '../state/router';

export type BubbleColorInvariant =
  | BubbleBooleanInvariantProperty
  | 'abelianization';

interface BubbleColorScheme {
  fill: string;
  stroke: string;
  text: string;
}

interface BooleanInvariantConfig {
  key: BubbleBooleanInvariantProperty;
  label: string;
  trueLabel: string;
  falseLabel: string;
  unknownLabel: string;
  trueColors: BubbleColorScheme;
  falseColors: BubbleColorScheme;
  unknownColors: BubbleColorScheme;
}

const GREEN_SCHEME: BubbleColorScheme = {
  fill: '#dcfce7',
  stroke: '#15803d',
  text: '#14532d',
};

const BLUE_SCHEME: BubbleColorScheme = {
  fill: '#dbeafe',
  stroke: '#1d4ed8',
  text: '#1e3a8a',
};

const ROSE_SCHEME: BubbleColorScheme = {
  fill: '#ffe4e6',
  stroke: '#be123c',
  text: '#881337',
};

const SLATE_SCHEME: BubbleColorScheme = {
  fill: '#f1f5f9',
  stroke: '#64748b',
  text: '#334155',
};

const ABELIANIZATION_PALETTE: readonly BubbleColorScheme[] = [
  { fill: '#dbeafe', stroke: '#1d4ed8', text: '#1e3a8a' },
  { fill: '#dcfce7', stroke: '#15803d', text: '#14532d' },
  { fill: '#ede9fe', stroke: '#6d28d9', text: '#4c1d95' },
  { fill: '#ffedd5', stroke: '#c2410c', text: '#7c2d12' },
  { fill: '#fce7f3', stroke: '#be185d', text: '#831843' },
  { fill: '#cffafe', stroke: '#0e7490', text: '#164e63' },
  { fill: '#fef9c3', stroke: '#a16207', text: '#713f12' },
];

const BOOLEAN_INVARIANT_CONFIGS: Record<
  BubbleBooleanInvariantProperty,
  BooleanInvariantConfig
> = {
  finite: {
    key: 'finite',
    label: 'Finiteness (Finite / Infinite)',
    trueLabel: 'Finite',
    falseLabel: 'Infinite',
    unknownLabel: 'Unknown finiteness',
    trueColors: GREEN_SCHEME,
    falseColors: BLUE_SCHEME,
    unknownColors: SLATE_SCHEME,
  },
  abelian: {
    key: 'abelian',
    label: 'Abelian',
    trueLabel: 'Abelian',
    falseLabel: 'Non-abelian',
    unknownLabel: 'Unknown',
    trueColors: GREEN_SCHEME,
    falseColors: ROSE_SCHEME,
    unknownColors: SLATE_SCHEME,
  },
  free: {
    key: 'free',
    label: 'Free',
    trueLabel: 'Free',
    falseLabel: 'Non-free',
    unknownLabel: 'Unknown',
    trueColors: GREEN_SCHEME,
    falseColors: ROSE_SCHEME,
    unknownColors: SLATE_SCHEME,
  },
  nilpotent: {
    key: 'nilpotent',
    label: 'Nilpotent',
    trueLabel: 'Nilpotent',
    falseLabel: 'Non-nilpotent',
    unknownLabel: 'Unknown',
    trueColors: GREEN_SCHEME,
    falseColors: ROSE_SCHEME,
    unknownColors: SLATE_SCHEME,
  },
  solvable: {
    key: 'solvable',
    label: 'Solvable',
    trueLabel: 'Solvable',
    falseLabel: 'Non-solvable',
    unknownLabel: 'Unknown',
    trueColors: GREEN_SCHEME,
    falseColors: ROSE_SCHEME,
    unknownColors: SLATE_SCHEME,
  },
  perfect: {
    key: 'perfect',
    label: 'Perfect (G = [G,G])',
    trueLabel: 'Perfect',
    falseLabel: 'Non-perfect',
    unknownLabel: 'Unknown',
    trueColors: GREEN_SCHEME,
    falseColors: BLUE_SCHEME,
    unknownColors: SLATE_SCHEME,
  },
  trivial: {
    key: 'trivial',
    label: 'Trivial (|G| = 1)',
    trueLabel: 'Trivial',
    falseLabel: 'Non-trivial',
    unknownLabel: 'Unknown',
    trueColors: GREEN_SCHEME,
    falseColors: BLUE_SCHEME,
    unknownColors: SLATE_SCHEME,
  },
  has_finite_index_subgroup: {
    key: 'has_finite_index_subgroup',
    label: 'Proper finite-index subgroup',
    trueLabel: 'Has finite-index subgroup',
    falseLabel: 'No proper finite-index subgroup',
    unknownLabel: 'Unknown',
    trueColors: GREEN_SCHEME,
    falseColors: ROSE_SCHEME,
    unknownColors: SLATE_SCHEME,
  },
};

const COLOR_OPTIONS: ReadonlyArray<{ value: BubbleColorInvariant; label: string }> = [
  { value: 'finite', label: 'Finiteness (Finite / Infinite)' },
  { value: 'abelian', label: 'Abelian' },
  { value: 'free', label: 'Free' },
  { value: 'nilpotent', label: 'Nilpotent' },
  { value: 'solvable', label: 'Solvable' },
  { value: 'perfect', label: 'Perfect (G = [G,G])' },
  { value: 'trivial', label: 'Trivial (|G| = 1)' },
  { value: 'has_finite_index_subgroup', label: 'Proper finite-index subgroup' },
  { value: 'abelianization', label: 'Abelianization G/[G,G]' },
];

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

interface AggregatedBubbleEdge {
  key: string;
  sourceBubbleKey: string;
  targetBubbleKey: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  isDirectSinglePair: boolean;
  pairs: PotentialIsomorphismPair[];
}

const MAX_INDIVIDUAL_BUBBLES = 36;
const MAX_TIER_UNGROUPED = 14;
const MAX_RENDERED_BUBBLE_EDGES = 120;

function packCircles(items: readonly BubbleItem[]): {
  placed: PlacedBubble[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} {
  const sorted = items.slice().sort((a, b) => b.radius - a.radius);
  const placed: PlacedBubble[] = [];
  const pad = 6;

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

function getClassStatusForProperty(
  cls: SampledClassSummary,
  prop: BubbleBooleanInvariantProperty
): InvariantStatusValue {
  if (cls.invariantStatuses && cls.invariantStatuses[prop]) {
    return cls.invariantStatuses[prop];
  }
  if (prop === 'finite') {
    return cls.finiteness === 'finite'
      ? 'ProvenTrue'
      : cls.finiteness === 'infinite'
        ? 'ProvenFalse'
        : 'Unknown';
  }
  return 'Unknown';
}

interface ClassBubbleChartProps {
  classes: readonly SampledClassSummary[];
  potentiallyIsomorphicPairs?: readonly PotentialIsomorphismPair[];
  totalPotentiallyIsomorphicPairs?: number;
  wordStyle: 'case' | 'inverse';
}

export function ClassBubbleChart({
  classes,
  potentiallyIsomorphicPairs = [],
  totalPotentiallyIsomorphicPairs,
  wordStyle,
}: ClassBubbleChartProps) {
  const [colorBy, setColorBy] = useState<BubbleColorInvariant>('finite');
  const [showEdges, setShowEdges] = useState(true);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [hoveredEdgeKey, setHoveredEdgeKey] = useState<string | null>(null);
  const [expandedGroupSize, setExpandedGroupSize] = useState<number | null>(null);
  const [expandedEdgeKey, setExpandedEdgeKey] = useState<string | null>(null);

  const effectiveTotalPairs =
    totalPotentiallyIsomorphicPairs ?? potentiallyIsomorphicPairs.length;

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

  // Categorical color map for abelianization mode (top 7 abelianizations by class count)
  const abelianizationColorInfo = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of classes) {
      counts.set(c.abelianization, (counts.get(c.abelianization) ?? 0) + 1);
    }
    const sorted = Array.from(counts.entries()).sort(
      (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)
    );
    const map = new Map<string, BubbleColorScheme>();
    const topEntries: Array<{ label: string; count: number; colors: BubbleColorScheme }> = [];
    let otherCount = 0;
    for (let i = 0; i < sorted.length; i++) {
      const [label, count] = sorted[i];
      if (i < ABELIANIZATION_PALETTE.length) {
        const colors = ABELIANIZATION_PALETTE[i];
        map.set(label, colors);
        topEntries.push({ label, count, colors });
      } else {
        otherCount += count;
      }
    }
    return { map, topEntries, otherCount };
  }, [classes]);

  // Legend counts for boolean invariants
  const booleanLegendCounts = useMemo(() => {
    if (colorBy === 'abelianization') return null;
    let trueCount = 0;
    let falseCount = 0;
    let unknownCount = 0;
    for (const c of classes) {
      const st = getClassStatusForProperty(c, colorBy);
      if (st === 'ProvenTrue') trueCount++;
      else if (st === 'ProvenFalse') falseCount++;
      else unknownCount++;
    }
    return { trueCount, falseCount, unknownCount };
  }, [classes, colorBy]);

  // Map componentId -> placed bubble and aggregate potentially isomorphic edges
  const { bubbleEdges, intraGroupPairsByKey, edgesTruncated } = useMemo(() => {
    const placedByKey = new Map<string, PlacedBubble>();
    const bubbleKeyByComponentId = new Map<string, string>();
    for (const pb of layout.placed) {
      placedByKey.set(pb.item.key, pb);
      if (pb.item.kind === 'single') {
        bubbleKeyByComponentId.set(pb.item.cls.componentId, pb.item.key);
      } else {
        for (const cls of pb.item.classes) {
          bubbleKeyByComponentId.set(cls.componentId, pb.item.key);
        }
      }
    }

    const edgeMap = new Map<string, AggregatedBubbleEdge>();
    const intraMap = new Map<string, PotentialIsomorphismPair[]>();

    for (const pair of potentiallyIsomorphicPairs) {
      const keyA = bubbleKeyByComponentId.get(pair.sourceComponentId);
      const keyB = bubbleKeyByComponentId.get(pair.targetComponentId);
      if (!keyA || !keyB) continue;

      if (keyA === keyB) {
        let list = intraMap.get(keyA);
        if (!list) {
          list = [];
          intraMap.set(keyA, list);
        }
        list.push(pair);
        continue;
      }

      const [lo, hi] = keyA < keyB ? [keyA, keyB] : [keyB, keyA];
      const eKey = `${lo}||${hi}`;
      let edge = edgeMap.get(eKey);
      if (!edge) {
        const pbA = placedByKey.get(lo)!;
        const pbB = placedByKey.get(hi)!;
        edge = {
          key: eKey,
          sourceBubbleKey: lo,
          targetBubbleKey: hi,
          x1: pbA.x,
          y1: pbA.y,
          x2: pbB.x,
          y2: pbB.y,
          isDirectSinglePair:
            pbA.item.kind === 'single' && pbB.item.kind === 'single',
          pairs: [],
        };
        edgeMap.set(eKey, edge);
      }
      edge.pairs.push(pair);
    }

    const allEdges = Array.from(edgeMap.values()).sort((a, b) => {
      // Prioritize direct single-to-single edges first, then largest pair count
      if (a.isDirectSinglePair !== b.isDirectSinglePair) {
        return a.isDirectSinglePair ? -1 : 1;
      }
      return b.pairs.length - a.pairs.length;
    });

    const truncated = allEdges.length > MAX_RENDERED_BUBBLE_EDGES;
    return {
      bubbleEdges: truncated
        ? allEdges.slice(0, MAX_RENDERED_BUBBLE_EDGES)
        : allEdges,
      intraGroupPairsByKey: intraMap,
      edgesTruncated: truncated,
    };
  }, [layout.placed, potentiallyIsomorphicPairs]);

  const hoveredItem = useMemo(
    () => bubbles.find((b) => b.key === hoveredKey) ?? null,
    [bubbles, hoveredKey]
  );

  const hoveredEdge = useMemo(
    () => bubbleEdges.find((e) => e.key === hoveredEdgeKey) ?? null,
    [bubbleEdges, hoveredEdgeKey]
  );

  const expandedGroup = useMemo(() => {
    if (expandedGroupSize === null) return null;
    const found = bubbles.find(
      (b): b is Extract<BubbleItem, { kind: 'group' }> =>
        b.kind === 'group' && b.classSize === expandedGroupSize
    );
    return found ?? null;
  }, [bubbles, expandedGroupSize]);

  const expandedEdge = useMemo(() => {
    if (!expandedEdgeKey) return null;
    return bubbleEdges.find((e) => e.key === expandedEdgeKey) ?? null;
  }, [bubbleEdges, expandedEdgeKey]);

  const getSingleColors = (cls: SampledClassSummary): BubbleColorScheme => {
    if (colorBy === 'abelianization') {
      return abelianizationColorInfo.map.get(cls.abelianization) ?? SLATE_SCHEME;
    }
    const cfg = BOOLEAN_INVARIANT_CONFIGS[colorBy];
    const st = getClassStatusForProperty(cls, colorBy);
    if (st === 'ProvenTrue') return cfg.trueColors;
    if (st === 'ProvenFalse') return cfg.falseColors;
    return cfg.unknownColors;
  };

  const describeClassInvariant = (cls: SampledClassSummary): string => {
    if (colorBy === 'abelianization') {
      return `G/[G,G] = ${cls.abelianization}`;
    }
    const cfg = BOOLEAN_INVARIANT_CONFIGS[colorBy];
    const st = getClassStatusForProperty(cls, colorBy);
    if (st === 'ProvenTrue') return cfg.trueLabel;
    if (st === 'ProvenFalse') return cfg.falseLabel;
    return cfg.unknownLabel;
  };

  const describeGroupInvariantBreakdown = (
    groupClasses: readonly SampledClassSummary[]
  ): string => {
    if (colorBy === 'abelianization') {
      const uniqueAbs = new Set(groupClasses.map((c) => c.abelianization));
      return `${uniqueAbs.size} distinct abelianization${uniqueAbs.size === 1 ? '' : 's'}`;
    }
    const cfg = BOOLEAN_INVARIANT_CONFIGS[colorBy];
    let t = 0;
    let f = 0;
    let u = 0;
    for (const c of groupClasses) {
      const st = getClassStatusForProperty(c, colorBy);
      if (st === 'ProvenTrue') t++;
      else if (st === 'ProvenFalse') f++;
      else u++;
    }
    const parts: string[] = [];
    if (t > 0) parts.push(`${t} ${cfg.trueLabel}`);
    if (f > 0) parts.push(`${f} ${cfg.falseLabel}`);
    if (u > 0) parts.push(`${u} ${cfg.unknownLabel}`);
    return parts.join(', ');
  };

  if (classes.length === 0) return null;

  const pad = 18;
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

  const activeBoolCfg =
    colorBy === 'abelianization' ? null : BOOLEAN_INVARIANT_CONFIGS[colorBy];

  return (
    <div className="bubble-chart-container">
      <div className="bubble-controls-bar">
        <label className="selector-field muted" style={{ fontSize: '0.84rem' }}>
          <span>Color by</span>
          <select
            className="select"
            style={{ width: 225, padding: '0.32rem 0.55rem', fontSize: '0.84rem' }}
            value={colorBy}
            onChange={(e) => setColorBy(e.target.value as BubbleColorInvariant)}
            aria-label="Color bubbles by invariant"
          >
            {COLOR_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <div className="flex-row" style={{ gap: '0.6rem' }}>
          <label className="bubble-edge-toggle">
            <input
              type="checkbox"
              checked={showEdges}
              onChange={(e) => setShowEdges(e.target.checked)}
            />
            <span>Potential ≅ edges</span>
          </label>
          <span
            className="muted"
            style={{ fontSize: '0.82rem' }}
            title={
              effectiveTotalPairs === 0
                ? 'Every pair of known classes in this sample is provably non-isomorphic by invariants'
                : 'Pairs of distinct known classes with no conflicting invariants (could potentially collapse)'
            }
          >
            {effectiveTotalPairs === 0
              ? '0 open pairs'
              : `${effectiveTotalPairs.toLocaleString()} open ${
                  effectiveTotalPairs === 1 ? 'pair' : 'pairs'
                }`}
          </span>
        </div>
      </div>

      <div className="bubble-legend">
        {activeBoolCfg && booleanLegendCounts ? (
          <>
            {colorBy === 'finite' ? (
              <>
                <span className="bubble-legend-item">
                  <span
                    className="bubble-swatch"
                    style={{
                      background: activeBoolCfg.falseColors.fill,
                      borderColor: activeBoolCfg.falseColors.stroke,
                    }}
                  />
                  {activeBoolCfg.falseLabel} ({booleanLegendCounts.falseCount})
                </span>
                <span className="bubble-legend-item">
                  <span
                    className="bubble-swatch"
                    style={{
                      background: activeBoolCfg.trueColors.fill,
                      borderColor: activeBoolCfg.trueColors.stroke,
                    }}
                  />
                  {activeBoolCfg.trueLabel} ({booleanLegendCounts.trueCount})
                </span>
              </>
            ) : (
              <>
                <span className="bubble-legend-item">
                  <span
                    className="bubble-swatch"
                    style={{
                      background: activeBoolCfg.trueColors.fill,
                      borderColor: activeBoolCfg.trueColors.stroke,
                    }}
                  />
                  {activeBoolCfg.trueLabel} ({booleanLegendCounts.trueCount})
                </span>
                <span className="bubble-legend-item">
                  <span
                    className="bubble-swatch"
                    style={{
                      background: activeBoolCfg.falseColors.fill,
                      borderColor: activeBoolCfg.falseColors.stroke,
                    }}
                  />
                  {activeBoolCfg.falseLabel} ({booleanLegendCounts.falseCount})
                </span>
              </>
            )}
            <span className="bubble-legend-item">
              <span
                className="bubble-swatch"
                style={{
                  background: activeBoolCfg.unknownColors.fill,
                  borderColor: activeBoolCfg.unknownColors.stroke,
                }}
              />
              {activeBoolCfg.unknownLabel} ({booleanLegendCounts.unknownCount})
            </span>
          </>
        ) : (
          <>
            {abelianizationColorInfo.topEntries.map((entry) => (
              <span key={entry.label} className="bubble-legend-item">
                <span
                  className="bubble-swatch"
                  style={{
                    background: entry.colors.fill,
                    borderColor: entry.colors.stroke,
                  }}
                />
                <code>{entry.label}</code> ({entry.count})
              </span>
            ))}
            {abelianizationColorInfo.otherCount > 0 && (
              <span className="bubble-legend-item">
                <span
                  className="bubble-swatch"
                  style={{
                    background: SLATE_SCHEME.fill,
                    borderColor: SLATE_SCHEME.stroke,
                  }}
                />
                Other ({abelianizationColorInfo.otherCount})
              </span>
            )}
          </>
        )}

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

        {showEdges && effectiveTotalPairs > 0 && (
          <span className="bubble-legend-item">
            <span className="bubble-edge-swatch" />
            Potentially isomorphic (click edge to link)
          </span>
        )}
      </div>

      <svg
        viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
        className="bubble-chart-svg"
        role="img"
        aria-label="Isomorphism classes bubble visualization"
      >
        {/* Potential isomorphism edges rendered beneath bubbles */}
        {showEdges && bubbleEdges.length > 0 && (
          <g className="bubble-edges-layer">
            {bubbleEdges.map((edge) => {
              const isEdgeHovered = hoveredEdgeKey === edge.key;
              const isEdgeExpanded = expandedEdgeKey === edge.key;
              const isIncidentToHoveredBubble =
                hoveredKey !== null &&
                (edge.sourceBubbleKey === hoveredKey ||
                  edge.targetBubbleKey === hoveredKey);
              const dimmed =
                (hoveredKey !== null && !isIncidentToHoveredBubble) ||
                (hoveredEdgeKey !== null && !isEdgeHovered);
              const highlighted =
                isEdgeHovered || isEdgeExpanded || isIncidentToHoveredBubble;
              const mx = (edge.x1 + edge.x2) / 2;
              const my = (edge.y1 + edge.y2) / 2;

              return (
                <g
                  key={edge.key}
                  className="bubble-edge"
                  onMouseEnter={() => setHoveredEdgeKey(edge.key)}
                  onMouseLeave={() => setHoveredEdgeKey(null)}
                  onClick={() => {
                    if (edge.isDirectSinglePair && edge.pairs.length === 1) {
                      const p = edge.pairs[0];
                      navigateTo(buildConnectHref(p.sourceRepId, p.targetRepId));
                    } else {
                      setExpandedGroupSize(null);
                      setExpandedEdgeKey((prev) =>
                        prev === edge.key ? null : edge.key
                      );
                    }
                  }}
                >
                  {/* Generous invisible hit area for easy hovering/clicking */}
                  <line
                    x1={edge.x1}
                    y1={edge.y1}
                    x2={edge.x2}
                    y2={edge.y2}
                    stroke="transparent"
                    strokeWidth={12}
                  />
                  <line
                    x1={edge.x1}
                    y1={edge.y1}
                    x2={edge.x2}
                    y2={edge.y2}
                    stroke={highlighted ? '#6d28d9' : '#7c3aed'}
                    strokeWidth={
                      highlighted
                        ? Math.min(4, 2 + Math.log10(edge.pairs.length + 1))
                        : Math.min(2.8, 1.3 + Math.log10(edge.pairs.length + 1) * 0.6)
                    }
                    strokeDasharray={highlighted ? undefined : '4 3'}
                    opacity={dimmed ? 0.16 : highlighted ? 0.92 : 0.58}
                  />
                  {(edge.pairs.length > 1 || highlighted) && (
                    <g transform={`translate(${mx}, ${my})`}>
                      <rect
                        x={-13}
                        y={-8}
                        width={26}
                        height={16}
                        rx={8}
                        fill={highlighted ? '#6d28d9' : '#f5f3ff'}
                        stroke="#7c3aed"
                        strokeWidth={1}
                        opacity={dimmed ? 0.2 : 0.96}
                      />
                      <text
                        dy="0.33em"
                        textAnchor="middle"
                        fontSize={8.5}
                        fontWeight={700}
                        fill={highlighted ? '#ffffff' : '#5b21b6'}
                      >
                        {edge.pairs.length > 999
                          ? '999+'
                          : edge.pairs.length === 1
                            ? '?≅'
                            : edge.pairs.length}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>
        )}

        {layout.placed.map(({ item, x, y }) => {
          const isHovered = hoveredKey === item.key;
          const isConnectedToHoveredEdge =
            hoveredEdge !== null &&
            (hoveredEdge.sourceBubbleKey === item.key ||
              hoveredEdge.targetBubbleKey === item.key);

          if (item.kind === 'single') {
            const colors = getSingleColors(item.cls);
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
                  r={isHovered || isConnectedToHoveredEdge ? r + 2 : r}
                  fill={colors.fill}
                  stroke={isConnectedToHoveredEdge ? '#6d28d9' : colors.stroke}
                  strokeWidth={isHovered || isConnectedToHoveredEdge ? 2.6 : 1.6}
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
          const intraPairs = intraGroupPairsByKey.get(item.key) ?? [];
          const dotAngles = [0, 1, 2, 3, 4, 5, 6, 7];

          return (
            <g
              key={item.key}
              className="bubble-node bubble-node-group"
              transform={`translate(${x}, ${y})`}
              onMouseEnter={() => setHoveredKey(item.key)}
              onMouseLeave={() => setHoveredKey(null)}
              onClick={() => {
                setExpandedEdgeKey(null);
                setExpandedGroupSize((prev) =>
                  prev === item.classSize ? null : item.classSize
                );
              }}
            >
              <circle
                r={isHovered || isExpanded || isConnectedToHoveredEdge ? r + 2.5 : r}
                fill="#fffbeb"
                stroke={isConnectedToHoveredEdge ? '#6d28d9' : '#b45309'}
                strokeWidth={
                  isHovered || isExpanded || isConnectedToHoveredEdge ? 2.5 : 1.7
                }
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
              {showEdges && intraPairs.length > 0 && (
                <g transform={`translate(${r * 0.68}, ${-r * 0.68})`}>
                  <circle r={9.5} fill="#7c3aed" stroke="#ffffff" strokeWidth={1.5} />
                  <text
                    dy="0.33em"
                    textAnchor="middle"
                    fontSize={7.5}
                    fontWeight={700}
                    fill="#ffffff"
                  >
                    {intraPairs.length > 99 ? '99+' : intraPairs.length}
                  </text>
                </g>
              )}
            </g>
          );
        })}
      </svg>

      <div className="bubble-status-bar muted">
        {hoveredEdge ? (
          hoveredEdge.isDirectSinglePair && hoveredEdge.pairs.length === 1 ? (
            <span>
              <strong>Potentially isomorphic pair:</strong>{' '}
              <code>{hoveredEdge.pairs[0].sourceRepId}</code> ?≅{' '}
              <code>{hoveredEdge.pairs[0].targetRepId}</code> (G/[G,G] ={' '}
              <code>{hoveredEdge.pairs[0].abelianization}</code>) — click edge to open in Verify &amp; Link.
            </span>
          ) : (
            <span>
              <strong>{hoveredEdge.pairs.length.toLocaleString()} potentially isomorphic</strong>{' '}
              {hoveredEdge.pairs.length === 1 ? 'pair' : 'pairs'} between these bubbles — click
              edge to inspect and open in Verify &amp; Link.
            </span>
          )
        ) : hoveredItem ? (
          hoveredItem.kind === 'single' ? (
            <span>
              Class <strong>{hoveredItem.cls.standardRepresentativeId}</strong> (
              <span className="math-expr" style={{ fontSize: '0.84rem' }}>
                {formatRep(hoveredItem.cls.standardRepresentativeId)}
              </span>
              ) · <strong>{hoveredItem.cls.sampleCount}</strong>{' '}
              {hoveredItem.cls.sampleCount === 1 ? 'presentation' : 'presentations'} in sample ·{' '}
              G/[G,G] = <code>{hoveredItem.cls.abelianization}</code> ·{' '}
              <strong>{describeClassInvariant(hoveredItem.cls)}</strong> (click to open class page)
            </span>
          ) : (
            <span>
              <strong>Multi-class summary bubble:</strong> depicts{' '}
              <strong>{hoveredItem.classCount.toLocaleString()}</strong> distinct classes of size{' '}
              <strong>{hoveredItem.classSize}</strong> ({hoveredItem.totalPresentations.toLocaleString()}{' '}
              total presentations) · {describeGroupInvariantBreakdown(hoveredItem.classes)}
              {(intraGroupPairsByKey.get(hoveredItem.key)?.length ?? 0) > 0
                ? ` · ${intraGroupPairsByKey.get(hoveredItem.key)!.length.toLocaleString()} internal open pairs`
                : ''}
              . Click to browse.
            </span>
          )
        ) : (
          <span>
            Each ball represents an isomorphism class sized by member count in this sample.
            {showEdges && effectiveTotalPairs > 0
              ? ` Purple dashed edges connect classes with no conflicting invariants (${effectiveTotalPairs.toLocaleString()} open ${
                  effectiveTotalPairs === 1 ? 'pair' : 'pairs'
                }${edgesTruncated ? `; showing top ${MAX_RENDERED_BUBBLE_EDGES} bubble links` : ''}). Click any ball or edge to inspect.`
              : ' Click any ball to inspect.'}
          </span>
        )}
      </div>

      {expandedEdge && (
        <div className="bubble-edge-drawer">
          <div className="flex-between" style={{ marginBottom: '0.5rem' }}>
            <strong>
              {expandedEdge.pairs.length.toLocaleString()} potentially isomorphic{' '}
              {expandedEdge.pairs.length === 1 ? 'pair' : 'pairs'} along this link
            </strong>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setExpandedEdgeKey(null)}
            >
              Close
            </button>
          </div>
          <div className="chips" style={{ marginTop: 0 }}>
            {expandedEdge.pairs.slice(0, 30).map((p) => (
              <a
                key={`${p.sourceComponentId}||${p.targetComponentId}`}
                href={buildConnectHref(p.sourceRepId, p.targetRepId)}
                className="chip"
                title={`Open in Verify & Link (G/[G,G] = ${p.abelianization})`}
              >
                {p.sourceRepId} ?≅ {p.targetRepId}
              </a>
            ))}
            {expandedEdge.pairs.length > 30 && (
              <span className="muted" style={{ fontSize: '0.8rem', alignSelf: 'center' }}>
                +{expandedEdge.pairs.length - 30} more
              </span>
            )}
          </div>
        </div>
      )}

      {expandedGroup && (
        <div className="bubble-group-drawer">
          <div className="flex-between" style={{ marginBottom: '0.5rem' }}>
            <strong>
              {expandedGroup.classCount.toLocaleString()} classes of size {expandedGroup.classSize}{' '}
              ({expandedGroup.totalPresentations.toLocaleString()} presentations ·{' '}
              {describeGroupInvariantBreakdown(expandedGroup.classes)})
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
                title={`G/[G,G] = ${cls.abelianization} · ${describeClassInvariant(cls)}`}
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

          {(intraGroupPairsByKey.get(expandedGroup.key)?.length ?? 0) > 0 && (
            <div style={{ marginTop: '0.65rem', paddingTop: '0.55rem', borderTop: '1px solid var(--warning-border)' }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem', color: '#5b21b6' }}>
                Internal potentially isomorphic pairs ({intraGroupPairsByKey.get(expandedGroup.key)!.length.toLocaleString()}):
              </div>
              <div className="chips" style={{ marginTop: 0 }}>
                {intraGroupPairsByKey.get(expandedGroup.key)!.slice(0, 20).map((p) => (
                  <a
                    key={`${p.sourceComponentId}||${p.targetComponentId}`}
                    href={buildConnectHref(p.sourceRepId, p.targetRepId)}
                    className="chip"
                    title={`Open in Verify & Link (G/[G,G] = ${p.abelianization})`}
                  >
                    {p.sourceRepId} ?≅ {p.targetRepId}
                  </a>
                ))}
                {intraGroupPairsByKey.get(expandedGroup.key)!.length > 20 && (
                  <span className="muted" style={{ fontSize: '0.8rem', alignSelf: 'center' }}>
                    +{intraGroupPairsByKey.get(expandedGroup.key)!.length - 20} more
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
