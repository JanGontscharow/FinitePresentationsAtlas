import { useId, useMemo, useState } from 'react';
import {
  decodeStandardId,
  formatStandardPresentation,
} from '../math/representation/standardId';
import type {
  BubbleBooleanInvariantProperty,
  InvariantStatusValue,
  PotentialIsomorphismPair,
  PropertyShareBounds,
  SampledClassSummary,
} from '../math/graph/statistics';
import {
  buildClassHref,
  buildConnectHref,
  buildPropertyHref,
  navigateTo,
} from '../state/router';

export type BubbleColorInvariant = BubbleBooleanInvariantProperty;

interface BubbleColorScheme {
  fill: string;
  stroke: string;
  text: string;
}

interface BooleanInvariantConfig {
  key: BubbleBooleanInvariantProperty;
  label: string;
  sidebarLabel: string;
  trueLabel: string;
  falseLabel: string;
  unknownLabel: string;
}

const GREEN_SCHEME: BubbleColorScheme = {
  fill: '#dcfce7',
  stroke: '#15803d',
  text: '#14532d',
};

const RED_SCHEME: BubbleColorScheme = {
  fill: '#ffe4e6',
  stroke: '#be123c',
  text: '#881337',
};

const GRAY_SCHEME: BubbleColorScheme = {
  fill: '#f1f5f9',
  stroke: '#64748b',
  text: '#334155',
};

const BOOLEAN_INVARIANT_CONFIGS: Record<
  BubbleBooleanInvariantProperty,
  BooleanInvariantConfig
> = {
  finite: {
    key: 'finite',
    label: 'Finiteness (Finite / Infinite)',
    sidebarLabel: 'Finite',
    trueLabel: 'Finite',
    falseLabel: 'Infinite',
    unknownLabel: 'Unknown',
  },
  abelian: {
    key: 'abelian',
    label: 'Abelian',
    sidebarLabel: 'Abelian',
    trueLabel: 'Abelian',
    falseLabel: 'Non-abelian',
    unknownLabel: 'Unknown',
  },
  free: {
    key: 'free',
    label: 'Free',
    sidebarLabel: 'Free',
    trueLabel: 'Free',
    falseLabel: 'Non-free',
    unknownLabel: 'Unknown',
  },
  nilpotent: {
    key: 'nilpotent',
    label: 'Nilpotent',
    sidebarLabel: 'Nilpotent',
    trueLabel: 'Nilpotent',
    falseLabel: 'Non-nilpotent',
    unknownLabel: 'Unknown',
  },
  solvable: {
    key: 'solvable',
    label: 'Solvable',
    sidebarLabel: 'Solvable',
    trueLabel: 'Solvable',
    falseLabel: 'Non-solvable',
    unknownLabel: 'Unknown',
  },
  perfect: {
    key: 'perfect',
    label: 'Perfect (G = [G,G])',
    sidebarLabel: 'Perfect (G = [G,G])',
    trueLabel: 'Perfect',
    falseLabel: 'Non-perfect',
    unknownLabel: 'Unknown',
  },
  trivial: {
    key: 'trivial',
    label: 'Trivial (|G| = 1)',
    sidebarLabel: 'Trivial (|G| = 1)',
    trueLabel: 'Trivial',
    falseLabel: 'Non-trivial',
    unknownLabel: 'Unknown',
  },
  has_finite_index_subgroup: {
    key: 'has_finite_index_subgroup',
    label: 'Proper finite-index subgroup',
    sidebarLabel: 'Finite-index subgroup',
    trueLabel: 'Fin.-index subgrp',
    falseLabel: 'No fin.-index subgrp',
    unknownLabel: 'Unknown',
  },
};

const PROPERTY_ORDER: readonly BubbleBooleanInvariantProperty[] = [
  'finite',
  'abelian',
  'free',
  'nilpotent',
  'solvable',
  'perfect',
  'trivial',
  'has_finite_index_subgroup',
];

const SEA_KEY = 'sea';
const WAVE_PERIOD = 180;
const SEA_HEIGHT = 74;

interface SingleBubbleItem {
  key: string;
  radius: number;
  cls: SampledClassSummary;
}

interface SeaSummary {
  key: typeof SEA_KEY;
  classCount: number;
  totalPresentations: number;
  minClassSize: number;
  maxClassSize: number;
  classes: SampledClassSummary[];
}

interface PlacedBubble {
  item: SingleBubbleItem;
  x: number;
  y: number;
}

interface RawBubbleEdge {
  key: string;
  sourceBubbleKey: string;
  targetBubbleKey: string;
  isDirectSinglePair: boolean;
  pairs: PotentialIsomorphismPair[];
}

interface AggregatedBubbleEdge extends RawBubbleEdge {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cx?: number;
  cy?: number;
  labelX: number;
  labelY: number;
}

const MAX_INDIVIDUAL_BUBBLES = 36;
const MAX_TIER_UNGROUPED = 14;
const MAX_RENDERED_BUBBLE_EDGES = 120;

interface ZoneBox {
  placed: PlacedBubble[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function computeBounds(placed: readonly PlacedBubble[]): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} {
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
    return { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  }
  return { minX, maxX, minY, maxY };
}

function layoutConnectedComponent(
  comp: readonly SingleBubbleItem[],
  singleAdj: ReadonlyMap<string, ReadonlySet<string>>,
  linkedToSea: ReadonlySet<string>
): ZoneBox {
  const n = comp.length;
  if (n === 0) return { placed: [], minX: 0, maxX: 0, minY: 0, maxY: 0 };

  if (n === 1) {
    const placed: PlacedBubble[] = [{ item: comp[0], x: 0, y: 0 }];
    return { placed, ...computeBounds(placed) };
  }

  if (n === 2) {
    const [a, b] = comp;
    const sep = a.radius + b.radius + 46;
    const placed: PlacedBubble[] = [
      { item: a, x: -sep / 2, y: 0 },
      { item: b, x: sep / 2, y: 0 },
    ];
    return { placed, ...computeBounds(placed) };
  }

  // Initial deterministic circular arrangement with sea-linked nodes toward the bottom (+Y)
  const circumference = comp.reduce((sum, item) => sum + item.radius * 2 + 36, 0);
  const ringR = Math.max(62, circumference / (2 * Math.PI));
  const px = new Float64Array(n);
  const py = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const angle = Math.PI / 2 + (2 * Math.PI * i) / n;
    px[i] = ringR * Math.cos(angle);
    py[i] = ringR * Math.sin(angle);
  }

  const fx = new Float64Array(n);
  const fy = new Float64Array(n);
  const iterations = 150;

  for (let iter = 0; iter < iterations; iter++) {
    fx.fill(0);
    fy.fill(0);
    const t = iter / iterations;
    const stepScale = 0.36 * (1 - t) + 0.06 * t;

    for (let i = 0; i < n; i++) {
      const itemI = comp[i];
      const neighborsI = singleAdj.get(itemI.key);
      for (let j = i + 1; j < n; j++) {
        const itemJ = comp[j];
        let dx = px[j] - px[i];
        let dy = py[j] - py[i];
        let dist = Math.hypot(dx, dy);
        if (dist < 0.01) {
          const a = ((i * 7 + j * 13) % 16) * (Math.PI / 8);
          dx = Math.cos(a) * 0.5;
          dy = Math.sin(a) * 0.5;
          dist = 0.5;
        }
        const ux = dx / dist;
        const uy = dy / dist;

        const isEdge = neighborsI?.has(itemJ.key) ?? false;
        const minGap = itemI.radius + itemJ.radius + 26;

        if (isEdge) {
          const ideal = itemI.radius + itemJ.radius + 48;
          const spring = (dist - ideal) * 0.14;
          fx[i] += ux * spring;
          fy[i] += uy * spring;
          fx[j] -= ux * spring;
          fy[j] -= uy * spring;
        } else {
          const softLimit = itemI.radius + itemJ.radius + 74;
          if (dist < softLimit) {
            const repulse = (softLimit - dist) * 0.18;
            fx[i] -= ux * repulse;
            fy[i] -= uy * repulse;
            fx[j] += ux * repulse;
            fy[j] += uy * repulse;
          }
        }

        if (dist < minGap) {
          const push = (minGap - dist) * 0.55;
          fx[i] -= ux * push;
          fy[i] -= uy * push;
          fx[j] += ux * push;
          fy[j] += uy * push;
        }
      }

      // Gently gravitate sea-connected nodes downward toward the waterline
      if (linkedToSea.has(itemI.key)) {
        fy[i] += 2.0;
      }
      fx[i] -= px[i] * 0.012;
      fy[i] -= py[i] * 0.012;
    }

    for (let i = 0; i < n; i++) {
      const mag = Math.hypot(fx[i], fy[i]);
      const capped = mag > 22 ? 22 / mag : 1;
      px[i] += fx[i] * capped * stepScale;
      py[i] += fy[i] * capped * stepScale;
    }
  }

  // Final strict non-overlap pass
  for (let pass = 0; pass < 40; pass++) {
    let moved = false;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = px[j] - px[i];
        let dy = py[j] - py[i];
        let dist = Math.hypot(dx, dy);
        const minGap = comp[i].radius + comp[j].radius + 24;
        if (dist < minGap) {
          if (dist < 0.01) {
            dx = 1;
            dy = 0;
            dist = 1;
          }
          const shift = (minGap - dist) * 0.52;
          const ux = dx / dist;
          const uy = dy / dist;
          px[i] -= ux * shift;
          py[i] -= uy * shift;
          px[j] += ux * shift;
          py[j] += uy * shift;
          moved = true;
        }
      }
    }
    if (!moved) break;
  }

  const placed: PlacedBubble[] = comp.map((item, i) => ({
    item,
    x: px[i],
    y: py[i],
  }));
  return { placed, ...computeBounds(placed) };
}

function layoutConnectedLeftZone(
  connectedSingles: readonly SingleBubbleItem[],
  singleAdj: ReadonlyMap<string, ReadonlySet<string>>,
  linkedToSea: ReadonlySet<string>
): ZoneBox {
  if (connectedSingles.length === 0) {
    return { placed: [], minX: 0, maxX: 0, minY: 0, maxY: 0 };
  }

  const byKey = new Map<string, SingleBubbleItem>();
  for (const item of connectedSingles) byKey.set(item.key, item);

  // Extract connected components among single-class bubbles
  const visited = new Set<string>();
  const multiComponents: SingleBubbleItem[][] = [];
  const seaOnlySingles: SingleBubbleItem[] = [];

  for (const start of connectedSingles) {
    if (visited.has(start.key)) continue;
    const comp: SingleBubbleItem[] = [];
    const queue: SingleBubbleItem[] = [start];
    visited.add(start.key);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      comp.push(curr);
      const neighbors = singleAdj.get(curr.key);
      if (!neighbors) continue;
      for (const nKey of neighbors) {
        if (!visited.has(nKey)) {
          const nextItem = byKey.get(nKey);
          if (nextItem) {
            visited.add(nKey);
            queue.push(nextItem);
          }
        }
      }
    }

    if (comp.length === 1) {
      seaOnlySingles.push(comp[0]);
    } else {
      comp.sort((a, b) => {
        const aS = linkedToSea.has(a.key) ? 1 : 0;
        const bS = linkedToSea.has(b.key) ? 1 : 0;
        if (aS !== bS) return bS - aS;
        const aDeg = singleAdj.get(a.key)?.size ?? 0;
        const bDeg = singleAdj.get(b.key)?.size ?? 0;
        if (aDeg !== bDeg) return bDeg - aDeg;
        if (a.radius !== b.radius) return b.radius - a.radius;
        return a.key < b.key ? -1 : 1;
      });
      multiComponents.push(comp);
    }
  }

  // Sort sea-only singles largest-first so big bubbles sit smoothly along the waterline
  seaOnlySingles.sort(
    (a, b) => b.radius - a.radius || (a.key < b.key ? -1 : 1)
  );

  const placed: PlacedBubble[] = [];
  let cursorY = 0;

  // 1) Multi-node connected components arranged above any sea-only row
  if (multiComponents.length > 0) {
    const compBoxes = multiComponents
      .map((comp) => {
        const box = layoutConnectedComponent(comp, singleAdj, linkedToSea);
        return {
          box,
          width: box.maxX - box.minX,
          height: box.maxY - box.minY,
          count: comp.length,
        };
      })
      .sort((a, b) => b.count - a.count || b.width * b.height - a.width * a.height);

    const compGap = 40;
    let maxCompW = 0;
    let totalArea = 0;
    for (const cb of compBoxes) {
      maxCompW = Math.max(maxCompW, cb.width);
      totalArea += (cb.width + compGap) * (cb.height + compGap);
    }
    const targetRowWidth = Math.max(maxCompW, Math.sqrt(totalArea * 1.25));

    interface RowBucket {
      items: typeof compBoxes;
      width: number;
      height: number;
    }
    const rows: RowBucket[] = [];
    let currentRow: RowBucket = { items: [], width: 0, height: 0 };

    for (const cb of compBoxes) {
      const projectedW =
        currentRow.items.length === 0
          ? cb.width
          : currentRow.width + compGap + cb.width;
      if (currentRow.items.length > 0 && projectedW > targetRowWidth) {
        rows.push(currentRow);
        currentRow = { items: [cb], width: cb.width, height: cb.height };
      } else {
        currentRow.items.push(cb);
        currentRow.width = projectedW;
        currentRow.height = Math.max(currentRow.height, cb.height);
      }
    }
    if (currentRow.items.length > 0) rows.push(currentRow);

    for (const row of rows) {
      let cursorX = 0;
      for (const cb of row.items) {
        const offsetX = cursorX - cb.box.minX;
        const offsetY = cursorY + (row.height - cb.height) / 2 - cb.box.minY;
        for (const p of cb.box.placed) {
          placed.push({ item: p.item, x: p.x + offsetX, y: p.y + offsetY });
        }
        cursorX += cb.width + compGap;
      }
      cursorY += row.height + compGap;
    }
  }

  // 2) Single bubbles connected only to the sea: place in neat horizontal rows right near the bottom waterline
  if (seaOnlySingles.length > 0) {
    const hGap = 26;
    const vGap = 28;
    const maxPerRow = seaOnlySingles.length <= 6 ? seaOnlySingles.length : Math.ceil(seaOnlySingles.length / 2);

    // Split into rows (top row gets slightly smaller ones, bottom row closest to sea gets the rest)
    const seaRows: SingleBubbleItem[][] = [];
    for (let i = 0; i < seaOnlySingles.length; i += maxPerRow) {
      seaRows.push(seaOnlySingles.slice(i, i + maxPerRow));
    }
    // Reverse so the primary largest-bubble row sits directly above the sea
    seaRows.reverse();

    for (let rIdx = 0; rIdx < seaRows.length; rIdx++) {
      const rowItems = seaRows[rIdx];
      const maxR = Math.max(...rowItems.map((it) => it.radius));
      // Stagger upper rows slightly by half-step so vertical lines into the sea thread cleanly between lower bubbles!
      const staggerX = seaRows.length > 1 && rIdx < seaRows.length - 1 ? 26 : 0;
      let cursorX = staggerX;
      // Align bottoms within the row so edges down to the sea have clean uniform length
      const rowBottomY = cursorY + maxR * 2;
      for (const item of rowItems) {
        placed.push({
          item,
          x: cursorX + item.radius,
          y: rowBottomY - item.radius,
        });
        cursorX += item.radius * 2 + hGap;
      }
      cursorY = rowBottomY + vGap;
    }
  }

  return { placed, ...computeBounds(placed) };
}

function packIsolatedCircles(
  items: readonly SingleBubbleItem[],
  scaleX: number,
  scaleY: number
): ZoneBox {
  if (items.length === 0) {
    return { placed: [], minX: 0, maxX: 0, minY: 0, maxY: 0 };
  }

  const sorted = items
    .slice()
    .sort((a, b) => b.radius - a.radius || (a.key < b.key ? -1 : 1));
  const placed: PlacedBubble[] = [];
  const pad = 16;

  for (const item of sorted) {
    if (placed.length === 0) {
      placed.push({ item, x: 0, y: 0 });
      continue;
    }

    let bestX = 0;
    let bestY = 0;
    let found = false;
    const maxSteps = 2800;
    for (let step = 1; step <= maxSteps; step++) {
      const angle = step * 0.34;
      const dist = 3.6 * Math.sqrt(step) * 2.4;
      const x = dist * Math.cos(angle) * scaleX;
      const y = dist * Math.sin(angle) * scaleY;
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
      const last = placed[placed.length - 1];
      bestX = last.x + item.radius + last.item.radius + pad;
      bestY = last.y;
    }
    placed.push({ item, x: bestX, y: bestY });
  }

  return { placed, ...computeBounds(placed) };
}

function layoutBubblesAboveSea(
  singles: readonly SingleBubbleItem[],
  rawEdges: readonly RawBubbleEdge[],
  hasSea: boolean
): {
  placed: PlacedBubble[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  seaTopY: number | null;
} {
  if (singles.length === 0) {
    return {
      placed: [],
      minX: -150,
      maxX: 150,
      minY: -40,
      maxY: 40,
      seaTopY: hasSea ? 0 : null,
    };
  }

  const singleAdj = new Map<string, Set<string>>();
  const linkedToSea = new Set<string>();
  const connectedSingleKeys = new Set<string>();

  for (const edge of rawEdges) {
    if (edge.sourceBubbleKey === SEA_KEY && edge.targetBubbleKey !== SEA_KEY) {
      connectedSingleKeys.add(edge.targetBubbleKey);
      linkedToSea.add(edge.targetBubbleKey);
    } else if (edge.targetBubbleKey === SEA_KEY && edge.sourceBubbleKey !== SEA_KEY) {
      connectedSingleKeys.add(edge.sourceBubbleKey);
      linkedToSea.add(edge.sourceBubbleKey);
    } else if (edge.sourceBubbleKey !== SEA_KEY && edge.targetBubbleKey !== SEA_KEY) {
      connectedSingleKeys.add(edge.sourceBubbleKey);
      connectedSingleKeys.add(edge.targetBubbleKey);
      let sA = singleAdj.get(edge.sourceBubbleKey);
      if (!sA) {
        sA = new Set();
        singleAdj.set(edge.sourceBubbleKey, sA);
      }
      sA.add(edge.targetBubbleKey);
      let sB = singleAdj.get(edge.targetBubbleKey);
      if (!sB) {
        sB = new Set();
        singleAdj.set(edge.targetBubbleKey, sB);
      }
      sB.add(edge.sourceBubbleKey);
    }
  }

  const connectedSingles = singles.filter((i) => connectedSingleKeys.has(i.key));
  const isolatedSingles = singles.filter((i) => !connectedSingleKeys.has(i.key));

  // Left zone: connected bubbles (sea-connected bubbles sit low near the waterline)
  const leftZone = layoutConnectedLeftZone(
    connectedSingles,
    singleAdj,
    linkedToSea
  );

  // Right zone: unconnected bubbles spread out cleanly
  const hasConnected = leftZone.placed.length > 0;
  const rightZone = packIsolatedCircles(
    isolatedSingles,
    hasConnected ? 1.15 : 1.55,
    hasConnected ? 1.0 : 0.85
  );

  const combined: PlacedBubble[] = [];
  let cursorX = 0;

  // Align bottoms of left & right zones nicely so connected bubbles sit closest to the sea waterline
  const targetBottomY = 0;

  if (leftZone.placed.length > 0) {
    const shiftX = cursorX - leftZone.minX;
    const shiftY = targetBottomY - leftZone.maxY;
    for (const p of leftZone.placed) {
      combined.push({ item: p.item, x: p.x + shiftX, y: p.y + shiftY });
    }
    cursorX += leftZone.maxX - leftZone.minX;
  }

  if (rightZone.placed.length > 0) {
    if (leftZone.placed.length > 0) {
      cursorX += 56;
    }
    const shiftX = cursorX - rightZone.minX;
    // Float isolated bubbles slightly higher when sea-connected bubbles exist below on the left
    const rightBottomLift = linkedToSea.size > 0 ? -12 : 0;
    const shiftY = targetBottomY + rightBottomLift - rightZone.maxY;
    for (const p of rightZone.placed) {
      combined.push({ item: p.item, x: p.x + shiftX, y: p.y + shiftY });
    }
  }

  const bounds = computeBounds(combined);
  const seaGap = linkedToSea.size > 0 ? 54 : 34;
  const seaTopY = hasSea ? bounds.maxY + seaGap : null;

  return {
    placed: combined,
    minX: bounds.minX,
    maxX: bounds.maxX,
    minY: bounds.minY,
    maxY: bounds.maxY,
    seaTopY,
  };
}

/**
 * Builds a seamless periodic cubic-Bezier wave path covering [startX, endX] with
 * exact horizontal period `period` so translating by `-period` loops seamlessly.
 */
function buildWavePaths(
  startX: number,
  endX: number,
  baseY: number,
  bottomY: number,
  amplitude: number,
  period: number
): { fillPath: string; strokePath: string } {
  const half = period / 2;
  const q = period / 4;
  const count = Math.ceil((endX - startX) / period) + 1;

  let strokeD = `M ${startX} ${baseY}`;
  let x = startX;
  for (let i = 0; i < count; i++) {
    strokeD += ` C ${x + q} ${baseY - amplitude}, ${x + half - q} ${baseY - amplitude}, ${x + half} ${baseY}`;
    strokeD += ` C ${x + half + q} ${baseY + amplitude}, ${x + period - q} ${baseY + amplitude}, ${x + period} ${baseY}`;
    x += period;
  }

  const fillD = `${strokeD} L ${x} ${bottomY} L ${startX} ${bottomY} Z`;
  return { fillPath: fillD, strokePath: strokeD };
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

function getGroupStatusCounts(
  groupClasses: readonly SampledClassSummary[],
  prop: BubbleBooleanInvariantProperty
): { trueCount: number; falseCount: number; unknownCount: number } {
  let trueCount = 0;
  let falseCount = 0;
  let unknownCount = 0;
  for (const c of groupClasses) {
    const st = getClassStatusForProperty(c, prop);
    if (st === 'ProvenTrue') trueCount++;
    else if (st === 'ProvenFalse') falseCount++;
    else unknownCount++;
  }
  return { trueCount, falseCount, unknownCount };
}

function formatPct(x: number): string {
  return `${(x * 100).toFixed(1)}%`;
}

interface ClassBubbleChartProps {
  classes: readonly SampledClassSummary[];
  potentiallyIsomorphicPairs?: readonly PotentialIsomorphismPair[];
  totalPotentiallyIsomorphicPairs?: number;
  propertyShareBounds?: Record<BubbleBooleanInvariantProperty, PropertyShareBounds>;
  wordStyle: 'case' | 'inverse';
}

export function ClassBubbleChart({
  classes,
  potentiallyIsomorphicPairs = [],
  totalPotentiallyIsomorphicPairs,
  propertyShareBounds,
  wordStyle,
}: ClassBubbleChartProps) {
  const reactId = useId().replace(/:/g, '');
  const seaClipId = `bubble-sea-clip-${reactId}`;

  const [pinnedProperty, setPinnedProperty] =
    useState<BubbleColorInvariant>('finite');
  const [hoveredProperty, setHoveredProperty] =
    useState<BubbleColorInvariant | null>(null);
  const [showEdges, setShowEdges] = useState(true);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [hoveredEdgeKey, setHoveredEdgeKey] = useState<string | null>(null);
  const [seaExpanded, setSeaExpanded] = useState(false);
  const [expandedEdgeKey, setExpandedEdgeKey] = useState<string | null>(null);

  const activeProperty = hoveredProperty ?? pinnedProperty;

  const effectiveTotalPairs =
    totalPotentiallyIsomorphicPairs ?? potentiallyIsomorphicPairs.length;

  const { singles, sea, layout, bubbleEdges, intraSeaPairs, edgesTruncated } =
    useMemo(() => {
      if (classes.length === 0) {
        return {
          singles: [] as SingleBubbleItem[],
          sea: null as SeaSummary | null,
          layout: layoutBubblesAboveSea([], [], false),
          bubbleEdges: [] as AggregatedBubbleEdge[],
          intraSeaPairs: [] as PotentialIsomorphismPair[],
          edgesTruncated: false,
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
        const ratio = Math.sqrt(size / maxSingleSize);
        return Math.max(14, Math.min(48, 14 + ratio * 34));
      };

      const singleItems: SingleBubbleItem[] = [];
      const seaClasses: SampledClassSummary[] = [];
      let individualUsed = 0;

      for (const size of sizesDesc) {
        const tier = bySize.get(size)!;
        const fitsIndividually =
          tier.length <= MAX_TIER_UNGROUPED &&
          individualUsed + tier.length <= MAX_INDIVIDUAL_BUBBLES;

        if (fitsIndividually) {
          for (const cls of tier) {
            singleItems.push({
              key: `single:${cls.componentId}`,
              radius: singleRadius(cls.sampleCount),
              cls,
            });
          }
          individualUsed += tier.length;
        } else {
          for (const cls of tier) {
            seaClasses.push(cls);
          }
        }
      }

      let seaSummary: SeaSummary | null = null;
      if (seaClasses.length > 0) {
        let totalPres = 0;
        let minSize = Infinity;
        let maxSize = 0;
        for (const c of seaClasses) {
          totalPres += c.sampleCount;
          if (c.sampleCount < minSize) minSize = c.sampleCount;
          if (c.sampleCount > maxSize) maxSize = c.sampleCount;
        }
        seaSummary = {
          key: SEA_KEY,
          classCount: seaClasses.length,
          totalPresentations: totalPres,
          minClassSize: minSize,
          maxClassSize: maxSize,
          classes: seaClasses,
        };
      }

      // Map every componentId -> single bubble key or SEA_KEY
      const bubbleKeyByComponentId = new Map<string, string>();
      for (const item of singleItems) {
        bubbleKeyByComponentId.set(item.cls.componentId, item.key);
      }
      if (seaSummary) {
        for (const cls of seaSummary.classes) {
          bubbleKeyByComponentId.set(cls.componentId, SEA_KEY);
        }
      }

      const rawEdgeMap = new Map<string, RawBubbleEdge>();
      const intraSea: PotentialIsomorphismPair[] = [];

      for (const pair of potentiallyIsomorphicPairs) {
        const keyA = bubbleKeyByComponentId.get(pair.sourceComponentId);
        const keyB = bubbleKeyByComponentId.get(pair.targetComponentId);
        if (!keyA || !keyB) continue;

        if (keyA === keyB) {
          if (keyA === SEA_KEY) intraSea.push(pair);
          continue;
        }

        const [lo, hi] = keyA < keyB ? [keyA, keyB] : [keyB, keyA];
        const eKey = `${lo}||${hi}`;
        let edge = rawEdgeMap.get(eKey);
        if (!edge) {
          edge = {
            key: eKey,
            sourceBubbleKey: lo,
            targetBubbleKey: hi,
            isDirectSinglePair: lo !== SEA_KEY && hi !== SEA_KEY,
            pairs: [],
          };
          rawEdgeMap.set(eKey, edge);
        }
        edge.pairs.push(pair);
      }

      const allRawEdges = Array.from(rawEdgeMap.values()).sort((a, b) => {
        if (a.isDirectSinglePair !== b.isDirectSinglePair) {
          return a.isDirectSinglePair ? -1 : 1;
        }
        return b.pairs.length - a.pairs.length;
      });

      const truncated = allRawEdges.length > MAX_RENDERED_BUBBLE_EDGES;
      const visibleRawEdges = truncated
        ? allRawEdges.slice(0, MAX_RENDERED_BUBBLE_EDGES)
        : allRawEdges;

      const computedLayout = layoutBubblesAboveSea(
        singleItems,
        visibleRawEdges,
        seaSummary !== null
      );
      const placedByKey = new Map<string, PlacedBubble>();
      for (const pb of computedLayout.placed) {
        placedByKey.set(pb.item.key, pb);
      }

      const seaTopY = computedLayout.seaTopY ?? computedLayout.maxY + 40;

      const positionedEdges: AggregatedBubbleEdge[] = visibleRawEdges.map((re) => {
        if (re.sourceBubbleKey === SEA_KEY || re.targetBubbleKey === SEA_KEY) {
          const singleKey =
            re.sourceBubbleKey === SEA_KEY
              ? re.targetBubbleKey
              : re.sourceBubbleKey;
          const pb = placedByKey.get(singleKey)!;
          const x1 = pb.x;
          const y1 = pb.y;
          const x2 = pb.x;
          const y2 = seaTopY + 3;

          // Check if another placed bubble sits directly below pb on its drop to the sea
          let blocker: PlacedBubble | null = null;
          for (const other of computedLayout.placed) {
            if (other.item.key === singleKey) continue;
            if (
              other.y > pb.y + 4 &&
              Math.abs(other.x - pb.x) < other.item.radius + 10
            ) {
              if (!blocker || other.y < blocker.y) blocker = other;
            }
          }

          if (blocker) {
            const side = pb.x <= blocker.x ? -1 : 1;
            const cx = blocker.x + side * (blocker.item.radius + 20);
            const cy = (y1 + y2) / 2;
            return {
              ...re,
              x1,
              y1,
              x2: pb.x + side * 10,
              y2,
              cx,
              cy,
              labelX: 0.25 * x1 + 0.5 * cx + 0.25 * (pb.x + side * 10),
              labelY: 0.25 * y1 + 0.5 * cy + 0.25 * y2,
            };
          }

          const edgeStartVisY = y1 + pb.item.radius;
          return {
            ...re,
            x1,
            y1,
            x2,
            y2,
            labelX: x1,
            labelY: (edgeStartVisY + seaTopY) / 2,
          };
        }

        const pbA = placedByKey.get(re.sourceBubbleKey)!;
        const pbB = placedByKey.get(re.targetBubbleKey)!;
        return {
          ...re,
          x1: pbA.x,
          y1: pbA.y,
          x2: pbB.x,
          y2: pbB.y,
          labelX: (pbA.x + pbB.x) / 2,
          labelY: (pbA.y + pbB.y) / 2,
        };
      });

      return {
        singles: singleItems,
        sea: seaSummary,
        layout: computedLayout,
        bubbleEdges: positionedEdges,
        intraSeaPairs: intraSea,
        edgesTruncated: truncated,
      };
    }, [classes, potentiallyIsomorphicPairs]);

  const booleanLegendCounts = useMemo(() => {
    let trueCount = 0;
    let falseCount = 0;
    let unknownCount = 0;
    for (const c of classes) {
      const st = getClassStatusForProperty(c, activeProperty);
      if (st === 'ProvenTrue') trueCount++;
      else if (st === 'ProvenFalse') falseCount++;
      else unknownCount++;
    }
    return { trueCount, falseCount, unknownCount };
  }, [classes, activeProperty]);

  const seaCounts = useMemo(() => {
    if (!sea) return null;
    return getGroupStatusCounts(sea.classes, activeProperty);
  }, [sea, activeProperty]);

  const hoveredSingle = useMemo(
    () => singles.find((b) => b.key === hoveredKey) ?? null,
    [singles, hoveredKey]
  );

  const hoveredEdge = useMemo(
    () => bubbleEdges.find((e) => e.key === hoveredEdgeKey) ?? null,
    [bubbleEdges, hoveredEdgeKey]
  );

  const expandedEdge = useMemo(() => {
    if (!expandedEdgeKey) return null;
    return bubbleEdges.find((e) => e.key === expandedEdgeKey) ?? null;
  }, [bubbleEdges, expandedEdgeKey]);

  const getSingleColors = (cls: SampledClassSummary): BubbleColorScheme => {
    const st = getClassStatusForProperty(cls, activeProperty);
    if (st === 'ProvenTrue') return GREEN_SCHEME;
    if (st === 'ProvenFalse') return RED_SCHEME;
    return GRAY_SCHEME;
  };

  const describeClassInvariant = (cls: SampledClassSummary): string => {
    const cfg = BOOLEAN_INVARIANT_CONFIGS[activeProperty];
    const st = getClassStatusForProperty(cls, activeProperty);
    if (st === 'ProvenTrue') return cfg.trueLabel;
    if (st === 'ProvenFalse') return cfg.falseLabel;
    return cfg.unknownLabel;
  };

  const describeSeaInvariantBreakdown = (): string => {
    if (!seaCounts) return '';
    const cfg = BOOLEAN_INVARIANT_CONFIGS[activeProperty];
    const parts: string[] = [];
    if (seaCounts.trueCount > 0) parts.push(`${seaCounts.trueCount} ${cfg.trueLabel}`);
    if (seaCounts.falseCount > 0) parts.push(`${seaCounts.falseCount} ${cfg.falseLabel}`);
    if (seaCounts.unknownCount > 0)
      parts.push(`${seaCounts.unknownCount} ${cfg.unknownLabel}`);
    return parts.join(', ');
  };

  if (classes.length === 0) return null;

  const padX = 28;
  const padTop = 22;
  const padBottom = sea ? 0 : 22;
  const vbY = layout.minY - padTop;
  const seaTopY = layout.seaTopY;
  const bottomLimit =
    sea && seaTopY !== null ? seaTopY + SEA_HEIGHT : layout.maxY + padBottom;
  const vbH = Math.max(190, bottomLimit - vbY);
  const rawW = layout.maxX - layout.minX + padX * 2;
  const vbW = Math.max(560, rawW, vbH * 1.9);
  const centerX = (layout.minX + layout.maxX) / 2;
  const vbX = centerX - vbW / 2;

  const seaWaveStart = vbX - WAVE_PERIOD;
  const seaWaveEnd = vbX + vbW + WAVE_PERIOD;
  const frontWave =
    sea && seaTopY !== null
      ? buildWavePaths(seaWaveStart, seaWaveEnd, seaTopY, bottomLimit + 10, 5.5, WAVE_PERIOD)
      : null;
  const backWave =
    sea && seaTopY !== null
      ? buildWavePaths(
          seaWaveStart - WAVE_PERIOD * 0.35,
          seaWaveEnd + WAVE_PERIOD * 0.35,
          seaTopY - 2.5,
          bottomLimit + 10,
          4.2,
          WAVE_PERIOD
        )
      : null;

  const formatRep = (id: string): string => {
    try {
      return formatStandardPresentation(decodeStandardId(id), wordStyle);
    } catch {
      return id;
    }
  };

  const activeBoolCfg = BOOLEAN_INVARIANT_CONFIGS[activeProperty];
  const activeBounds = propertyShareBounds?.[activeProperty] ?? null;

  const seaTotal = seaCounts
    ? Math.max(1, seaCounts.trueCount + seaCounts.falseCount + seaCounts.unknownCount)
    : 1;
  const seaTrueW = seaCounts ? (seaCounts.trueCount / seaTotal) * vbW : 0;
  const seaFalseW = seaCounts ? (seaCounts.falseCount / seaTotal) * vbW : 0;
  const seaUnknownW = Math.max(0, vbW - seaTrueW - seaFalseW);

  const isSeaHovered = hoveredKey === SEA_KEY;
  const isSeaConnectedToHoveredEdge =
    hoveredEdge !== null &&
    (hoveredEdge.sourceBubbleKey === SEA_KEY ||
      hoveredEdge.targetBubbleKey === SEA_KEY);

  const seaSizeLabel =
    sea === null
      ? ''
      : sea.minClassSize === sea.maxClassSize
        ? `size ${sea.minClassSize}`
        : `sizes ${sea.minClassSize}–${sea.maxClassSize}`;

  return (
    <div className="bubble-chart-container">
      <div className="bubble-chart-workspace">
        <div className="bubble-chart-main">
          <div className="bubble-controls-bar">
            <div className="bubble-legend">
              <span className="bubble-legend-item">
                <span
                  className="bubble-swatch"
                  style={{
                    background: GREEN_SCHEME.fill,
                    borderColor: GREEN_SCHEME.stroke,
                  }}
                />
                {activeBoolCfg.trueLabel} ({booleanLegendCounts.trueCount})
              </span>
              <span className="bubble-legend-item">
                <span
                  className="bubble-swatch"
                  style={{
                    background: RED_SCHEME.fill,
                    borderColor: RED_SCHEME.stroke,
                  }}
                />
                {activeBoolCfg.falseLabel} ({booleanLegendCounts.falseCount})
              </span>
              <span className="bubble-legend-item">
                <span
                  className="bubble-swatch"
                  style={{
                    background: GRAY_SCHEME.fill,
                    borderColor: GRAY_SCHEME.stroke,
                  }}
                />
                {activeBoolCfg.unknownLabel} ({booleanLegendCounts.unknownCount})
              </span>
              {sea && (
                <span className="bubble-legend-item">
                  <span className="bubble-sea-swatch" aria-hidden="true" />
                  Smaller classes sea
                </span>
              )}
              {showEdges && effectiveTotalPairs > 0 && (
                <span className="bubble-legend-item">
                  <span className="bubble-edge-swatch" />
                  Potential ≅
                </span>
              )}
            </div>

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

          {activeBounds && (
            <div className="efficiency-bar-block" style={{ marginBottom: 0 }}>
              <div className="flex-between" style={{ marginBottom: '0.3rem', fontSize: '0.86rem' }}>
                <span>
                  <a
                    href={buildPropertyHref(activeProperty)}
                    className="knowledge-link"
                    style={{ fontWeight: 600 }}
                  >
                    {activeBoolCfg.sidebarLabel}
                  </a>{' '}
                  <span className="muted">(up to ≅)</span>
                </span>
                <span
                  style={{
                    fontWeight: 650,
                    color: activeBounds.shareIsExact ? 'var(--success)' : 'var(--text)',
                  }}
                >
                  {activeBounds.countIsExact && activeBounds.shareIsExact
                    ? `Exact: ${activeBounds.trueGroupCountMin} (${formatPct(activeBounds.shareMin)})`
                    : activeBounds.shareIsExact
                      ? `${activeBounds.trueGroupCountMin}–${activeBounds.trueGroupCountMax} · ${formatPct(activeBounds.shareMin)}`
                      : `${activeBounds.trueGroupCountMin}–${activeBounds.trueGroupCountMax} (${formatPct(activeBounds.shareMin)} – ${formatPct(activeBounds.shareMax)})`}
                </span>
              </div>

              <div
                className="efficiency-track"
                style={{ height: 10 }}
                aria-label={`${activeBoolCfg.sidebarLabel} share up to isomorphism bounds`}
              >
                <div
                  className="efficiency-lower"
                  style={{ width: `${activeBounds.shareMin * 100}%` }}
                  title={`Lower bound: ≥ ${activeBounds.trueGroupCountMin} distinct ${activeBoolCfg.trueLabel.toLowerCase()} groups (${formatPct(activeBounds.shareMin)})`}
                />
                <div
                  className="efficiency-interval"
                  style={{
                    left: `${activeBounds.shareMin * 100}%`,
                    width: `${Math.max(0, activeBounds.shareMax - activeBounds.shareMin) * 100}%`,
                  }}
                  title={`Uncertainty interval [${formatPct(activeBounds.shareMin)}, ${formatPct(activeBounds.shareMax)}]`}
                />
              </div>

              <div className="flex-between muted" style={{ fontSize: '0.78rem' }}>
                <span>
                  Lower: ≥ {activeBounds.trueGroupCountMin} distinct{' '}
                  {activeBoolCfg.trueLabel.toLowerCase()} ({formatPct(activeBounds.shareMin)})
                </span>
                <span>
                  Upper: ≤ {activeBounds.trueGroupCountMax} ({formatPct(activeBounds.shareMax)}) ·{' '}
                  {activeBoolCfg.falseLabel}:{' '}
                  {activeBounds.falseGroupCountMin === activeBounds.falseGroupCountMax
                    ? activeBounds.falseGroupCountMin
                    : `${activeBounds.falseGroupCountMin}–${activeBounds.falseGroupCountMax}`}
                </span>
              </div>
            </div>
          )}

          <div className="bubble-chart-canvas">
          <svg
            viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
            className="bubble-chart-svg"
            role="img"
            aria-label="Isomorphism classes bubble visualization"
          >
            {sea && frontWave && (
              <defs>
                <clipPath id={seaClipId}>
                  <path
                    d={frontWave.fillPath}
                    className="bubble-sea-wave bubble-sea-wave-front"
                  />
                </clipPath>
              </defs>
            )}

            {/* Potential isomorphism edges rendered beneath bubbles and sea waterline */}
            {showEdges && bubbleEdges.length > 0 && (
              <g className="bubble-edges-layer">
                {bubbleEdges.map((edge) => {
                  const isEdgeHovered = hoveredEdgeKey === edge.key;
                  const isEdgeExpanded = expandedEdgeKey === edge.key;
                  const isIncidentToHovered =
                    hoveredKey !== null &&
                    (edge.sourceBubbleKey === hoveredKey ||
                      edge.targetBubbleKey === hoveredKey);
                  const dimmed =
                    (hoveredKey !== null && !isIncidentToHovered) ||
                    (hoveredEdgeKey !== null && !isEdgeHovered);
                  const highlighted =
                    isEdgeHovered || isEdgeExpanded || isIncidentToHovered;

                  const hasCurve =
                    edge.cx !== undefined && edge.cy !== undefined;
                  const pathD = hasCurve
                    ? `M ${edge.x1} ${edge.y1} Q ${edge.cx} ${edge.cy} ${edge.x2} ${edge.y2}`
                    : undefined;

                  const strokeWidth = highlighted
                    ? Math.min(4, 2 + Math.log10(edge.pairs.length + 1))
                    : Math.min(2.8, 1.3 + Math.log10(edge.pairs.length + 1) * 0.6);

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
                          setSeaExpanded(false);
                          setExpandedEdgeKey((prev) =>
                            prev === edge.key ? null : edge.key
                          );
                        }
                      }}
                    >
                      {hasCurve ? (
                        <>
                          <path
                            d={pathD}
                            fill="none"
                            stroke="transparent"
                            strokeWidth={12}
                          />
                          <path
                            d={pathD}
                            fill="none"
                            stroke={highlighted ? '#6d28d9' : '#7c3aed'}
                            strokeWidth={strokeWidth}
                            strokeDasharray={highlighted ? undefined : '4 3'}
                            opacity={dimmed ? 0.16 : highlighted ? 0.92 : 0.62}
                          />
                        </>
                      ) : (
                        <>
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
                            strokeWidth={strokeWidth}
                            strokeDasharray={highlighted ? undefined : '4 3'}
                            opacity={dimmed ? 0.16 : highlighted ? 0.92 : 0.62}
                          />
                        </>
                      )}
                      {(edge.pairs.length > 1 || highlighted) && (
                        <g transform={`translate(${edge.labelX}, ${edge.labelY})`}>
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

            {/* Animated sea aggregating all grouped smaller classes along the bottom */}
            {sea && seaTopY !== null && frontWave && backWave && (
              <g
                className="bubble-sea-group"
                onMouseEnter={() => setHoveredKey(SEA_KEY)}
                onMouseLeave={() => setHoveredKey(null)}
                onClick={() => {
                  setExpandedEdgeKey(null);
                  setSeaExpanded((prev) => !prev);
                }}
              >
                {/* Gentle background wave ripple for subtle depth */}
                <path
                  d={backWave.strokePath}
                  fill="none"
                  stroke="#94a3b8"
                  strokeWidth={1.1}
                  opacity={0.45}
                  className="bubble-sea-wave bubble-sea-wave-back"
                />

                {/* Proportional green / red / gray background clipped inside the animated wave */}
                <g clipPath={`url(#${seaClipId})`}>
                  {seaTrueW > 0 && (
                    <rect
                      x={vbX - 2}
                      y={seaTopY - 12}
                      width={seaTrueW + 2.5}
                      height={SEA_HEIGHT + 24}
                      fill={GREEN_SCHEME.fill}
                    />
                  )}
                  {seaFalseW > 0 && (
                    <rect
                      x={vbX + seaTrueW - 0.5}
                      y={seaTopY - 12}
                      width={seaFalseW + 1}
                      height={SEA_HEIGHT + 24}
                      fill={RED_SCHEME.fill}
                    />
                  )}
                  {seaUnknownW > 0 && (
                    <rect
                      x={vbX + seaTrueW + seaFalseW - 0.5}
                      y={seaTopY - 12}
                      width={seaUnknownW + 3}
                      height={SEA_HEIGHT + 24}
                      fill={GRAY_SCHEME.fill}
                    />
                  )}

                  {/* Subtle hairline boundaries between adjacent non-zero property bands */}
                  {seaTrueW > 0 && (seaFalseW > 0 || seaUnknownW > 0) && (
                    <line
                      x1={vbX + seaTrueW}
                      y1={seaTopY - 12}
                      x2={vbX + seaTrueW}
                      y2={bottomLimit + 10}
                      stroke="rgba(24, 32, 44, 0.14)"
                      strokeWidth={1}
                    />
                  )}
                  {seaFalseW > 0 && seaUnknownW > 0 && (
                    <line
                      x1={vbX + seaTrueW + seaFalseW}
                      y1={seaTopY - 12}
                      x2={vbX + seaTrueW + seaFalseW}
                      y2={bottomLimit + 10}
                      stroke="rgba(24, 32, 44, 0.14)"
                      strokeWidth={1}
                    />
                  )}
                </g>

                {/* Crisp moving top waterline */}
                <path
                  d={frontWave.strokePath}
                  fill="none"
                  stroke={
                    isSeaConnectedToHoveredEdge
                      ? '#6d28d9'
                      : isSeaHovered || seaExpanded
                        ? '#334155'
                        : '#64748b'
                  }
                  strokeWidth={
                    isSeaHovered || seaExpanded || isSeaConnectedToHoveredEdge
                      ? 2.2
                      : 1.5
                  }
                  className="bubble-sea-wave bubble-sea-wave-front"
                />

                {/* Centered summary label */}
                <text
                  x={vbX + vbW / 2}
                  y={seaTopY + SEA_HEIGHT * 0.44}
                  textAnchor="middle"
                  fontSize={12.5}
                  fontWeight={700}
                  fill="#18202c"
                  paintOrder="stroke"
                  stroke="rgba(255, 255, 255, 0.78)"
                  strokeWidth={3.5}
                  strokeLinejoin="round"
                >
                  {sea.classCount.toLocaleString()} smaller{' '}
                  {sea.classCount === 1 ? 'class' : 'classes'}
                </text>
                <text
                  x={vbX + vbW / 2}
                  y={seaTopY + SEA_HEIGHT * 0.71}
                  textAnchor="middle"
                  fontSize={10}
                  fontWeight={500}
                  fill="#334155"
                  paintOrder="stroke"
                  stroke="rgba(255, 255, 255, 0.78)"
                  strokeWidth={3}
                  strokeLinejoin="round"
                >
                  {sea.totalPresentations.toLocaleString()} presentations · {seaSizeLabel}
                  {showEdges && intraSeaPairs.length > 0
                    ? ` · ${intraSeaPairs.length.toLocaleString()} internal open ${
                        intraSeaPairs.length === 1 ? 'pair' : 'pairs'
                      }`
                    : ''}
                </text>
              </g>
            )}

            {/* Individual class bubbles floating above the sea */}
            {layout.placed.map(({ item, x, y }) => {
              const isHovered = hoveredKey === item.key;
              const isConnectedToHoveredEdge =
                hoveredEdge !== null &&
                (hoveredEdge.sourceBubbleKey === item.key ||
                  hoveredEdge.targetBubbleKey === item.key);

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
                  onClick={() =>
                    navigateTo(buildClassHref(item.cls.standardRepresentativeId))
                  }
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
            })}
          </svg>
        </div>
        </div>

        <aside
          className="bubble-property-sidebar"
          aria-label="Color bubbles by property"
          onMouseLeave={() => setHoveredProperty(null)}
        >
          <div className="bubble-sidebar-heading">Properties</div>
          <div className="bubble-sidebar-list">
            {PROPERTY_ORDER.map((prop) => {
              const cfg = BOOLEAN_INVARIANT_CONFIGS[prop];
              const isPinned = pinnedProperty === prop;
              const isPreviewed = hoveredProperty === prop;
              return (
                <button
                  key={prop}
                  type="button"
                  className={`bubble-prop-btn${isPinned ? ' is-pinned' : ''}${
                    isPreviewed ? ' is-hovered' : ''
                  }`}
                  title={cfg.label}
                  aria-pressed={isPinned}
                  onMouseEnter={() => setHoveredProperty(prop)}
                  onFocus={() => setHoveredProperty(prop)}
                  onBlur={() => setHoveredProperty(null)}
                  onClick={() => setPinnedProperty(prop)}
                >
                  <span className="bubble-prop-label">{cfg.sidebarLabel}</span>
                  {isPinned && <span className="bubble-prop-pin" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </aside>
      </div>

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
              {hoveredEdge.pairs.length === 1 ? 'pair' : 'pairs'} along this link — click
              edge to inspect and open in Verify &amp; Link.
            </span>
          )
        ) : hoveredSingle ? (
          <span>
            Class <strong>{hoveredSingle.cls.standardRepresentativeId}</strong> (
            <span className="math-expr" style={{ fontSize: '0.84rem' }}>
              {formatRep(hoveredSingle.cls.standardRepresentativeId)}
            </span>
            ) · <strong>{hoveredSingle.cls.sampleCount}</strong>{' '}
            {hoveredSingle.cls.sampleCount === 1 ? 'presentation' : 'presentations'} in sample ·{' '}
            G/[G,G] = <code>{hoveredSingle.cls.abelianization}</code> ·{' '}
            <strong>{describeClassInvariant(hoveredSingle.cls)}</strong> (click to open class page)
          </span>
        ) : isSeaHovered && sea ? (
          <span>
            <strong>Smaller classes sea:</strong> aggregates{' '}
            <strong>{sea.classCount.toLocaleString()}</strong> distinct classes ({seaSizeLabel},{' '}
            {sea.totalPresentations.toLocaleString()} total presentations) ·{' '}
            {describeSeaInvariantBreakdown()}
            {intraSeaPairs.length > 0
              ? ` · ${intraSeaPairs.length.toLocaleString()} internal open pairs`
              : ''}
            . Click to browse.
          </span>
        ) : (
          <span>
            Each bubble represents an isomorphism class sized by member count in this sample
            {sea
              ? '; the sea below aggregates all remaining smaller classes with its background split by property share'
              : ''}
            .
            {showEdges && effectiveTotalPairs > 0
              ? ` Purple dashed edges connect classes with no conflicting invariants (${effectiveTotalPairs.toLocaleString()} open ${
                  effectiveTotalPairs === 1 ? 'pair' : 'pairs'
                }${edgesTruncated ? `; showing top ${MAX_RENDERED_BUBBLE_EDGES} links` : ''}). Click any bubble, edge, or the sea to inspect.`
              : ' Click any bubble to inspect.'}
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

      {seaExpanded && sea && (
        <div className="bubble-group-drawer">
          <div className="flex-between" style={{ marginBottom: '0.5rem' }}>
            <strong>
              {sea.classCount.toLocaleString()} smaller classes ({seaSizeLabel} ·{' '}
              {sea.totalPresentations.toLocaleString()} presentations ·{' '}
              {describeSeaInvariantBreakdown()})
            </strong>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setSeaExpanded(false)}
            >
              Close
            </button>
          </div>
          <div className="chips" style={{ marginTop: 0 }}>
            {sea.classes.slice(0, 48).map((cls) => (
              <a
                key={cls.componentId}
                href={buildClassHref(cls.standardRepresentativeId)}
                className="chip"
                title={`size ${cls.sampleCount} · G/[G,G] = ${cls.abelianization} · ${describeClassInvariant(cls)}`}
              >
                {cls.standardRepresentativeId}
                {sea.minClassSize !== sea.maxClassSize ? ` (${cls.sampleCount})` : ''}
              </a>
            ))}
            {sea.classes.length > 48 && (
              <span className="muted" style={{ fontSize: '0.8rem', alignSelf: 'center' }}>
                +{sea.classes.length - 48} more
              </span>
            )}
          </div>

          {intraSeaPairs.length > 0 && (
            <div style={{ marginTop: '0.65rem', paddingTop: '0.55rem', borderTop: '1px solid var(--border)' }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem', color: '#5b21b6' }}>
                Internal potentially isomorphic pairs ({intraSeaPairs.length.toLocaleString()}):
              </div>
              <div className="chips" style={{ marginTop: 0 }}>
                {intraSeaPairs.slice(0, 20).map((p) => (
                  <a
                    key={`${p.sourceComponentId}||${p.targetComponentId}`}
                    href={buildConnectHref(p.sourceRepId, p.targetRepId)}
                    className="chip"
                    title={`Open in Verify & Link (G/[G,G] = ${p.abelianization})`}
                  >
                    {p.sourceRepId} ?≅ {p.targetRepId}
                  </a>
                ))}
                {intraSeaPairs.length > 20 && (
                  <span className="muted" style={{ fontSize: '0.8rem', alignSelf: 'center' }}>
                    +{intraSeaPairs.length - 20} more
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
