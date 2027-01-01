import { useEffect, useId, useMemo, useRef, useState } from 'react';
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
  TwinCliqueQuotientEdge,
} from '../math/graph/statistics';
import {
  buildClassHref,
  buildConnectHref,
  buildPropertyHref,
  navigateTo,
} from '../state/router';

export type BubbleColorInvariant = BubbleBooleanInvariantProperty;

function formatPct(x: number): string {
  return `${(x * 100).toFixed(1)}%`;
}

interface BubbleColorScheme {
  fill: string;
  stroke: string;
  text: string;
  dot: string;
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
  dot: '#16a34a',
};

const RED_SCHEME: BubbleColorScheme = {
  fill: '#ffe4e6',
  stroke: '#be123c',
  text: '#881337',
  dot: '#e11d48',
};

const GRAY_SCHEME: BubbleColorScheme = {
  fill: '#f1f5f9',
  stroke: '#64748b',
  text: '#334155',
  dot: '#64748b',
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

const BLOB_KEY = 'blob';
const MIN_CLIQUE_SIZE = 4;
const MAX_INLINE_NODES = 50;
const MAX_FULLSCREEN_NODES = 380;
const MAX_RENDERED_BUBBLE_EDGES = 260;

type GraphBubbleItem =
  | {
      kind: 'single';
      key: string;
      signature: string;
      radius: number;
      cls: SampledClassSummary;
      totalPresentations: number;
      classCount: 1;
    }
  | {
      kind: 'clique';
      key: string;
      signature: string;
      radius: number;
      abelianization: string;
      classCount: number;
      totalPresentations: number;
      internalPairCount: number;
      representativeClass: SampledClassSummary;
      classes: SampledClassSummary[];
    };

interface BlobSummary {
  key: typeof BLOB_KEY;
  classCount: number;
  totalPresentations: number;
  minClassSize: number;
  maxClassSize: number;
  internalPairCount: number;
  sampleInternalPairs: PotentialIsomorphismPair[];
  classes: SampledClassSummary[];
}

interface PlacedBubble {
  item: GraphBubbleItem;
  x: number;
  y: number;
}

interface RawBubbleEdge {
  key: string;
  sourceBubbleKey: string;
  targetBubbleKey: string;
  isDirectSinglePair: boolean;
  pairCount: number;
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

interface BlobGeometry {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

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

// --- Fast O(n log n) Wang et al. / D3 front-chain circle packing ---
interface PackNode {
  item: GraphBubbleItem;
  er: number;
  x: number;
  y: number;
  next: PackNode;
  prev: PackNode;
}

function placeTangent(b: PackNode, a: PackNode, c: PackNode): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d2 = dx * dx + dy * dy;
  if (d2 > 1e-12) {
    const a2 = (a.er + c.er) * (a.er + c.er);
    const b2 = (b.er + c.er) * (b.er + c.er);
    if (a2 > b2) {
      const x = (d2 + b2 - a2) / (2 * d2);
      const y = Math.sqrt(Math.max(0, b2 / d2 - x * x));
      c.x = b.x - x * dx - y * dy;
      c.y = b.y - x * dy + y * dx;
    } else {
      const x = (d2 + a2 - b2) / (2 * d2);
      const y = Math.sqrt(Math.max(0, a2 / d2 - x * x));
      c.x = a.x + x * dx - y * dy;
      c.y = a.y + x * dy + y * dx;
    }
  } else {
    c.x = a.x + c.er;
    c.y = a.y;
  }
}

function packIntersects(a: PackNode, b: PackNode): boolean {
  const dr = a.er + b.er - 1e-6;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return dr * dr > dx * dx + dy * dy;
}

function packScore(node: PackNode): number {
  const a = node;
  const b = node.next;
  const ab = a.er + b.er;
  const dx = (a.x * b.er + b.x * a.er) / ab;
  const dy = (a.y * b.er + b.y * a.er) / ab;
  return dx * dx + dy * dy;
}

function packCirclesFast(
  items: readonly GraphBubbleItem[],
  pad: number
): ZoneBox {
  const n = items.length;
  if (n === 0) return { placed: [], minX: 0, maxX: 0, minY: 0, maxY: 0 };

  const sorted = items
    .slice()
    .sort((a, b) => b.radius - a.radius || (a.key < b.key ? -1 : 1));

  const halfPad = pad / 2;
  const nodes: PackNode[] = sorted.map((item) => {
    const node = {
      item,
      er: item.radius + halfPad,
      x: 0,
      y: 0,
    } as PackNode;
    node.next = node;
    node.prev = node;
    return node;
  });

  if (n === 1) {
    const placed: PlacedBubble[] = [{ item: nodes[0].item, x: 0, y: 0 }];
    return { placed, ...computeBounds(placed) };
  }

  let a = nodes[0];
  let b = nodes[1];
  a.x = -b.er;
  a.y = 0;
  b.x = a.er;
  b.y = 0;

  if (n === 2) {
    const placed: PlacedBubble[] = [
      { item: a.item, x: a.x, y: a.y },
      { item: b.item, x: b.x, y: b.y },
    ];
    return { placed, ...computeBounds(placed) };
  }

  let c = nodes[2];
  placeTangent(b, a, c);

  a.next = c;
  c.prev = a;
  c.next = b;
  b.prev = c;
  b.next = a;
  a.prev = b;

  for (let i = 3; i < n; i++) {
    c = nodes[i];
    let guard = 0;

    while (guard++ < n * 4 + 16) {
      placeTangent(a, b, c);

      let j = b.next;
      let k = a.prev;
      let sj = b.er;
      let sk = a.er;
      let hit = false;

      do {
        if (sj <= sk) {
          if (packIntersects(j, c)) {
            b = j;
            a.next = b;
            b.prev = a;
            hit = true;
            break;
          }
          sj += j.er;
          j = j.next;
        } else {
          if (packIntersects(k, c)) {
            a = k;
            a.next = b;
            b.prev = a;
            hit = true;
            break;
          }
          sk += k.er;
          k = k.prev;
        }
      } while (j !== k.next);

      if (!hit) {
        c.prev = a;
        c.next = b;
        a.next = c;
        b.prev = c;
        b = c;

        let aa = packScore(a);
        let candidate = a.next;
        while (candidate !== b) {
          const ca = packScore(candidate);
          if (ca < aa) {
            a = candidate;
            aa = ca;
          }
          candidate = candidate.next;
        }
        b = a.next;
        break;
      }
    }
  }

  const placed: PlacedBubble[] = nodes.map((nd) => ({
    item: nd.item,
    x: nd.x,
    y: nd.y,
  }));
  const raw = computeBounds(placed);
  const cx = (raw.minX + raw.maxX) / 2;
  const cy = (raw.minY + raw.maxY) / 2;
  const centered = placed.map((p) => ({
    item: p.item,
    x: p.x - cx,
    y: p.y - cy,
  }));
  return { placed: centered, ...computeBounds(centered) };
}

function layoutConnectedComponent(
  comp: readonly GraphBubbleItem[],
  nodeAdj: ReadonlyMap<string, ReadonlySet<string>>,
  linkedToBlob: ReadonlySet<string>
): ZoneBox {
  const n = comp.length;
  if (n === 0) return { placed: [], minX: 0, maxX: 0, minY: 0, maxY: 0 };

  if (n === 1) {
    const placed: PlacedBubble[] = [{ item: comp[0], x: 0, y: 0 }];
    return { placed, ...computeBounds(placed) };
  }

  if (n === 2) {
    const [a, b] = comp;
    const sep = a.radius + b.radius + 40;
    const placed: PlacedBubble[] = [
      { item: a, x: -sep / 2, y: 0 },
      { item: b, x: sep / 2, y: 0 },
    ];
    return { placed, ...computeBounds(placed) };
  }

  if (n === 3) {
    // Crisp equilateral triangle for 3-node cliques / triples
    const maxR = Math.max(comp[0].radius, comp[1].radius, comp[2].radius);
    const side = maxR * 2 + 38;
    const circumR = side / Math.sqrt(3);
    const placed: PlacedBubble[] = [
      { item: comp[0], x: 0, y: -circumR },
      { item: comp[1], x: -side / 2, y: circumR * 0.5 },
      { item: comp[2], x: side / 2, y: circumR * 0.5 },
    ];
    return { placed, ...computeBounds(placed) };
  }

  const circumference = comp.reduce((sum, item) => sum + item.radius * 2 + 34, 0);
  const ringR = Math.max(60, circumference / (2 * Math.PI));
  const px = new Float64Array(n);
  const py = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const angle = Math.PI / 2 + (2 * Math.PI * i) / n;
    px[i] = ringR * Math.cos(angle);
    py[i] = ringR * Math.sin(angle);
  }

  const fx = new Float64Array(n);
  const fy = new Float64Array(n);
  const iterations = 130;

  for (let iter = 0; iter < iterations; iter++) {
    fx.fill(0);
    fy.fill(0);
    const t = iter / iterations;
    const stepScale = 0.36 * (1 - t) + 0.06 * t;

    for (let i = 0; i < n; i++) {
      const itemI = comp[i];
      const neighborsI = nodeAdj.get(itemI.key);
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
        const minGap = itemI.radius + itemJ.radius + 24;

        if (isEdge) {
          const ideal = itemI.radius + itemJ.radius + 44;
          const spring = (dist - ideal) * 0.14;
          fx[i] += ux * spring;
          fy[i] += uy * spring;
          fx[j] -= ux * spring;
          fy[j] -= uy * spring;
        } else {
          const softLimit = itemI.radius + itemJ.radius + 68;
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

      if (linkedToBlob.has(itemI.key)) {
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

  for (let pass = 0; pass < 36; pass++) {
    let moved = false;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = px[j] - px[i];
        let dy = py[j] - py[i];
        let dist = Math.hypot(dx, dy);
        const minGap = comp[i].radius + comp[j].radius + 22;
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

function layoutUnresolvedLeftZone(
  unresolvedItems: readonly GraphBubbleItem[],
  nodeAdj: ReadonlyMap<string, ReadonlySet<string>>,
  linkedToBlob: ReadonlySet<string>
): ZoneBox {
  if (unresolvedItems.length === 0) {
    return { placed: [], minX: 0, maxX: 0, minY: 0, maxY: 0 };
  }

  const byKey = new Map<string, GraphBubbleItem>();
  for (const item of unresolvedItems) byKey.set(item.key, item);

  const visited = new Set<string>();
  const multiComponents: GraphBubbleItem[][] = [];
  const blobOnlyItems: GraphBubbleItem[] = [];
  const selfContainedCliques: GraphBubbleItem[] = [];

  for (const start of unresolvedItems) {
    if (visited.has(start.key)) continue;
    const comp: GraphBubbleItem[] = [];
    const queue: GraphBubbleItem[] = [start];
    visited.add(start.key);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      comp.push(curr);
      const neighbors = nodeAdj.get(curr.key);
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
      if (linkedToBlob.has(comp[0].key)) {
        blobOnlyItems.push(comp[0]);
      } else {
        selfContainedCliques.push(comp[0]);
      }
    } else {
      comp.sort((a, b) => {
        const aB = linkedToBlob.has(a.key) ? 1 : 0;
        const bB = linkedToBlob.has(b.key) ? 1 : 0;
        if (aB !== bB) return bB - aB;
        const aDeg = nodeAdj.get(a.key)?.size ?? 0;
        const bDeg = nodeAdj.get(b.key)?.size ?? 0;
        if (aDeg !== bDeg) return bDeg - aDeg;
        if (a.radius !== b.radius) return b.radius - a.radius;
        return a.key < b.key ? -1 : 1;
      });
      multiComponents.push(comp);
    }
  }

  const placed: PlacedBubble[] = [];
  let cursorY = 0;

  // 1) Multi-node connected components (including expanded pairs k=2 and triples k=3)
  if (multiComponents.length > 0) {
    const compBoxes = multiComponents
      .map((comp) => {
        const box = layoutConnectedComponent(comp, nodeAdj, linkedToBlob);
        return {
          box,
          width: box.maxX - box.minX,
          height: box.maxY - box.minY,
          count: comp.length,
        };
      })
      .sort((a, b) => b.count - a.count || b.width * b.height - a.width * a.height);

    const compGap = 32;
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

  // 2) Self-contained twin-cliques (k >= 4 with no external edges)
  if (selfContainedCliques.length > 0) {
    const cliquePack = packCirclesFast(selfContainedCliques, 14);
    const offsetX = -cliquePack.minX;
    const offsetY = cursorY - cliquePack.minY;
    for (const p of cliquePack.placed) {
      placed.push({ item: p.item, x: p.x + offsetX, y: p.y + offsetY });
    }
    cursorY += cliquePack.maxY - cliquePack.minY + 32;
  }

  // 3) Nodes linked only to the overflow blob: tidy row(s) close to the blob below
  if (blobOnlyItems.length > 0) {
    blobOnlyItems.sort(
      (a, b) => b.radius - a.radius || (a.key < b.key ? -1 : 1)
    );
    const hGap = 24;
    const vGap = 24;
    const maxPerRow =
      blobOnlyItems.length <= 7
        ? blobOnlyItems.length
        : Math.ceil(blobOnlyItems.length / 2);

    const blobRows: GraphBubbleItem[][] = [];
    for (let i = 0; i < blobOnlyItems.length; i += maxPerRow) {
      blobRows.push(blobOnlyItems.slice(i, i + maxPerRow));
    }
    blobRows.reverse();

    for (let rIdx = 0; rIdx < blobRows.length; rIdx++) {
      const rowItems = blobRows[rIdx];
      const maxR = Math.max(...rowItems.map((it) => it.radius));
      const staggerX = blobRows.length > 1 && rIdx < blobRows.length - 1 ? 22 : 0;
      let cursorX = staggerX;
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

function layoutBubblesWithBlob(
  nodes: readonly GraphBubbleItem[],
  rawEdges: readonly RawBubbleEdge[],
  hasBlob: boolean
): {
  placed: PlacedBubble[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  blobGeom: BlobGeometry | null;
} {
  if (nodes.length === 0) {
    const blobGeom = hasBlob ? { cx: 0, cy: 0, rx: 140, ry: 44 } : null;
    return {
      placed: [],
      minX: -160,
      maxX: 160,
      minY: -60,
      maxY: 60,
      blobGeom,
    };
  }

  const nodeAdj = new Map<string, Set<string>>();
  const linkedToBlob = new Set<string>();
  const edgeConnectedKeys = new Set<string>();

  for (const edge of rawEdges) {
    if (edge.sourceBubbleKey === BLOB_KEY && edge.targetBubbleKey !== BLOB_KEY) {
      edgeConnectedKeys.add(edge.targetBubbleKey);
      linkedToBlob.add(edge.targetBubbleKey);
    } else if (edge.targetBubbleKey === BLOB_KEY && edge.sourceBubbleKey !== BLOB_KEY) {
      edgeConnectedKeys.add(edge.sourceBubbleKey);
      linkedToBlob.add(edge.sourceBubbleKey);
    } else if (edge.sourceBubbleKey !== BLOB_KEY && edge.targetBubbleKey !== BLOB_KEY) {
      edgeConnectedKeys.add(edge.sourceBubbleKey);
      edgeConnectedKeys.add(edge.targetBubbleKey);
      let sA = nodeAdj.get(edge.sourceBubbleKey);
      if (!sA) {
        sA = new Set();
        nodeAdj.set(edge.sourceBubbleKey, sA);
      }
      sA.add(edge.targetBubbleKey);
      let sB = nodeAdj.get(edge.targetBubbleKey);
      if (!sB) {
        sB = new Set();
        nodeAdj.set(edge.targetBubbleKey, sB);
      }
      sB.add(edge.sourceBubbleKey);
    }
  }

  const unresolvedItems = nodes.filter(
    (it) => it.kind === 'clique' || edgeConnectedKeys.has(it.key)
  );
  const isolatedSingles = nodes.filter(
    (it) => it.kind === 'single' && !edgeConnectedKeys.has(it.key)
  );

  const leftZone = layoutUnresolvedLeftZone(unresolvedItems, nodeAdj, linkedToBlob);
  const rightZone = packCirclesFast(isolatedSingles, 12);

  const combined: PlacedBubble[] = [];
  let cursorX = 0;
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
    let shiftY: number;
    if (leftZone.placed.length > 0) {
      const leftH = leftZone.maxY - leftZone.minY;
      const rightH = rightZone.maxY - rightZone.minY;
      const leftMidY = targetBottomY - leftH / 2;
      const rightMidY = (rightZone.minY + rightZone.maxY) / 2;
      shiftY =
        rightH <= leftH
          ? leftMidY - rightMidY
          : targetBottomY - rightZone.maxY;
    } else {
      shiftY = targetBottomY - rightZone.maxY;
    }
    for (const p of rightZone.placed) {
      combined.push({ item: p.item, x: p.x + shiftX, y: p.y + shiftY });
    }
  }

  const bounds = computeBounds(combined);
  let blobGeom: BlobGeometry | null = null;
  let minX = bounds.minX;
  let maxX = bounds.maxX;
  let minY = bounds.minY;
  let maxY = bounds.maxY;

  if (hasBlob) {
    const spanW = Math.max(240, bounds.maxX - bounds.minX);
    // Size the closed organic blob cleanly proportional to the layout (never awkward edge-to-edge cutoff)
    const rx = Math.max(125, Math.min(260, spanW * 0.34));
    const ry = 42;
    const blobGap = linkedToBlob.size > 0 ? 52 : 34;

    // Horizontally anchor blob under blob-linked bubbles if any exist, else centered under the whole layout
    let blobCx = (bounds.minX + bounds.maxX) / 2;
    if (linkedToBlob.size > 0) {
      let sumX = 0;
      let cnt = 0;
      for (const p of combined) {
        if (linkedToBlob.has(p.item.key)) {
          sumX += p.x;
          cnt++;
        }
      }
      if (cnt > 0) {
        const avgX = sumX / cnt;
        const centerAll = (bounds.minX + bounds.maxX) / 2;
        blobCx = avgX * 0.65 + centerAll * 0.35;
      }
    }

    const blobCy = bounds.maxY + blobGap + ry;
    blobGeom = { cx: blobCx, cy: blobCy, rx, ry };

    minX = Math.min(minX, blobCx - rx * 1.07);
    maxX = Math.max(maxX, blobCx + rx * 1.07);
    maxY = Math.max(maxY, blobCy + ry * 1.08);
  }

  return { placed: combined, minX, maxX, minY, maxY, blobGeom };
}

/**
 * Generates a closed C^1-smooth organic blob path (Catmull-Rom -> cubic Bezier)
 * around a softly rippled superellipse so there are never arbitrary start/end cutoffs.
 */
function buildOrganicBlobPath(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  phase = 0
): string {
  const count = 20;
  const pts: Array<{ x: number; y: number }> = [];
  const exp = 2 / 2.35;
  for (let i = 0; i < count; i++) {
    const theta = (i * Math.PI * 2) / count;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const bx = Math.sign(c) * Math.pow(Math.abs(c), exp) * rx;
    const by = Math.sign(s) * Math.pow(Math.abs(s), exp) * ry;
    const ripple =
      1 +
      0.036 * Math.sin(3 * theta + phase) +
      0.024 * Math.cos(5 * theta - phase * 1.35);
    pts.push({ x: cx + bx * ripple, y: cy + by * ripple });
  }

  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < count; i++) {
    const p0 = pts[(i - 1 + count) % count];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % count];
    const p3 = pts[(i + 2) % count];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return `${d} Z`;
}

/**
 * Deterministic phyllotaxis point cloud strictly inside the outer annulus [minR, maxR]
 * for 1A Soft Point-Cloud twin-clique nodes (k >= 4).
 */
function buildPointCloudDots(
  r: number,
  clearR: number,
  classCount: number
): Array<{ x: number; y: number; dotR: number; opacity: number }> {
  const dotCount = Math.min(28, Math.round(5 + Math.sqrt(classCount) * 2.5));
  const minR = clearR + 2.4;
  const maxR = Math.max(minR + 1, r - 3.0);
  const golden = 2.399963229728653;
  const pts: Array<{ x: number; y: number; dotR: number; opacity: number }> = [];

  for (let i = 0; i < dotCount; i++) {
    const u = (i + 0.5) / dotCount;
    const dist = Math.sqrt(minR * minR + u * (maxR * maxR - minR * minR));
    const angle = classCount + i * golden;
    pts.push({
      x: Math.cos(angle) * dist,
      y: Math.sin(angle) * dist,
      dotR: 1.35 + (i % 3) * 0.42,
      opacity: 0.42 + (i % 3) * 0.14,
    });
  }
  return pts;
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

function getColorSchemeForStatus(status: InvariantStatusValue): {
  scheme: BubbleColorScheme;
  gradKey: 'true' | 'false' | 'unknown';
} {
  if (status === 'ProvenTrue') return { scheme: GREEN_SCHEME, gradKey: 'true' };
  if (status === 'ProvenFalse') return { scheme: RED_SCHEME, gradKey: 'false' };
  return { scheme: GRAY_SCHEME, gradKey: 'unknown' };
}

interface ClassBubbleChartProps {
  classes: readonly SampledClassSummary[];
  potentiallyIsomorphicPairs?: readonly PotentialIsomorphismPair[];
  totalPotentiallyIsomorphicPairs?: number;
  twinCliqueQuotientEdges?: readonly TwinCliqueQuotientEdge[];
  propertyShareBounds?: Record<BubbleBooleanInvariantProperty, PropertyShareBounds>;
  wordStyle: 'case' | 'inverse';
}

export function ClassBubbleChart({
  classes,
  potentiallyIsomorphicPairs = [],
  totalPotentiallyIsomorphicPairs,
  twinCliqueQuotientEdges,
  propertyShareBounds,
  wordStyle,
}: ClassBubbleChartProps) {
  const reactId = useId().replace(/:/g, '');
  const blobClipId = `bubble-blob-clip-${reactId}`;
  const gradTrueId = `clique-fade-true-${reactId}`;
  const gradFalseId = `clique-fade-false-${reactId}`;
  const gradUnknownId = `clique-fade-unknown-${reactId}`;

  const [pinnedProperty, setPinnedProperty] =
    useState<BubbleColorInvariant>('finite');
  const [hoveredProperty, setHoveredProperty] =
    useState<BubbleColorInvariant | null>(null);
  const [showEdges, setShowEdges] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [hoveredEdgeKey, setHoveredEdgeKey] = useState<string | null>(null);
  const [blobExpanded, setBlobExpanded] = useState(false);
  const [expandedCliqueKey, setExpandedCliqueKey] = useState<string | null>(null);
  const [expandedEdgeKey, setExpandedEdgeKey] = useState<string | null>(null);

  const activeProperty = hoveredProperty ?? pinnedProperty;
  const maxNodes = isFullscreen ? MAX_FULLSCREEN_NODES : MAX_INLINE_NODES;

  useEffect(() => {
    if (!isFullscreen) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen]);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setExpandedCliqueKey(null);
    setExpandedEdgeKey(null);
    setBlobExpanded(false);
  }, [classes]);

  const effectiveTotalPairs =
    totalPotentiallyIsomorphicPairs ?? potentiallyIsomorphicPairs.length;

  const {
    visibleNodes,
    cliqueCount,
    blob,
    layout,
    bubbleEdges,
    edgesTruncated,
  } = useMemo(() => {
    if (classes.length === 0) {
      return {
        visibleNodes: [] as GraphBubbleItem[],
        cliqueCount: 0,
        blob: null as BlobSummary | null,
        layout: layoutBubblesWithBlob([], [], false),
        bubbleEdges: [] as AggregatedBubbleEdge[],
        edgesTruncated: false,
      };
    }

    // 1. Group classes by exact true-twin invariantSignature
    const bySignature = new Map<string, SampledClassSummary[]>();
    for (const c of classes) {
      const sig = c.invariantSignature || `cid:${c.componentId}`;
      let arr = bySignature.get(sig);
      if (!arr) {
        arr = [];
        bySignature.set(sig, arr);
      }
      arr.push(c);
    }

    let maxSingleSize = 1;
    let maxTotalPres = 1;
    for (const bucket of bySignature.values()) {
      let sum = 0;
      for (const c of bucket) {
        sum += c.sampleCount;
        if (bucket.length < MIN_CLIQUE_SIZE && c.sampleCount > maxSingleSize) {
          maxSingleSize = c.sampleCount;
        }
      }
      if (sum > maxTotalPres) maxTotalPres = sum;
    }

    const singleRadius = (size: number): number => {
      if (maxSingleSize <= 1) return 15;
      const ratio = Math.sqrt(size / maxSingleSize);
      return Math.max(12, Math.min(44, 12 + ratio * 32));
    };

    const cliqueRadius = (classCount: number, totalPres: number): number => {
      const countTerm = Math.log2(classCount + 1) * 4.2;
      const presTerm = Math.sqrt(totalPres / Math.max(1, maxTotalPres)) * 12;
      return Math.max(20, Math.min(44, 14 + countTerm + presTerm));
    };

    // Build atomic signature units:
    // - k = 1: 1 single bubble
    // - k = 2 or 3 (< MIN_CLIQUE_SIZE): 2 or 3 normal single bubbles connected by pairwise edges
    // - k >= 4: 1 Soft Point-Cloud twin-clique node
    interface SignatureUnit {
      sig: string;
      abelianization: string;
      nodes: GraphBubbleItem[];
      classes: SampledClassSummary[];
      totalPresentations: number;
      maxClassSize: number;
      isClique: boolean;
      internalPairCount: number;
    }

    const units: SignatureUnit[] = [];
    const unitBySig = new Map<string, SignatureUnit>();
    const sigByComponentId = new Map<string, string>();

    for (const [sig, bucket] of bySignature.entries()) {
      bucket.sort(
        (a, b) =>
          b.sampleCount - a.sampleCount ||
          (a.componentId < b.componentId ? -1 : 1)
      );
      let totalPres = 0;
      for (const c of bucket) {
        sigByComponentId.set(c.componentId, sig);
        totalPres += c.sampleCount;
      }

      if (bucket.length < MIN_CLIQUE_SIZE) {
        const expandedNodes: GraphBubbleItem[] = bucket.map((cls) => ({
          kind: 'single',
          key: `single:${cls.componentId}`,
          signature: sig,
          radius: singleRadius(cls.sampleCount),
          cls,
          totalPresentations: cls.sampleCount,
          classCount: 1,
        }));
        const unit: SignatureUnit = {
          sig,
          abelianization: bucket[0].abelianization,
          nodes: expandedNodes,
          classes: bucket,
          totalPresentations: totalPres,
          maxClassSize: bucket[0].sampleCount,
          isClique: false,
          internalPairCount: (bucket.length * (bucket.length - 1)) / 2,
        };
        units.push(unit);
        unitBySig.set(sig, unit);
      } else {
        const cliqueNode: GraphBubbleItem = {
          kind: 'clique',
          key: `clique:${bucket[0].componentId}`,
          signature: sig,
          radius: cliqueRadius(bucket.length, totalPres),
          abelianization: bucket[0].abelianization,
          classCount: bucket.length,
          totalPresentations: totalPres,
          internalPairCount: (bucket.length * (bucket.length - 1)) / 2,
          representativeClass: bucket[0],
          classes: bucket,
        };
        const unit: SignatureUnit = {
          sig,
          abelianization: bucket[0].abelianization,
          nodes: [cliqueNode],
          classes: bucket,
          totalPresentations: totalPres,
          maxClassSize: bucket[0].sampleCount,
          isClique: true,
          internalPairCount: (bucket.length * (bucket.length - 1)) / 2,
        };
        units.push(unit);
        unitBySig.set(sig, unit);
      }
    }

    // 2. Gather lossless cross-signature quotient edges
    const quotientEdgeList: Array<{
      sigA: string;
      sigB: string;
      pairCount: number;
      samplePairs: PotentialIsomorphismPair[];
    }> = [];

    if (twinCliqueQuotientEdges) {
      for (const qe of twinCliqueQuotientEdges) {
        if (
          qe.sourceSignature === qe.targetSignature ||
          !unitBySig.has(qe.sourceSignature) ||
          !unitBySig.has(qe.targetSignature)
        ) {
          continue;
        }
        quotientEdgeList.push({
          sigA: qe.sourceSignature,
          sigB: qe.targetSignature,
          pairCount: qe.pairCount,
          samplePairs: qe.samplePairs,
        });
      }
    } else {
      const fallbackMap = new Map<
        string,
        {
          sigA: string;
          sigB: string;
          pairCount: number;
          samplePairs: PotentialIsomorphismPair[];
        }
      >();
      for (const p of potentiallyIsomorphicPairs) {
        const sA = sigByComponentId.get(p.sourceComponentId);
        const sB = sigByComponentId.get(p.targetComponentId);
        if (!sA || !sB || sA === sB) continue;
        const [lo, hi] = sA < sB ? [sA, sB] : [sB, sA];
        const k = `${lo}||${hi}`;
        let entry = fallbackMap.get(k);
        if (!entry) {
          entry = { sigA: lo, sigB: hi, pairCount: 0, samplePairs: [] };
          fallbackMap.set(k, entry);
        }
        entry.pairCount++;
        if (entry.samplePairs.length < 30) entry.samplePairs.push(p);
      }
      for (const e of fallbackMap.values()) quotientEdgeList.push(e);
    }

    const edgeBearingSigs = new Set<string>();
    for (const e of quotientEdgeList) {
      edgeBearingSigs.add(e.sigA);
      edgeBearingSigs.add(e.sigB);
    }

    // 3. Balanced priority ranking so large single classes are never evicted by tiny cliques:
    //    Score primarily by total presentations (with a gentle boost for external edges),
    //    keeping expanded pairs (k=2) and triples (k=3) atomic so they don't split across the blob boundary.
    const unitScore = (u: SignatureUnit): number => {
      const hasExtEdge = edgeBearingSigs.has(u.sig);
      const base = u.totalPresentations + u.maxClassSize * 0.5;
      return hasExtEdge ? base * 1.4 + 4 : base;
    };

    const rankedUnits = units.slice().sort((a, b) => {
      const sa = unitScore(a);
      const sb = unitScore(b);
      if (sa !== sb) return sb - sa;
      if (a.classes.length !== b.classes.length) return b.classes.length - a.classes.length;
      return a.sig < b.sig ? -1 : 1;
    });

    const shownNodes: GraphBubbleItem[] = [];
    const shownUnits: SignatureUnit[] = [];
    const overflowUnits: SignatureUnit[] = [];
    const shownKeysBySig = new Map<string, string[]>();
    const shownByKey = new Map<string, GraphBubbleItem>();
    let shownCliques = 0;

    for (const unit of rankedUnits) {
      if (shownNodes.length + unit.nodes.length <= maxNodes) {
        shownUnits.push(unit);
        const keys: string[] = [];
        for (const nd of unit.nodes) {
          shownNodes.push(nd);
          shownByKey.set(nd.key, nd);
          keys.push(nd.key);
          if (nd.kind === 'clique') shownCliques++;
        }
        shownKeysBySig.set(unit.sig, keys);
      } else {
        overflowUnits.push(unit);
        shownKeysBySig.set(unit.sig, [BLOB_KEY]);
      }
    }

    // 4. Aggregate overflow units into the single closed organic blob
    let blobSummary: BlobSummary | null = null;
    if (overflowUnits.length > 0) {
      const blobClasses: SampledClassSummary[] = [];
      let totalPres = 0;
      let minSize = Infinity;
      let maxSize = 0;
      let blobInternalPairs = 0;
      const blobSamplePairs: PotentialIsomorphismPair[] = [];

      for (const unit of overflowUnits) {
        blobInternalPairs += unit.internalPairCount;
        if (unit.classes.length >= 2) {
          for (let i = 0; i < unit.classes.length && blobSamplePairs.length < 25; i++) {
            for (let j = i + 1; j < unit.classes.length && blobSamplePairs.length < 25; j++) {
              blobSamplePairs.push({
                sourceComponentId: unit.classes[i].componentId,
                targetComponentId: unit.classes[j].componentId,
                sourceRepId: unit.classes[i].standardRepresentativeId,
                targetRepId: unit.classes[j].standardRepresentativeId,
                abelianization: unit.abelianization,
              });
            }
          }
        }
        for (const c of unit.classes) {
          blobClasses.push(c);
          totalPres += c.sampleCount;
          if (c.sampleCount < minSize) minSize = c.sampleCount;
          if (c.sampleCount > maxSize) maxSize = c.sampleCount;
        }
      }

      blobClasses.sort(
        (a, b) =>
          b.sampleCount - a.sampleCount ||
          (a.componentId < b.componentId ? -1 : 1)
      );

      blobSummary = {
        key: BLOB_KEY,
        classCount: blobClasses.length,
        totalPresentations: totalPres,
        minClassSize: minSize,
        maxClassSize: maxSize,
        internalPairCount: blobInternalPairs,
        sampleInternalPairs: blobSamplePairs,
        classes: blobClasses,
      };
    }

    // 5. Build all visible edges:
    //    (a) Internal pairwise edges inside expanded k=2 pairs and k=3 triples
    //    (b) Cross-signature quotient edges mapped onto shown nodes / BLOB_KEY
    const rawEdgeMap = new Map<string, RawBubbleEdge>();

    const addEdge = (
      kA: string,
      kB: string,
      pairCount: number,
      samplePairs: readonly PotentialIsomorphismPair[]
    ) => {
      if (kA === kB) {
        if (kA === BLOB_KEY && blobSummary) {
          blobSummary.internalPairCount += pairCount;
          for (const p of samplePairs) {
            if (blobSummary.sampleInternalPairs.length < 25) {
              blobSummary.sampleInternalPairs.push(p);
            }
          }
        }
        return;
      }

      const [lo, hi] = kA < kB ? [kA, kB] : [kB, kA];
      const eKey = `${lo}||${hi}`;
      let edge = rawEdgeMap.get(eKey);
      if (!edge) {
        const nA = shownByKey.get(lo);
        const nB = shownByKey.get(hi);
        edge = {
          key: eKey,
          sourceBubbleKey: lo,
          targetBubbleKey: hi,
          isDirectSinglePair: nA?.kind === 'single' && nB?.kind === 'single',
          pairCount: 0,
          pairs: [],
        };
        rawEdgeMap.set(eKey, edge);
      }
      edge.pairCount += pairCount;
      for (const p of samplePairs) {
        if (edge.pairs.length < 30) edge.pairs.push(p);
      }
    };

    // (a) Internal edges for expanded k=2 / k=3 units
    for (const unit of shownUnits) {
      if (!unit.isClique && unit.nodes.length >= 2) {
        for (let i = 0; i < unit.classes.length; i++) {
          for (let j = i + 1; j < unit.classes.length; j++) {
            const cA = unit.classes[i];
            const cB = unit.classes[j];
            addEdge(unit.nodes[i].key, unit.nodes[j].key, 1, [
              {
                sourceComponentId: cA.componentId,
                targetComponentId: cB.componentId,
                sourceRepId: cA.standardRepresentativeId,
                targetRepId: cB.standardRepresentativeId,
                abelianization: unit.abelianization,
              },
            ]);
          }
        }
      }
    }

    // (b) Cross-signature quotient edges
    for (const qe of quotientEdgeList) {
      const unitA = unitBySig.get(qe.sigA)!;
      const unitB = unitBySig.get(qe.sigB)!;
      const keysA = shownKeysBySig.get(qe.sigA) ?? [BLOB_KEY];
      const keysB = shownKeysBySig.get(qe.sigB) ?? [BLOB_KEY];

      if (keysA.length === 1 && keysB.length === 1) {
        addEdge(keysA[0], keysB[0], qe.pairCount, qe.samplePairs);
      } else {
        // One or both endpoints were expanded (k=2 or k=3); emit exact edges per expanded bubble
        for (let i = 0; i < keysA.length; i++) {
          const kA = keysA[i];
          const classesA =
            kA === BLOB_KEY || unitA.isClique ? unitA.classes : [unitA.classes[i]];
          for (let j = 0; j < keysB.length; j++) {
            const kB = keysB[j];
            const classesB =
              kB === BLOB_KEY || unitB.isClique ? unitB.classes : [unitB.classes[j]];
            const subPairs: PotentialIsomorphismPair[] = [];
            for (const cA of classesA) {
              for (const cB of classesB) {
                if (subPairs.length < 20) {
                  subPairs.push({
                    sourceComponentId: cA.componentId,
                    targetComponentId: cB.componentId,
                    sourceRepId: cA.standardRepresentativeId,
                    targetRepId: cB.standardRepresentativeId,
                    abelianization: unitA.abelianization,
                  });
                }
              }
            }
            addEdge(kA, kB, classesA.length * classesB.length, subPairs);
          }
        }
      }
    }

    const allRawEdges = Array.from(rawEdgeMap.values()).sort((a, b) => {
      if (a.isDirectSinglePair !== b.isDirectSinglePair) {
        return a.isDirectSinglePair ? -1 : 1;
      }
      return b.pairCount - a.pairCount;
    });

    const truncated = allRawEdges.length > MAX_RENDERED_BUBBLE_EDGES;
    const visibleRawEdges = truncated
      ? allRawEdges.slice(0, MAX_RENDERED_BUBBLE_EDGES)
      : allRawEdges;

    // 6. Compute two-zone layout above the closed organic blob
    const computedLayout = layoutBubblesWithBlob(
      shownNodes,
      visibleRawEdges,
      blobSummary !== null
    );
    const placedByKey = new Map<string, PlacedBubble>();
    for (const pb of computedLayout.placed) {
      placedByKey.set(pb.item.key, pb);
    }

    const bg = computedLayout.blobGeom;

    const positionedEdges: AggregatedBubbleEdge[] = visibleRawEdges.map((re) => {
      if (re.sourceBubbleKey === BLOB_KEY || re.targetBubbleKey === BLOB_KEY) {
        const nodeKey =
          re.sourceBubbleKey === BLOB_KEY
            ? re.targetBubbleKey
            : re.sourceBubbleKey;
        const pb = placedByKey.get(nodeKey)!;
        const x1 = pb.x;
        const y1 = pb.y;

        // Anchor edge neatly onto the top contour of the closed blob
        const targetX = bg
          ? Math.max(bg.cx - bg.rx * 0.78, Math.min(bg.cx + bg.rx * 0.78, pb.x))
          : pb.x;
        const normX = bg ? Math.min(0.95, Math.abs((targetX - bg.cx) / bg.rx)) : 0;
        const topContourY = bg
          ? bg.cy - bg.ry * Math.pow(Math.max(0.05, 1 - Math.pow(normX, 2.35)), 1 / 2.35) + 4
          : computedLayout.maxY + 40;

        let blocker: PlacedBubble | null = null;
        for (const other of computedLayout.placed) {
          if (other.item.key === nodeKey) continue;
          if (
            other.y > pb.y + 4 &&
            Math.abs(other.x - (x1 + targetX) / 2) < other.item.radius + 10
          ) {
            if (!blocker || other.y < blocker.y) blocker = other;
          }
        }

        if (blocker) {
          const side = pb.x <= blocker.x ? -1 : 1;
          const cx = blocker.x + side * (blocker.item.radius + 20);
          const cy = (y1 + topContourY) / 2;
          return {
            ...re,
            x1,
            y1,
            x2: targetX,
            y2: topContourY,
            cx,
            cy,
            labelX: 0.25 * x1 + 0.5 * cx + 0.25 * targetX,
            labelY: 0.25 * y1 + 0.5 * cy + 0.25 * topContourY,
          };
        }

        const edgeStartVisY = y1 + pb.item.radius;
        return {
          ...re,
          x1,
          y1,
          x2: targetX,
          y2: topContourY,
          labelX: (x1 + targetX) / 2,
          labelY: (edgeStartVisY + topContourY) / 2,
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
      visibleNodes: shownNodes,
      cliqueCount: shownCliques,
      blob: blobSummary,
      layout: computedLayout,
      bubbleEdges: positionedEdges,
      edgesTruncated: truncated,
    };
  }, [classes, potentiallyIsomorphicPairs, twinCliqueQuotientEdges, maxNodes]);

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

  const blobCounts = useMemo(() => {
    if (!blob) return null;
    return getGroupStatusCounts(blob.classes, activeProperty);
  }, [blob, activeProperty]);

  const hoveredNode = useMemo(
    () => visibleNodes.find((b) => b.key === hoveredKey) ?? null,
    [visibleNodes, hoveredKey]
  );

  const hoveredEdge = useMemo(
    () => bubbleEdges.find((e) => e.key === hoveredEdgeKey) ?? null,
    [bubbleEdges, hoveredEdgeKey]
  );

  const expandedEdge = useMemo(() => {
    if (!expandedEdgeKey) return null;
    return bubbleEdges.find((e) => e.key === expandedEdgeKey) ?? null;
  }, [bubbleEdges, expandedEdgeKey]);

  const expandedClique = useMemo(() => {
    if (!expandedCliqueKey) return null;
    const found = visibleNodes.find(
      (n): n is Extract<GraphBubbleItem, { kind: 'clique' }> =>
        n.kind === 'clique' && n.key === expandedCliqueKey
    );
    return found ?? null;
  }, [visibleNodes, expandedCliqueKey]);

  const describeClassInvariant = (cls: SampledClassSummary): string => {
    const cfg = BOOLEAN_INVARIANT_CONFIGS[activeProperty];
    const st = getClassStatusForProperty(cls, activeProperty);
    if (st === 'ProvenTrue') return cfg.trueLabel;
    if (st === 'ProvenFalse') return cfg.falseLabel;
    return cfg.unknownLabel;
  };

  const describeBlobInvariantBreakdown = (): string => {
    if (!blobCounts) return '';
    const cfg = BOOLEAN_INVARIANT_CONFIGS[activeProperty];
    const parts: string[] = [];
    if (blobCounts.trueCount > 0) parts.push(`${blobCounts.trueCount} ${cfg.trueLabel}`);
    if (blobCounts.falseCount > 0) parts.push(`${blobCounts.falseCount} ${cfg.falseLabel}`);
    if (blobCounts.unknownCount > 0)
      parts.push(`${blobCounts.unknownCount} ${cfg.unknownLabel}`);
    return parts.join(', ');
  };

  if (classes.length === 0) return null;

  const pad = 26;
  const vbY = layout.minY - pad;
  const vbH = Math.max(190, layout.maxY - layout.minY + pad * 2);
  const rawW = layout.maxX - layout.minX + pad * 2;
  const vbW = Math.max(480, rawW, vbH * 1.55);
  const centerX = (layout.minX + layout.maxX) / 2;
  const vbX = centerX - vbW / 2;

  const effectiveZoom = isFullscreen ? zoom : 1;
  const curVbW = vbW / effectiveZoom;
  const curVbH = vbH / effectiveZoom;
  const curVbX = vbX + (vbW - curVbW) / 2 + (isFullscreen ? pan.x : 0);
  const curVbY = vbY + (vbH - curVbH) / 2 + (isFullscreen ? pan.y : 0);

  const clampPan = (nx: number, ny: number, z: number) => {
    const maxPanX = vbW * 0.55 + (vbW - vbW / z) * 0.5;
    const maxPanY = vbH * 0.55 + (vbH - vbH / z) * 0.5;
    return {
      x: Math.max(-maxPanX, Math.min(maxPanX, nx)),
      y: Math.max(-maxPanY, Math.min(maxPanY, ny)),
    };
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    if (!isFullscreen) return;
    e.preventDefault();
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    const nextZoom = Math.max(1, Math.min(8, zoom * factor));
    if (Math.abs(nextZoom - zoom) < 1e-4) return;

    const relX = (e.clientX - rect.left) / rect.width;
    const relY = (e.clientY - rect.top) / rect.height;
    const cursorSvgX = curVbX + relX * curVbW;
    const cursorSvgY = curVbY + relY * curVbH;

    const nextW = vbW / nextZoom;
    const nextH = vbH / nextZoom;
    const nextCurX = cursorSvgX - relX * nextW;
    const nextCurY = cursorSvgY - relY * nextH;
    const nextPanX = nextCurX - (vbX + (vbW - nextW) / 2);
    const nextPanY = nextCurY - (vbY + (vbH - nextH) / 2);

    setZoom(nextZoom);
    if (nextZoom <= 1.001) {
      setPan({ x: 0, y: 0 });
    } else {
      setPan(clampPan(nextPanX, nextPanY, nextZoom));
    }
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isFullscreen || e.button !== 0) return;
    dragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dxPx = e.clientX - drag.startClientX;
    const dyPx = e.clientY - drag.startClientY;
    if (!drag.moved && Math.hypot(dxPx, dyPx) < 4) return;
    if (!drag.moved) {
      drag.moved = true;
      setIsPanning(true);
      svgRef.current?.setPointerCapture(e.pointerId);
    }
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const scaleX = curVbW / rect.width;
    const scaleY = curVbH / rect.height;
    setPan(
      clampPan(
        drag.startPanX - dxPx * scaleX,
        drag.startPanY - dyPx * scaleY,
        zoom
      )
    );
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (drag.moved) {
      suppressClickRef.current = true;
      setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
      try {
        svgRef.current?.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if capture was already released
      }
    }
    dragRef.current = null;
    setIsPanning(false);
  };

  const blobGeom = layout.blobGeom;
  const blobMainPath =
    blob && blobGeom
      ? buildOrganicBlobPath(blobGeom.cx, blobGeom.cy, blobGeom.rx, blobGeom.ry, 0.2)
      : null;
  const blobEchoPath =
    blob && blobGeom
      ? buildOrganicBlobPath(
          blobGeom.cx,
          blobGeom.cy,
          blobGeom.rx * 1.045,
          blobGeom.ry * 1.08,
          1.45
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

  const blobLeft = blobGeom ? blobGeom.cx - blobGeom.rx * 1.08 : 0;
  const blobFullW = blobGeom ? blobGeom.rx * 2.16 : 0;
  const blobTop = blobGeom ? blobGeom.cy - blobGeom.ry * 1.12 : 0;
  const blobFullH = blobGeom ? blobGeom.ry * 2.24 : 0;
  const blobTotal = blobCounts
    ? Math.max(1, blobCounts.trueCount + blobCounts.falseCount + blobCounts.unknownCount)
    : 1;
  const blobTrueW = blobCounts ? (blobCounts.trueCount / blobTotal) * blobFullW : 0;
  const blobFalseW = blobCounts ? (blobCounts.falseCount / blobTotal) * blobFullW : 0;
  const blobUnknownW = Math.max(0, blobFullW - blobTrueW - blobFalseW);

  const isBlobHovered = hoveredKey === BLOB_KEY;
  const isBlobConnectedToHoveredEdge =
    hoveredEdge !== null &&
    (hoveredEdge.sourceBubbleKey === BLOB_KEY ||
      hoveredEdge.targetBubbleKey === BLOB_KEY);

  const blobSizeLabel =
    blob === null
      ? ''
      : blob.minClassSize === blob.maxClassSize
        ? `size ${blob.minClassSize}`
        : `sizes ${blob.minClassSize}–${blob.maxClassSize}`;

  const expandedCliquePairs = useMemo(() => {
    if (!expandedClique) return [];
    const pairs: PotentialIsomorphismPair[] = [];
    const list = expandedClique.classes;
    for (let i = 0; i < list.length && pairs.length < 20; i++) {
      for (let j = i + 1; j < list.length && pairs.length < 20; j++) {
        pairs.push({
          sourceComponentId: list[i].componentId,
          targetComponentId: list[j].componentId,
          sourceRepId: list[i].standardRepresentativeId,
          targetRepId: list[j].standardRepresentativeId,
          abelianization: expandedClique.abelianization,
        });
      }
    }
    return pairs;
  }, [expandedClique]);

  return (
    <div
      className={`bubble-chart-container${
        isFullscreen ? ' bubble-chart-fullscreen' : ''
      }`}
    >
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
              {cliqueCount > 0 && (
                <span className="bubble-legend-item">
                  <span className="bubble-clique-swatch" aria-hidden="true" />
                  Twin-clique ({MIN_CLIQUE_SIZE}×+)
                </span>
              )}
              {blob && (
                <span className="bubble-legend-item">
                  <span className="bubble-blob-swatch" aria-hidden="true" />
                  Smaller classes
                </span>
              )}
              {showEdges && effectiveTotalPairs > 0 && (
                <span className="bubble-legend-item">
                  <span className="bubble-edge-swatch" />
                  Potential ≅
                </span>
              )}
            </div>

            <div className="flex-row" style={{ gap: '0.55rem' }}>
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

              {isFullscreen && (
                <div className="bubble-zoom-controls" aria-label="Zoom controls">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      const next = Math.max(1, zoom / 1.35);
                      setZoom(next);
                      if (next <= 1.001) setPan({ x: 0, y: 0 });
                    }}
                    disabled={zoom <= 1.01}
                    title="Zoom out"
                  >
                    −
                  </button>
                  <span className="muted bubble-zoom-readout">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setZoom((z) => Math.min(8, z * 1.35))}
                    disabled={zoom >= 7.99}
                    title="Zoom in"
                  >
                    +
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setZoom(1);
                      setPan({ x: 0, y: 0 });
                    }}
                    disabled={zoom <= 1.01 && Math.abs(pan.x) < 1 && Math.abs(pan.y) < 1}
                  >
                    Reset
                  </button>
                </div>
              )}

              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setIsFullscreen((prev) => !prev)}
                title={
                  isFullscreen
                    ? 'Exit fullscreen (Esc)'
                    : `Open fullscreen explorer (up to ${MAX_FULLSCREEN_NODES} nodes with pan & zoom)`
                }
              >
                {isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              </button>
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
              ref={svgRef}
              viewBox={`${curVbX} ${curVbY} ${curVbW} ${curVbH}`}
              className={`bubble-chart-svg${
                isFullscreen ? ' bubble-chart-svg-fullscreen' : ''
              }${isPanning ? ' is-panning' : ''}`}
              role="img"
              aria-label="Isomorphism classes bubble visualization"
              onWheel={handleWheel}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onDoubleClick={() => {
                if (isFullscreen) {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }
              }}
            >
              <defs>
                <radialGradient id={gradTrueId} cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor={GREEN_SCHEME.fill} stopOpacity="0.98" />
                  <stop offset="68%" stopColor={GREEN_SCHEME.fill} stopOpacity="0.92" />
                  <stop offset="100%" stopColor={GREEN_SCHEME.fill} stopOpacity="0" />
                </radialGradient>
                <radialGradient id={gradFalseId} cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor={RED_SCHEME.fill} stopOpacity="0.98" />
                  <stop offset="68%" stopColor={RED_SCHEME.fill} stopOpacity="0.92" />
                  <stop offset="100%" stopColor={RED_SCHEME.fill} stopOpacity="0" />
                </radialGradient>
                <radialGradient id={gradUnknownId} cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor={GRAY_SCHEME.fill} stopOpacity="0.98" />
                  <stop offset="68%" stopColor={GRAY_SCHEME.fill} stopOpacity="0.92" />
                  <stop offset="100%" stopColor={GRAY_SCHEME.fill} stopOpacity="0" />
                </radialGradient>

                {blob && blobMainPath && (
                  <clipPath id={blobClipId}>
                    <path d={blobMainPath} className="bubble-blob-shape" />
                  </clipPath>
                )}
              </defs>

              {/* Potential isomorphism edges rendered beneath bubbles and blob */}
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
                      ? Math.min(4, 2 + Math.log10(edge.pairCount + 1))
                      : Math.min(2.8, 1.3 + Math.log10(edge.pairCount + 1) * 0.6);

                    return (
                      <g
                        key={edge.key}
                        className="bubble-edge"
                        onMouseEnter={() => setHoveredEdgeKey(edge.key)}
                        onMouseLeave={() => setHoveredEdgeKey(null)}
                        onClick={() => {
                          if (suppressClickRef.current) return;
                          if (edge.isDirectSinglePair && edge.pairs.length === 1) {
                            const p = edge.pairs[0];
                            navigateTo(buildConnectHref(p.sourceRepId, p.targetRepId));
                          } else {
                            setBlobExpanded(false);
                            setExpandedCliqueKey(null);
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
                        {(edge.pairCount > 1 || highlighted) && (
                          <g transform={`translate(${edge.labelX}, ${edge.labelY})`}>
                            <rect
                              x={-15}
                              y={-8}
                              width={30}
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
                              {edge.pairCount > 999
                                ? '999+'
                                : edge.pairCount === 1
                                  ? '?≅'
                                  : edge.pairCount}
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })}
                </g>
              )}

              {/* Closed gently-animated organic blob aggregating overflow classes */}
              {blob && blobGeom && blobMainPath && blobEchoPath && (
                <g
                  className="bubble-blob-group"
                  onMouseEnter={() => setHoveredKey(BLOB_KEY)}
                  onMouseLeave={() => setHoveredKey(null)}
                  onClick={() => {
                    if (suppressClickRef.current) return;
                    setExpandedEdgeKey(null);
                    setExpandedCliqueKey(null);
                    setBlobExpanded((prev) => !prev);
                  }}
                >
                  {/* Soft counter-breathing outer halo for fluid depth */}
                  <path
                    d={blobEchoPath}
                    fill="none"
                    stroke="#94a3b8"
                    strokeWidth={1.1}
                    opacity={0.38}
                    className="bubble-blob-echo"
                  />

                  {/* Proportional green / red / gray fill clipped inside the closed organic blob */}
                  <g clipPath={`url(#${blobClipId})`}>
                    {blobTrueW > 0 && (
                      <rect
                        x={blobLeft - 2}
                        y={blobTop - 2}
                        width={blobTrueW + 2.5}
                        height={blobFullH + 4}
                        fill={GREEN_SCHEME.fill}
                      />
                    )}
                    {blobFalseW > 0 && (
                      <rect
                        x={blobLeft + blobTrueW - 0.5}
                        y={blobTop - 2}
                        width={blobFalseW + 1}
                        height={blobFullH + 4}
                        fill={RED_SCHEME.fill}
                      />
                    )}
                    {blobUnknownW > 0 && (
                      <rect
                        x={blobLeft + blobTrueW + blobFalseW - 0.5}
                        y={blobTop - 2}
                        width={blobUnknownW + 3}
                        height={blobFullH + 4}
                        fill={GRAY_SCHEME.fill}
                      />
                    )}
                    {blobTrueW > 0 && (blobFalseW > 0 || blobUnknownW > 0) && (
                      <line
                        x1={blobLeft + blobTrueW}
                        y1={blobTop}
                        x2={blobLeft + blobTrueW}
                        y2={blobTop + blobFullH}
                        stroke="rgba(24, 32, 44, 0.12)"
                        strokeWidth={1}
                      />
                    )}
                    {blobFalseW > 0 && blobUnknownW > 0 && (
                      <line
                        x1={blobLeft + blobTrueW + blobFalseW}
                        y1={blobTop}
                        x2={blobLeft + blobTrueW + blobFalseW}
                        y2={blobTop + blobFullH}
                        stroke="rgba(24, 32, 44, 0.12)"
                        strokeWidth={1}
                      />
                    )}
                  </g>

                  {/* Closed wavy contour */}
                  <path
                    d={blobMainPath}
                    fill="none"
                    stroke={
                      isBlobConnectedToHoveredEdge
                        ? '#6d28d9'
                        : isBlobHovered || blobExpanded
                          ? '#334155'
                          : '#64748b'
                    }
                    strokeWidth={
                      isBlobHovered || blobExpanded || isBlobConnectedToHoveredEdge
                        ? 2.2
                        : 1.5
                    }
                    className="bubble-blob-shape"
                  />

                  <text
                    x={blobGeom.cx}
                    y={blobGeom.cy - 4}
                    textAnchor="middle"
                    fontSize={12.5}
                    fontWeight={700}
                    fill="#18202c"
                    paintOrder="stroke"
                    stroke="rgba(255, 255, 255, 0.82)"
                    strokeWidth={3.5}
                    strokeLinejoin="round"
                  >
                    {blob.classCount.toLocaleString()} smaller{' '}
                    {blob.classCount === 1 ? 'class' : 'classes'}
                  </text>
                  <text
                    x={blobGeom.cx}
                    y={blobGeom.cy + 14}
                    textAnchor="middle"
                    fontSize={10}
                    fontWeight={500}
                    fill="#334155"
                    paintOrder="stroke"
                    stroke="rgba(255, 255, 255, 0.82)"
                    strokeWidth={3}
                    strokeLinejoin="round"
                  >
                    {blob.totalPresentations.toLocaleString()} presentations · {blobSizeLabel}
                    {showEdges && blob.internalPairCount > 0
                      ? ` · ${blob.internalPairCount.toLocaleString()} internal open`
                      : ''}
                  </text>
                </g>
              )}

              {/* Individual single-class bubbles + 1A Soft Point-Cloud twin-cliques (k >= 4) */}
              {layout.placed.map(({ item, x, y }) => {
                const isHovered = hoveredKey === item.key;
                const isConnectedToHoveredEdge =
                  hoveredEdge !== null &&
                  (hoveredEdge.sourceBubbleKey === item.key ||
                    hoveredEdge.targetBubbleKey === item.key);

                if (item.kind === 'single') {
                  const st = getClassStatusForProperty(item.cls, activeProperty);
                  const { scheme: colors } = getColorSchemeForStatus(st);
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
                      onClick={() => {
                        if (suppressClickRef.current) return;
                        navigateTo(buildClassHref(item.cls.standardRepresentativeId));
                      }}
                    >
                      <circle
                        r={isHovered || isConnectedToHoveredEdge ? r + 2 : r}
                        fill={colors.fill}
                        stroke={isConnectedToHoveredEdge ? '#6d28d9' : colors.stroke}
                        strokeWidth={isHovered || isConnectedToHoveredEdge ? 2.5 : 1.5}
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
                          fontSize={Math.min(10.5, r * 0.64)}
                          fontWeight={700}
                          fill={colors.text}
                        >
                          {item.cls.sampleCount}
                        </text>
                      )}
                    </g>
                  );
                }

                // 1A · Soft Point-Cloud (Radial Fade) Twin-Clique node (k >= 4)
                const st = getClassStatusForProperty(
                  item.representativeClass,
                  activeProperty
                );
                const { scheme: colors, gradKey } = getColorSchemeForStatus(st);
                const gradUrl =
                  gradKey === 'true'
                    ? `url(#${gradTrueId})`
                    : gradKey === 'false'
                      ? `url(#${gradFalseId})`
                      : `url(#${gradUnknownId})`;

                const r = item.radius;
                const isExpanded = expandedCliqueKey === item.key;
                const isActive = isHovered || isExpanded || isConnectedToHoveredEdge;
                const showSub = r >= 27;
                const clearR = showSub ? r * 0.54 : r * 0.52;
                const dots = buildPointCloudDots(r, clearR, item.classCount);

                return (
                  <g
                    key={item.key}
                    className="bubble-node bubble-node-clique"
                    transform={`translate(${x}, ${y})`}
                    onMouseEnter={() => setHoveredKey(item.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    onClick={() => {
                      if (suppressClickRef.current) return;
                      setBlobExpanded(false);
                      setExpandedEdgeKey(null);
                      setExpandedCliqueKey((prev) =>
                        prev === item.key ? null : item.key
                      );
                    }}
                  >
                    <circle
                      r={isActive ? r + 2 : r}
                      fill={colors.fill}
                      fillOpacity={0.62}
                      stroke={isConnectedToHoveredEdge ? '#6d28d9' : colors.stroke}
                      strokeWidth={isActive ? 2.4 : 1.5}
                      strokeDasharray="4 3"
                    />
                    {dots.map((d, idx) => (
                      <circle
                        key={idx}
                        cx={d.x}
                        cy={d.y}
                        r={d.dotR}
                        fill={colors.dot}
                        opacity={d.opacity}
                      />
                    ))}
                    <circle r={clearR + 4.5} fill={gradUrl} />
                    {showSub ? (
                      <>
                        <text
                          y={-2}
                          textAnchor="middle"
                          fontSize={Math.min(13, r * 0.4)}
                          fontWeight={700}
                          fill={colors.text}
                        >
                          {item.classCount.toLocaleString()}×
                        </text>
                        <text
                          y={10.5}
                          textAnchor="middle"
                          fontSize={Math.min(9.5, r * 0.28)}
                          fill={colors.text}
                          opacity={0.82}
                        >
                          clique
                        </text>
                      </>
                    ) : (
                      <text
                        dy="0.35em"
                        textAnchor="middle"
                        fontSize={Math.min(11.5, r * 0.56)}
                        fontWeight={700}
                        fill={colors.text}
                      >
                        {item.classCount.toLocaleString()}×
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
              <strong>{hoveredEdge.pairCount.toLocaleString()} potentially isomorphic</strong>{' '}
              {hoveredEdge.pairCount === 1 ? 'pair' : 'pairs'} along this link — click
              edge to inspect and open in Verify &amp; Link.
            </span>
          )
        ) : hoveredNode ? (
          hoveredNode.kind === 'single' ? (
            <span>
              Class <strong>{hoveredNode.cls.standardRepresentativeId}</strong> (
              <span className="math-expr" style={{ fontSize: '0.84rem' }}>
                {formatRep(hoveredNode.cls.standardRepresentativeId)}
              </span>
              ) · <strong>{hoveredNode.cls.sampleCount}</strong>{' '}
              {hoveredNode.cls.sampleCount === 1 ? 'presentation' : 'presentations'} in sample ·{' '}
              G/[G,G] = <code>{hoveredNode.cls.abelianization}</code> ·{' '}
              <strong>{describeClassInvariant(hoveredNode.cls)}</strong> (click to open class page)
            </span>
          ) : (
            <span>
              <strong>Twin-clique:</strong>{' '}
              <strong>{hoveredNode.classCount.toLocaleString()}</strong> mutually compatible classes
              with identical proven invariants ({hoveredNode.totalPresentations.toLocaleString()}{' '}
              presentations · {hoveredNode.internalPairCount.toLocaleString()} internal open{' '}
              {hoveredNode.internalPairCount === 1 ? 'pair' : 'pairs'} · G/[G,G] ={' '}
              <code>{hoveredNode.abelianization}</code> ·{' '}
              <strong>{describeClassInvariant(hoveredNode.representativeClass)}</strong>). Click to inspect.
            </span>
          )
        ) : isBlobHovered && blob ? (
          <span>
            <strong>Smaller classes blob:</strong> aggregates{' '}
            <strong>{blob.classCount.toLocaleString()}</strong> remaining classes ({blobSizeLabel},{' '}
            {blob.totalPresentations.toLocaleString()} total presentations) ·{' '}
            {describeBlobInvariantBreakdown()}
            {blob.internalPairCount > 0
              ? ` · ${blob.internalPairCount.toLocaleString()} internal open pairs`
              : ''}
            . Click to browse{!isFullscreen ? ' or open Fullscreen to show more nodes' : ''}.
          </span>
        ) : (
          <span>
            Showing {visibleNodes.length.toLocaleString()}{' '}
            {visibleNodes.length === 1 ? 'node' : 'nodes'}
            {cliqueCount > 0
              ? ` (${cliqueCount.toLocaleString()} twin-${cliqueCount === 1 ? 'clique' : 'cliques'})`
              : ''}
            {blob
              ? ` plus ${blob.classCount.toLocaleString()} smaller classes in the blob`
              : ''}
            .
            {isFullscreen
              ? ' Scroll to zoom, drag to pan, double-click to reset, Esc to exit.'
              : showEdges && effectiveTotalPairs > 0
                ? ` ${effectiveTotalPairs.toLocaleString()} open ${
                    effectiveTotalPairs === 1 ? 'pair' : 'pairs'
                  }${edgesTruncated ? ` (showing top ${MAX_RENDERED_BUBBLE_EDGES} links)` : ''}. Click any node or edge to inspect.`
                : ' Click any bubble to inspect.'}
          </span>
        )}
      </div>

      {expandedEdge && (
        <div className="bubble-edge-drawer">
          <div className="flex-between" style={{ marginBottom: '0.5rem' }}>
            <strong>
              {expandedEdge.pairCount.toLocaleString()} potentially isomorphic{' '}
              {expandedEdge.pairCount === 1 ? 'pair' : 'pairs'} along this link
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
            {expandedEdge.pairCount > expandedEdge.pairs.length && (
              <span className="muted" style={{ fontSize: '0.8rem', alignSelf: 'center' }}>
                +{(expandedEdge.pairCount - expandedEdge.pairs.length).toLocaleString()} more
              </span>
            )}
          </div>
        </div>
      )}

      {expandedClique && (
        <div className="bubble-group-drawer">
          <div className="flex-between" style={{ marginBottom: '0.5rem' }}>
            <strong>
              Twin-clique: {expandedClique.classCount.toLocaleString()} classes (
              {expandedClique.totalPresentations.toLocaleString()} presentations · G/[G,G] ={' '}
              <code>{expandedClique.abelianization}</code> ·{' '}
              {describeClassInvariant(expandedClique.representativeClass)})
            </strong>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setExpandedCliqueKey(null)}
            >
              Close
            </button>
          </div>
          <div className="chips" style={{ marginTop: 0 }}>
            {expandedClique.classes.slice(0, 48).map((cls) => (
              <a
                key={cls.componentId}
                href={buildClassHref(cls.standardRepresentativeId)}
                className="chip"
                title={`size ${cls.sampleCount} · open class page`}
              >
                {cls.standardRepresentativeId}
                {cls.sampleCount > 1 ? ` (${cls.sampleCount})` : ''}
              </a>
            ))}
            {expandedClique.classes.length > 48 && (
              <span className="muted" style={{ fontSize: '0.8rem', alignSelf: 'center' }}>
                +{(expandedClique.classes.length - 48).toLocaleString()} more
              </span>
            )}
          </div>

          {expandedCliquePairs.length > 0 && (
            <div style={{ marginTop: '0.65rem', paddingTop: '0.55rem', borderTop: '1px solid var(--border)' }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem', color: '#5b21b6' }}>
                Internal potentially isomorphic pairs ({expandedClique.internalPairCount.toLocaleString()} total — click to open in Verify &amp; Link):
              </div>
              <div className="chips" style={{ marginTop: 0 }}>
                {expandedCliquePairs.map((p) => (
                  <a
                    key={`${p.sourceComponentId}||${p.targetComponentId}`}
                    href={buildConnectHref(p.sourceRepId, p.targetRepId)}
                    className="chip"
                    title={`Open in Verify & Link (G/[G,G] = ${p.abelianization})`}
                  >
                    {p.sourceRepId} ?≅ {p.targetRepId}
                  </a>
                ))}
                {expandedClique.internalPairCount > expandedCliquePairs.length && (
                  <span className="muted" style={{ fontSize: '0.8rem', alignSelf: 'center' }}>
                    +{(expandedClique.internalPairCount - expandedCliquePairs.length).toLocaleString()} more
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {blobExpanded && blob && (
        <div className="bubble-group-drawer">
          <div className="flex-between" style={{ marginBottom: '0.5rem' }}>
            <strong>
              {blob.classCount.toLocaleString()} smaller classes ({blobSizeLabel} ·{' '}
              {blob.totalPresentations.toLocaleString()} presentations ·{' '}
              {describeBlobInvariantBreakdown()})
            </strong>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setBlobExpanded(false)}
            >
              Close
            </button>
          </div>
          <div className="chips" style={{ marginTop: 0 }}>
            {blob.classes.slice(0, 48).map((cls) => (
              <a
                key={cls.componentId}
                href={buildClassHref(cls.standardRepresentativeId)}
                className="chip"
                title={`size ${cls.sampleCount} · G/[G,G] = ${cls.abelianization} · ${describeClassInvariant(cls)}`}
              >
                {cls.standardRepresentativeId}
                {blob.minClassSize !== blob.maxClassSize ? ` (${cls.sampleCount})` : ''}
              </a>
            ))}
            {blob.classes.length > 48 && (
              <span className="muted" style={{ fontSize: '0.8rem', alignSelf: 'center' }}>
                +{(blob.classes.length - 48).toLocaleString()} more
              </span>
            )}
          </div>

          {blob.sampleInternalPairs.length > 0 && (
            <div style={{ marginTop: '0.65rem', paddingTop: '0.55rem', borderTop: '1px solid var(--border)' }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem', color: '#5b21b6' }}>
                Internal potentially isomorphic pairs ({blob.internalPairCount.toLocaleString()}):
              </div>
              <div className="chips" style={{ marginTop: 0 }}>
                {blob.sampleInternalPairs.slice(0, 20).map((p) => (
                  <a
                    key={`${p.sourceComponentId}||${p.targetComponentId}`}
                    href={buildConnectHref(p.sourceRepId, p.targetRepId)}
                    className="chip"
                    title={`Open in Verify & Link (G/[G,G] = ${p.abelianization})`}
                  >
                    {p.sourceRepId} ?≅ {p.targetRepId}
                  </a>
                ))}
                {blob.internalPairCount > blob.sampleInternalPairs.length && (
                  <span className="muted" style={{ fontSize: '0.8rem', alignSelf: 'center' }}>
                    +{(blob.internalPairCount - blob.sampleInternalPairs.length).toLocaleString()} more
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
