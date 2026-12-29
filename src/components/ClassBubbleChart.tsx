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

const SPLIT_BAR_COLORS = {
  true: '#22c55e',
  false: '#f43f5e',
  unknown: '#cbd5e1',
} as const;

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
    trueLabel: 'Has finite-index subgroup',
    falseLabel: 'No proper finite-index subgroup',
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
  comp: readonly BubbleItem[],
  singleAdj: ReadonlyMap<string, ReadonlySet<string>>,
  linkedToGroup: ReadonlySet<string>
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

  // Initial deterministic circular arrangement with group-linked nodes on the left
  const circumference = comp.reduce((sum, item) => sum + item.radius * 2 + 36, 0);
  const ringR = Math.max(62, circumference / (2 * Math.PI));
  const px = new Float64Array(n);
  const py = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const angle = Math.PI + (2 * Math.PI * i) / n;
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
          // Deterministic tie-break direction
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

      if (linkedToGroup.has(itemI.key)) {
        fx[i] -= 1.8;
      }
      // Mild centering pull to prevent drift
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

function layoutConnectedMiddleZone(
  connectedSingles: readonly BubbleItem[],
  singleAdj: ReadonlyMap<string, ReadonlySet<string>>,
  linkedToGroup: ReadonlySet<string>
): ZoneBox {
  if (connectedSingles.length === 0) {
    return { placed: [], minX: 0, maxX: 0, minY: 0, maxY: 0 };
  }

  const byKey = new Map<string, BubbleItem>();
  for (const item of connectedSingles) byKey.set(item.key, item);

  // Extract connected components among single-class bubbles
  const visited = new Set<string>();
  const components: BubbleItem[][] = [];

  for (const start of connectedSingles) {
    if (visited.has(start.key)) continue;
    const comp: BubbleItem[] = [];
    const queue: BubbleItem[] = [start];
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

    // Order nodes inside component: group-linked first, then degree desc, then radius desc
    comp.sort((a, b) => {
      const aG = linkedToGroup.has(a.key) ? 1 : 0;
      const bG = linkedToGroup.has(b.key) ? 1 : 0;
      if (aG !== bG) return bG - aG;
      const aDeg = singleAdj.get(a.key)?.size ?? 0;
      const bDeg = singleAdj.get(b.key)?.size ?? 0;
      if (aDeg !== bDeg) return bDeg - aDeg;
      if (a.radius !== b.radius) return b.radius - a.radius;
      return a.key < b.key ? -1 : 1;
    });
    components.push(comp);
  }

  // Sort components: group-linked components first (so they land on the left side of rows), then larger components first
  const compBoxes = components
    .map((comp) => {
      const box = layoutConnectedComponent(comp, singleAdj, linkedToGroup);
      const hasGroupLink = comp.some((c) => linkedToGroup.has(c.key));
      return {
        box,
        width: box.maxX - box.minX,
        height: box.maxY - box.minY,
        count: comp.length,
        hasGroupLink,
      };
    })
    .sort((a, b) => {
      if (a.hasGroupLink !== b.hasGroupLink) return a.hasGroupLink ? -1 : 1;
      if (a.count !== b.count) return b.count - a.count;
      return b.width * b.height - a.width * a.height;
    });

  // Pack component bounding boxes into clean rows with generous separation
  const compGap = 40;
  let maxCompW = 0;
  let totalArea = 0;
  for (const cb of compBoxes) {
    maxCompW = Math.max(maxCompW, cb.width);
    totalArea += (cb.width + compGap) * (cb.height + compGap);
  }
  const targetRowWidth = Math.max(maxCompW, Math.sqrt(totalArea * 1.15));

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

  const placed: PlacedBubble[] = [];
  let cursorY = 0;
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

  const rawBounds = computeBounds(placed);
  const cy = (rawBounds.minY + rawBounds.maxY) / 2;
  const centered = placed.map((p) => ({ item: p.item, x: p.x, y: p.y - cy }));
  return { placed: centered, ...computeBounds(centered) };
}

function packIsolatedCircles(
  items: readonly BubbleItem[],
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

  const rawBounds = computeBounds(placed);
  const cy = (rawBounds.minY + rawBounds.maxY) / 2;
  const centered = placed.map((p) => ({ item: p.item, x: p.x, y: p.y - cy }));
  return { placed: centered, ...computeBounds(centered) };
}

function layoutLeftSummaryZone(
  groupItems: readonly BubbleItem[],
  middlePlacedByKey: ReadonlyMap<string, PlacedBubble>,
  groupToMiddleKeys: ReadonlyMap<string, ReadonlySet<string>>
): ZoneBox {
  if (groupItems.length === 0) {
    return { placed: [], minX: 0, maxX: 0, minY: 0, maxY: 0 };
  }

  const targetYByKey = new Map<string, number>();
  for (const g of groupItems) {
    const linked = groupToMiddleKeys.get(g.key);
    if (linked && linked.size > 0) {
      let sumY = 0;
      let count = 0;
      for (const mk of linked) {
        const pb = middlePlacedByKey.get(mk);
        if (pb) {
          sumY += pb.y;
          count++;
        }
      }
      if (count > 0) targetYByKey.set(g.key, sumY / count);
    }
  }

  // Order squares: those linked to middle sorted by target Y (to reduce edge crossings), then unlinked by size desc
  const sorted = groupItems.slice().sort((a, b) => {
    const aHas = targetYByKey.has(a.key);
    const bHas = targetYByKey.has(b.key);
    if (aHas && bHas) return targetYByKey.get(a.key)! - targetYByKey.get(b.key)!;
    if (aHas !== bHas) return aHas ? -1 : 1;
    return b.radius - a.radius || (a.key < b.key ? -1 : 1);
  });

  const pad = 22;
  const cols = sorted.length > 4 ? 2 : 1;
  const perCol = Math.ceil(sorted.length / cols);

  // Put group-linked items into the rightmost column of the left zone (closest to the middle zone)
  const columns: BubbleItem[][] = Array.from({ length: cols }, () => []);
  if (cols === 1) {
    columns[0] = sorted;
  } else {
    // First perCol (including linked ones) go in right column (index 1); remaining go in left column (index 0)
    columns[1] = sorted.slice(0, perCol);
    columns[0] = sorted.slice(perCol);
  }

  const placed: PlacedBubble[] = [];
  let cursorX = 0;

  for (const col of columns) {
    if (col.length === 0) continue;
    const colHalfW = Math.max(...col.map((g) => g.radius));
    const colCenterX = cursorX + colHalfW;
    let cursorY = 0;
    const colPlaced: PlacedBubble[] = [];

    for (const item of col) {
      colPlaced.push({ item, x: colCenterX, y: cursorY + item.radius });
      cursorY += item.radius * 2 + pad;
    }

    const colBounds = computeBounds(colPlaced);
    const colMidY = (colBounds.minY + colBounds.maxY) / 2;

    // If this column has squares linked to middle bubbles, bias vertical centering gently toward their average target Y
    let targetShift = 0;
    let linkedCount = 0;
    for (const p of colPlaced) {
      const ty = targetYByKey.get(p.item.key);
      if (ty !== undefined) {
        targetShift += ty - (p.y - colMidY);
        linkedCount++;
      }
    }
    const desiredCenterY =
      linkedCount > 0
        ? Math.max(-70, Math.min(70, targetShift / linkedCount))
        : 0;

    for (const p of colPlaced) {
      placed.push({ item: p.item, x: p.x, y: p.y - colMidY + desiredCenterY });
    }
    cursorX += colHalfW * 2 + pad;
  }

  return { placed, ...computeBounds(placed) };
}

function layoutThreeZones(
  items: readonly BubbleItem[],
  rawEdges: readonly RawBubbleEdge[]
): {
  placed: PlacedBubble[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} {
  if (items.length === 0) {
    return { placed: [], minX: -60, maxX: 60, minY: -40, maxY: 40 };
  }

  const byKey = new Map<string, BubbleItem>();
  for (const item of items) byKey.set(item.key, item);

  const singleAdj = new Map<string, Set<string>>();
  const linkedToGroup = new Set<string>();
  const groupToMiddleKeys = new Map<string, Set<string>>();
  const connectedSingleKeys = new Set<string>();

  for (const edge of rawEdges) {
    const a = byKey.get(edge.sourceBubbleKey);
    const b = byKey.get(edge.targetBubbleKey);
    if (!a || !b) continue;

    if (a.kind === 'single' && b.kind === 'single') {
      connectedSingleKeys.add(a.key);
      connectedSingleKeys.add(b.key);
      let sA = singleAdj.get(a.key);
      if (!sA) {
        sA = new Set();
        singleAdj.set(a.key, sA);
      }
      sA.add(b.key);
      let sB = singleAdj.get(b.key);
      if (!sB) {
        sB = new Set();
        singleAdj.set(b.key, sB);
      }
      sB.add(a.key);
    } else if (a.kind === 'group' && b.kind === 'single') {
      connectedSingleKeys.add(b.key);
      linkedToGroup.add(b.key);
      let set = groupToMiddleKeys.get(a.key);
      if (!set) {
        set = new Set();
        groupToMiddleKeys.set(a.key, set);
      }
      set.add(b.key);
    } else if (a.kind === 'single' && b.kind === 'group') {
      connectedSingleKeys.add(a.key);
      linkedToGroup.add(a.key);
      let set = groupToMiddleKeys.get(b.key);
      if (!set) {
        set = new Set();
        groupToMiddleKeys.set(b.key, set);
      }
      set.add(a.key);
    }
  }

  const groupItems = items.filter((i) => i.kind === 'group');
  const connectedSingles = items.filter(
    (i) => i.kind === 'single' && connectedSingleKeys.has(i.key)
  );
  const isolatedSingles = items.filter(
    (i) => i.kind === 'single' && !connectedSingleKeys.has(i.key)
  );

  // 1. Middle zone: connected single-class bubbles (edge-aware spread layout)
  const middleZone = layoutConnectedMiddleZone(
    connectedSingles,
    singleAdj,
    linkedToGroup
  );
  const middlePlacedByKey = new Map<string, PlacedBubble>();
  for (const p of middleZone.placed) middlePlacedByKey.set(p.item.key, p);

  // 2. Left zone: multi-class summary squares
  const leftZone = layoutLeftSummaryZone(
    groupItems,
    middlePlacedByKey,
    groupToMiddleKeys
  );

  // 3. Right zone: unconnected single-class bubbles
  const hasOtherZones =
    leftZone.placed.length > 0 || middleZone.placed.length > 0;
  const rightZone = packIsolatedCircles(
    isolatedSingles,
    hasOtherZones ? 1.0 : 1.45,
    hasOtherZones ? 1.15 : 0.9
  );

  // Assemble zones left -> middle -> right with clear spacing
  const combined: PlacedBubble[] = [];
  let cursorX = 0;

  if (leftZone.placed.length > 0) {
    const shiftX = cursorX - leftZone.minX;
    for (const p of leftZone.placed) {
      combined.push({ item: p.item, x: p.x + shiftX, y: p.y });
    }
    cursorX += leftZone.maxX - leftZone.minX;
  }

  if (middleZone.placed.length > 0) {
    if (leftZone.placed.length > 0) {
      cursorX += linkedToGroup.size > 0 ? 68 : 48;
    }
    const shiftX = cursorX - middleZone.minX;
    for (const p of middleZone.placed) {
      combined.push({ item: p.item, x: p.x + shiftX, y: p.y });
    }
    cursorX += middleZone.maxX - middleZone.minX;
  }

  if (rightZone.placed.length > 0) {
    if (leftZone.placed.length > 0 || middleZone.placed.length > 0) {
      cursorX += 52;
    }
    const shiftX = cursorX - rightZone.minX;
    for (const p of rightZone.placed) {
      combined.push({ item: p.item, x: p.x + shiftX, y: p.y });
    }
  }

  const bounds = computeBounds(combined);
  return { placed: combined, ...bounds };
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
  const [pinnedProperty, setPinnedProperty] =
    useState<BubbleColorInvariant>('finite');
  const [hoveredProperty, setHoveredProperty] =
    useState<BubbleColorInvariant | null>(null);
  const [showEdges, setShowEdges] = useState(true);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [hoveredEdgeKey, setHoveredEdgeKey] = useState<string | null>(null);
  const [expandedGroupSize, setExpandedGroupSize] = useState<number | null>(null);
  const [expandedEdgeKey, setExpandedEdgeKey] = useState<string | null>(null);

  const activeProperty = hoveredProperty ?? pinnedProperty;

  const effectiveTotalPairs =
    totalPotentiallyIsomorphicPairs ?? potentiallyIsomorphicPairs.length;

  const { bubbles, layout, bubbleEdges, intraGroupPairsByKey, edgesTruncated } =
    useMemo(() => {
      if (classes.length === 0) {
        return {
          bubbles: [] as BubbleItem[],
          layout: layoutThreeZones([], []),
          bubbleEdges: [] as AggregatedBubbleEdge[],
          intraGroupPairsByKey: new Map<string, PotentialIsomorphismPair[]>(),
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
        return Math.max(14, Math.min(50, 14 + ratio * 36));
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
          // Square half-side scaled sublinearly so summary squares stay readable and balanced
          const halfSide = Math.max(
            28,
            Math.min(50, 26 + Math.log10(tier.length + 1) * 8.5 + Math.sqrt(size) * 2.0)
          );
          items.push({
            kind: 'group',
            key: `group:${size}`,
            radius: halfSide,
            classSize: size,
            classCount: tier.length,
            totalPresentations,
            classes: tier,
          });
        }
      }

      // Map componentId -> bubble key and aggregate edges BEFORE layout so layout is edge-aware
      const itemByKey = new Map<string, BubbleItem>();
      const bubbleKeyByComponentId = new Map<string, string>();
      for (const item of items) {
        itemByKey.set(item.key, item);
        if (item.kind === 'single') {
          bubbleKeyByComponentId.set(item.cls.componentId, item.key);
        } else {
          for (const cls of item.classes) {
            bubbleKeyByComponentId.set(cls.componentId, item.key);
          }
        }
      }

      const rawEdgeMap = new Map<string, RawBubbleEdge>();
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
        let edge = rawEdgeMap.get(eKey);
        if (!edge) {
          const itemA = itemByKey.get(lo)!;
          const itemB = itemByKey.get(hi)!;
          edge = {
            key: eKey,
            sourceBubbleKey: lo,
            targetBubbleKey: hi,
            isDirectSinglePair:
              itemA.kind === 'single' && itemB.kind === 'single',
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

      const computedLayout = layoutThreeZones(items, visibleRawEdges);
      const placedByKey = new Map<string, PlacedBubble>();
      for (const pb of computedLayout.placed) {
        placedByKey.set(pb.item.key, pb);
      }

      const positionedEdges: AggregatedBubbleEdge[] = visibleRawEdges.map((re) => {
        const pbA = placedByKey.get(re.sourceBubbleKey)!;
        const pbB = placedByKey.get(re.targetBubbleKey)!;
        let cx: number | undefined;
        let cy: number | undefined;

        // If two summary squares share the same left column and are non-adjacent, arc the edge cleanly to the right
        if (
          pbA.item.kind === 'group' &&
          pbB.item.kind === 'group' &&
          Math.abs(pbA.x - pbB.x) < 4
        ) {
          const distY = Math.abs(pbA.y - pbB.y);
          if (distY > pbA.item.radius + pbB.item.radius + 32) {
            cx = Math.max(pbA.x, pbB.x) + Math.max(pbA.item.radius, pbB.item.radius) + 36;
            cy = (pbA.y + pbB.y) / 2;
          }
        }

        return {
          ...re,
          x1: pbA.x,
          y1: pbA.y,
          x2: pbB.x,
          y2: pbB.y,
          cx,
          cy,
        };
      });

      return {
        bubbles: items,
        layout: computedLayout,
        bubbleEdges: positionedEdges,
        intraGroupPairsByKey: intraMap,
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

  const describeGroupInvariantBreakdown = (
    groupClasses: readonly SampledClassSummary[]
  ): string => {
    const cfg = BOOLEAN_INVARIANT_CONFIGS[activeProperty];
    const { trueCount, falseCount, unknownCount } = getGroupStatusCounts(
      groupClasses,
      activeProperty
    );
    const parts: string[] = [];
    if (trueCount > 0) parts.push(`${trueCount} ${cfg.trueLabel}`);
    if (falseCount > 0) parts.push(`${falseCount} ${cfg.falseLabel}`);
    if (unknownCount > 0) parts.push(`${unknownCount} ${cfg.unknownLabel}`);
    return parts.join(', ');
  };

  if (classes.length === 0) return null;

  const pad = 22;
  const vbX = layout.minX - pad;
  const vbY = layout.minY - pad;
  const vbW = Math.max(260, layout.maxX - layout.minX + pad * 2);
  const vbH = Math.max(160, layout.maxY - layout.minY + pad * 2);

  const formatRep = (id: string): string => {
    try {
      return formatStandardPresentation(decodeStandardId(id), wordStyle);
    } catch {
      return id;
    }
  };

  const activeBoolCfg = BOOLEAN_INVARIANT_CONFIGS[activeProperty];

  return (
    <div className="bubble-chart-container">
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
          <span className="bubble-legend-item">
            <span
              className="bubble-swatch bubble-swatch-square"
              style={{
                background: '#fffbeb',
                borderColor: '#b45309',
                borderStyle: 'dashed',
              }}
            />
            Multi-class summary
          </span>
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

      <div className="bubble-chart-workspace">
        <div className="bubble-chart-canvas">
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

                  const hasCurve =
                    edge.cx !== undefined && edge.cy !== undefined;
                  const pathD = hasCurve
                    ? `M ${edge.x1} ${edge.y1} Q ${edge.cx} ${edge.cy} ${edge.x2} ${edge.y2}`
                    : undefined;
                  const mx = hasCurve
                    ? 0.25 * edge.x1 + 0.5 * edge.cx! + 0.25 * edge.x2
                    : (edge.x1 + edge.x2) / 2;
                  const my = hasCurve
                    ? 0.25 * edge.y1 + 0.5 * edge.cy! + 0.25 * edge.y2
                    : (edge.y1 + edge.y2) / 2;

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
                          setExpandedGroupSize(null);
                          setExpandedEdgeKey((prev) =>
                            prev === edge.key ? null : edge.key
                          );
                        }
                      }}
                    >
                      {/* Generous invisible hit area for easy hovering/clicking */}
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
              }

              // Multi-class summary square with subtle green/red/gray breakdown split bar
              const half = item.radius;
              const isExpanded = expandedGroupSize === item.classSize;
              const isActive = isHovered || isExpanded || isConnectedToHoveredEdge;
              const drawHalf = isActive ? half + 2 : half;
              const intraPairs = intraGroupPairsByKey.get(item.key) ?? [];

              const counts = getGroupStatusCounts(item.classes, activeProperty);
              const total = Math.max(
                1,
                counts.trueCount + counts.falseCount + counts.unknownCount
              );
              const barW = Math.max(20, half * 2 - 16);
              const barH = 5.5;
              const barX = -barW / 2;
              const barY = half - 11;
              const trueW = (counts.trueCount / total) * barW;
              const falseW = (counts.falseCount / total) * barW;
              const unknownW = Math.max(0, barW - trueW - falseW);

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
                  <rect
                    x={-drawHalf}
                    y={-drawHalf}
                    width={drawHalf * 2}
                    height={drawHalf * 2}
                    rx={7}
                    ry={7}
                    fill="#fffbeb"
                    stroke={isConnectedToHoveredEdge ? '#6d28d9' : '#b45309'}
                    strokeWidth={isActive ? 2.5 : 1.7}
                    strokeDasharray="5 3"
                  />
                  <text
                    y={half >= 38 ? -11 : -8}
                    textAnchor="middle"
                    fontSize={Math.min(12.5, half * 0.32)}
                    fontWeight={700}
                    fill="#92400e"
                  >
                    {item.classCount.toLocaleString()}×
                  </text>
                  <text
                    y={half >= 38 ? 3 : 5}
                    textAnchor="middle"
                    fontSize={Math.min(10.5, half * 0.27)}
                    fontWeight={600}
                    fill="#92400e"
                  >
                    size {item.classSize}
                  </text>
                  {half >= 38 && (
                    <text
                      y={15}
                      textAnchor="middle"
                      fontSize={8.5}
                      fill="#b45309"
                      opacity={0.85}
                    >
                      ({item.totalPresentations.toLocaleString()} pres.)
                    </text>
                  )}

                  {/* Subtle proportional property split bar */}
                  <g>
                    {trueW > 0 && (
                      <rect
                        x={barX}
                        y={barY}
                        width={trueW}
                        height={barH}
                        fill={SPLIT_BAR_COLORS.true}
                      />
                    )}
                    {falseW > 0 && (
                      <rect
                        x={barX + trueW}
                        y={barY}
                        width={falseW}
                        height={barH}
                        fill={SPLIT_BAR_COLORS.false}
                      />
                    )}
                    {unknownW > 0 && (
                      <rect
                        x={barX + trueW + falseW}
                        y={barY}
                        width={unknownW}
                        height={barH}
                        fill={SPLIT_BAR_COLORS.unknown}
                      />
                    )}
                    <rect
                      x={barX}
                      y={barY}
                      width={barW}
                      height={barH}
                      rx={1.5}
                      ry={1.5}
                      fill="none"
                      stroke="rgba(146, 64, 14, 0.28)"
                      strokeWidth={0.75}
                    />
                  </g>

                  {showEdges && intraPairs.length > 0 && (
                    <g transform={`translate(${half - 2}, ${-half + 2})`}>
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
              <strong>Multi-class summary square:</strong> depicts{' '}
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
            Each circle represents an isomorphism class sized by member count in this sample; squares summarize many classes of equal size.
            {showEdges && effectiveTotalPairs > 0
              ? ` Purple dashed edges connect classes with no conflicting invariants (${effectiveTotalPairs.toLocaleString()} open ${
                  effectiveTotalPairs === 1 ? 'pair' : 'pairs'
                }${edgesTruncated ? `; showing top ${MAX_RENDERED_BUBBLE_EDGES} links` : ''}). Click any node or edge to inspect.`
              : ' Click any node to inspect.'}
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
