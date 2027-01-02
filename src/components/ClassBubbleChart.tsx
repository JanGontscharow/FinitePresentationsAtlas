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

export type GraphBubbleItem =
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

export interface PlacedBubble {
  item: GraphBubbleItem;
  x: number;
  y: number;
}

export interface RawBubbleEdge {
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
  cx2?: number;
  cy2?: number;
  labelX: number;
  labelY: number;
}

export interface BlobGeometry {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

export interface LayoutSeparator {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export type BubbleZoneId = 'tail' | 'connected' | 'cliques' | 'isolated';

export interface ZoneCellBounds {
  id: BubbleZoneId;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type BubbleLayoutArrangement = 'strip' | 'grid';

export interface ZoneBox {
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

export function packCirclesFast(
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

  // Cycle orientation: a -> b -> c -> a so that for every directed edge (u -> v),
  // placeTangent(u, v, newNode) places newNode strictly OUTSIDE the front chain.
  a.next = b;
  b.prev = a;
  b.next = c;
  c.prev = b;
  c.next = a;
  a.prev = c;

  for (let i = 3; i < n; i++) {
    c = nodes[i];
    let guard = 0;

    while (guard++ < n * 4 + 16) {
      placeTangent(a, b, c);

      let hit = false;
      if (b.next !== a) {
        let j = b.next;
        let k = a.prev;
        let sj = b.er;
        let sk = a.er;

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
      }

      if (!hit) {
        c.prev = a;
        c.next = b;
        a.next = c;
        b.prev = c;

        // Pick the front-chain edge closest to the origin for compact circular packing
        let best = a;
        let bestScore = packScore(a);
        for (let u = a.next; u !== a; u = u.next) {
          const sc = packScore(u);
          if (sc < bestScore) {
            bestScore = sc;
            best = u;
          }
        }
        a = best;
        b = a.next;
        break;
      }
    }
  }

  // Deterministic zero-overlap safety pass (no-op when front-chain pack is already exact)
  for (let pass = 0; pass < 48; pass++) {
    let moved = false;
    for (let i = 0; i < n; i++) {
      const ni = nodes[i];
      for (let j = i + 1; j < n; j++) {
        const nj = nodes[j];
        let dx = nj.x - ni.x;
        let dy = nj.y - ni.y;
        const minDist = ni.er + nj.er;
        const d2 = dx * dx + dy * dy;
        if (d2 < (minDist - 1e-4) * (minDist - 1e-4)) {
          let dist = Math.sqrt(d2);
          if (dist < 1e-6) {
            const angle = ((i * 7 + j * 13) % 16) * (Math.PI / 8);
            dx = Math.cos(angle);
            dy = Math.sin(angle);
            dist = 1;
          }
          const shift = (minDist - dist) * 0.52;
          const ux = dx / dist;
          const uy = dy / dist;
          ni.x -= ux * shift;
          ni.y -= uy * shift;
          nj.x += ux * shift;
          nj.y += uy * shift;
          moved = true;
        }
      }
    }
    if (!moved) break;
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
    const leftNode = linkedToBlob.has(b.key) && !linkedToBlob.has(a.key) ? b : a;
    const rightNode = leftNode === a ? b : a;
    const sep = leftNode.radius + rightNode.radius + 40;
    const placed: PlacedBubble[] = [
      { item: leftNode, x: -sep / 2, y: 0 },
      { item: rightNode, x: sep / 2, y: 0 },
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
        fx[i] -= 2.2;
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

function layoutConnectedComponentsZone(
  connectedItems: readonly GraphBubbleItem[],
  nodeAdj: ReadonlyMap<string, ReadonlySet<string>>,
  linkedToBlob: ReadonlySet<string>,
  targetHeight: number
): ZoneBox {
  if (connectedItems.length === 0) {
    return { placed: [], minX: 0, maxX: 0, minY: 0, maxY: 0 };
  }

  const byKey = new Map<string, GraphBubbleItem>();
  for (const item of connectedItems) byKey.set(item.key, item);

  const visited = new Set<string>();
  const multiComponents: Array<{ comp: GraphBubbleItem[]; hasBlobLink: boolean }> = [];
  const blobOnlyItems: GraphBubbleItem[] = [];

  for (const start of connectedItems) {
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
      blobOnlyItems.push(comp[0]);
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
      const hasBlobLink = comp.some((it) => linkedToBlob.has(it.key));
      multiComponents.push({ comp, hasBlobLink });
    }
  }

  const placed: PlacedBubble[] = [];
  let cursorX = 0;

  // 1) Nodes linked only to the overflow blob: tidy vertical column(s) on the left, facing the blob
  if (blobOnlyItems.length > 0) {
    blobOnlyItems.sort(
      (a, b) => b.radius - a.radius || (a.key < b.key ? -1 : 1)
    );
    const vGap = 28;
    const hGap = 32;
    const maxColH = Math.max(targetHeight, 240);

    const cols: Array<{ items: GraphBubbleItem[]; width: number; height: number }> = [];
    let curCol: { items: GraphBubbleItem[]; width: number; height: number } = {
      items: [],
      width: 0,
      height: 0,
    };

    for (const item of blobOnlyItems) {
      const d = item.radius * 2;
      const projectedH = curCol.items.length === 0 ? d : curCol.height + vGap + d;
      if (curCol.items.length > 0 && projectedH > maxColH) {
        cols.push(curCol);
        curCol = { items: [item], width: d, height: d };
      } else {
        curCol.items.push(item);
        curCol.width = Math.max(curCol.width, d);
        curCol.height = projectedH;
      }
    }
    if (curCol.items.length > 0) cols.push(curCol);

    for (let cIdx = 0; cIdx < cols.length; cIdx++) {
      const col = cols[cIdx];
      // Stagger alternate columns vertically by half a row so edges from column 2+
      // thread cleanly through the gaps between column 1 bubbles toward the left blob.
      const staggerY =
        cols.length > 1 && cIdx % 2 === 1
          ? Math.min(48, (col.items[0]?.radius ?? 24) + vGap * 0.5)
          : 0;
      let cursorY = -col.height / 2 + staggerY * 0.5;
      const colCenterX = cursorX + col.width / 2;
      for (const item of col.items) {
        placed.push({
          item,
          x: colCenterX,
          y: cursorY + item.radius,
        });
        cursorY += item.radius * 2 + vGap;
      }
      cursorX += col.width + (cIdx < cols.length - 1 ? hGap : 0);
    }

    if (multiComponents.length > 0) {
      cursorX += 42;
    }
  }

  // 2) Multi-node connected components (including expanded pairs k=2 and triples k=3),
  //    packed into balanced vertical columns harmonized with targetHeight;
  //    components with blob links go in the leftmost column(s) facing the blob.
  if (multiComponents.length > 0) {
    const compBoxes = multiComponents
      .map(({ comp, hasBlobLink }) => {
        const box = layoutConnectedComponent(comp, nodeAdj, linkedToBlob);
        return {
          box,
          hasBlobLink,
          width: box.maxX - box.minX,
          height: box.maxY - box.minY,
          count: comp.length,
        };
      })
      .sort((a, b) => {
        if (a.hasBlobLink !== b.hasBlobLink) return a.hasBlobLink ? -1 : 1;
        if (a.count !== b.count) return b.count - a.count;
        return b.width * b.height - a.width * a.height;
      });

    const compGap = 30;
    let maxCompH = 0;
    let totalArea = 0;
    for (const cb of compBoxes) {
      maxCompH = Math.max(maxCompH, cb.height);
      totalArea += (cb.width + compGap) * (cb.height + compGap);
    }

    // Aim for slightly tall-to-square columns so all 4 horizontal zones together match ~1.8-2.3 landscape screens
    const squareSide = Math.sqrt(totalArea);
    const targetColH = Math.max(
      maxCompH,
      targetHeight * 1.05,
      squareSide * 1.28
    );

    interface ColBucket {
      items: typeof compBoxes;
      width: number;
      height: number;
    }
    const cols: ColBucket[] = [];
    let currentCol: ColBucket = { items: [], width: 0, height: 0 };

    for (const cb of compBoxes) {
      const projectedH =
        currentCol.items.length === 0
          ? cb.height
          : currentCol.height + compGap + cb.height;
      if (currentCol.items.length > 0 && projectedH > targetColH) {
        cols.push(currentCol);
        currentCol = { items: [cb], width: cb.width, height: cb.height };
      } else {
        currentCol.items.push(cb);
        currentCol.height = projectedH;
        currentCol.width = Math.max(currentCol.width, cb.width);
      }
    }
    if (currentCol.items.length > 0) cols.push(currentCol);

    for (const col of cols) {
      let cursorY = -col.height / 2;
      for (const cb of col.items) {
        const offsetX = cursorX + (col.width - cb.width) / 2 - cb.box.minX;
        const offsetY = cursorY - cb.box.minY;
        for (const p of cb.box.placed) {
          placed.push({ item: p.item, x: p.x + offsetX, y: p.y + offsetY });
        }
        cursorY += cb.height + compGap;
      }
      cursorX += col.width + compGap;
    }
  }

  return { placed, ...computeBounds(placed) };
}

interface LocalZoneLayout {
  id: BubbleZoneId;
  placed: PlacedBubble[];
  blobGeom: BlobGeometry | null;
  w: number;
  h: number;
}

function centerZoneBox(
  id: BubbleZoneId,
  box: ZoneBox,
  blobGeom: BlobGeometry | null = null
): LocalZoneLayout | null {
  if (box.placed.length === 0 && !blobGeom) return null;

  let minX = box.placed.length > 0 ? box.minX : Infinity;
  let maxX = box.placed.length > 0 ? box.maxX : -Infinity;
  let minY = box.placed.length > 0 ? box.minY : Infinity;
  let maxY = box.placed.length > 0 ? box.maxY : -Infinity;

  if (blobGeom) {
    minX = Math.min(minX, blobGeom.cx - blobGeom.rx);
    maxX = Math.max(maxX, blobGeom.cx + blobGeom.rx);
    minY = Math.min(minY, blobGeom.cy - blobGeom.ry);
    maxY = Math.max(maxY, blobGeom.cy + blobGeom.ry);
  }

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  return {
    id,
    placed: box.placed.map((p) => ({ item: p.item, x: p.x - cx, y: p.y - cy })),
    blobGeom: blobGeom
      ? { ...blobGeom, cx: blobGeom.cx - cx, cy: blobGeom.cy - cy }
      : null,
    w: Math.max(0, maxX - minX),
    h: Math.max(0, maxY - minY),
  };
}

export function layoutBubblesWithBlob(
  nodes: readonly GraphBubbleItem[],
  rawEdges: readonly RawBubbleEdge[],
  hasBlob: boolean,
  targetAspect = 2.0
): {
  placed: PlacedBubble[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  blobGeom: BlobGeometry | null;
  separators: LayoutSeparator[];
  zoneCells: ZoneCellBounds[];
  nodeZoneMap: Map<string, BubbleZoneId>;
  arrangement: BubbleLayoutArrangement;
} {
  if (nodes.length === 0) {
    const blobGeom = hasBlob ? { cx: 0, cy: 0, rx: 94, ry: 76 } : null;
    return {
      placed: [],
      minX: -120,
      maxX: 120,
      minY: -96,
      maxY: 96,
      blobGeom,
      separators: [],
      zoneCells: blobGeom
        ? [{ id: 'tail', x: -120, y: -96, w: 240, h: 192 }]
        : [],
      nodeZoneMap: new Map(),
      arrangement: 'strip',
    };
  }

  const nodeAdj = new Map<string, Set<string>>();
  const linkedToBlob = new Set<string>();
  const byKey = new Map<string, GraphBubbleItem>();
  for (const item of nodes) byKey.set(item.key, item);

  for (const edge of rawEdges) {
    if (edge.sourceBubbleKey === BLOB_KEY && edge.targetBubbleKey !== BLOB_KEY) {
      linkedToBlob.add(edge.targetBubbleKey);
    } else if (edge.targetBubbleKey === BLOB_KEY && edge.sourceBubbleKey !== BLOB_KEY) {
      linkedToBlob.add(edge.sourceBubbleKey);
    } else if (edge.sourceBubbleKey !== BLOB_KEY && edge.targetBubbleKey !== BLOB_KEY) {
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

  // Strictly disjoint 4-zone structural partition:
  // 1. tail:      overflow mist + every component/bubble connected to it
  // 2. connected: multi-node connected components with no edge to the overflow mist
  // 3. cliques:   self-contained twin-cliques (k >= 4) with no external edges
  // 4. isolated:  single classes with no edges in the search window
  const tailConnectedItems: GraphBubbleItem[] = [];
  const pureConnectedItems: GraphBubbleItem[] = [];
  const selfContainedCliques: GraphBubbleItem[] = [];
  const isolatedSingles: GraphBubbleItem[] = [];
  const nodeZoneMap = new Map<string, BubbleZoneId>();

  const visited = new Set<string>();
  for (const start of nodes) {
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

    const touchesBlob = hasBlob && comp.some((it) => linkedToBlob.has(it.key));
    if (touchesBlob) {
      for (const it of comp) {
        tailConnectedItems.push(it);
        nodeZoneMap.set(it.key, 'tail');
      }
    } else if (comp.length >= 2) {
      for (const it of comp) {
        pureConnectedItems.push(it);
        nodeZoneMap.set(it.key, 'connected');
      }
    } else if (comp[0].kind === 'clique') {
      selfContainedCliques.push(comp[0]);
      nodeZoneMap.set(comp[0].key, 'cliques');
    } else {
      isolatedSingles.push(comp[0]);
      nodeZoneMap.set(comp[0].key, 'isolated');
    }
  }

  // Lay out each non-empty zone in 1:1 shared world coordinate units
  const cliqueZone = packCirclesFast(selfContainedCliques, 14);
  const isolatedZone = packCirclesFast(isolatedSingles, 12);

  const cliqueH = cliqueZone.placed.length > 0 ? cliqueZone.maxY - cliqueZone.minY : 0;
  const isolatedH = isolatedZone.placed.length > 0 ? isolatedZone.maxY - isolatedZone.minY : 0;
  const refHeight = Math.max(cliqueH, isolatedH, 220);

  const tailNodesBox = layoutConnectedComponentsZone(
    tailConnectedItems,
    nodeAdj,
    linkedToBlob,
    refHeight
  );

  let localTailBlob: BlobGeometry | null = null;
  if (hasBlob) {
    if (tailNodesBox.placed.length === 0) {
      localTailBlob = { cx: 0, cy: 0, rx: 94, ry: 82 };
    } else {
      const contentH = Math.max(160, tailNodesBox.maxY - tailNodesBox.minY);
      const rx = 94;
      const ry = Math.max(76, Math.min(320, contentH * 0.4));
      const blobGap = 54;
      const blobCx = tailNodesBox.minX - blobGap - rx;
      let blobCy = (tailNodesBox.minY + tailNodesBox.maxY) / 2;

      let sumY = 0;
      let cnt = 0;
      for (const p of tailNodesBox.placed) {
        if (linkedToBlob.has(p.item.key)) {
          sumY += p.y;
          cnt++;
        }
      }
      if (cnt > 0) {
        const avgY = sumY / cnt;
        const centerY = (tailNodesBox.minY + tailNodesBox.maxY) / 2;
        const blendedY = avgY * 0.6 + centerY * 0.4;
        const clampMinY = tailNodesBox.minY + ry * 0.6;
        const clampMaxY = tailNodesBox.maxY - ry * 0.6;
        blobCy =
          clampMinY <= clampMaxY
            ? Math.max(clampMinY, Math.min(clampMaxY, blendedY))
            : centerY;
      }
      localTailBlob = { cx: blobCx, cy: blobCy, rx, ry };
    }
  }

  const pureConnectedBox = layoutConnectedComponentsZone(
    pureConnectedItems,
    nodeAdj,
    new Set<string>(),
    refHeight
  );

  const activeZones = [
    centerZoneBox('tail', tailNodesBox, localTailBlob),
    centerZoneBox('connected', pureConnectedBox, null),
    centerZoneBox('cliques', cliqueZone, null),
    centerZoneBox('isolated', isolatedZone, null),
  ].filter((z): z is LocalZoneLayout => z !== null);

  const padX = 34;
  const padY = 28;
  const minCellW = 140;
  const safeAspect = Number.isFinite(targetAspect) && targetAspect > 0.2 ? targetAspect : 2.0;

  interface CandidatePlan {
    arrangement: BubbleLayoutArrangement;
    totalW: number;
    totalH: number;
    cells: Array<{ zone: LocalZoneLayout; x: number; y: number; w: number; h: number }>;
    separators: LayoutSeparator[];
  }

  // Candidate 1: Horizontal strip (k x 1) — all active zones side-by-side in proportional columns
  const stripH = Math.max(160, ...activeZones.map((z) => z.h)) + padY * 2;
  const stripCells: CandidatePlan['cells'] = [];
  const stripSeps: LayoutSeparator[] = [];
  let stripCurX = 0;
  const stripInsetV = Math.min(36, stripH * 0.08);
  for (let i = 0; i < activeZones.length; i++) {
    const z = activeZones[i];
    const cw = Math.max(minCellW, z.w + padX * 2);
    stripCells.push({ zone: z, x: stripCurX, y: 0, w: cw, h: stripH });
    stripCurX += cw;
    if (i < activeZones.length - 1) {
      stripSeps.push({
        x1: stripCurX,
        y1: stripInsetV,
        x2: stripCurX,
        y2: stripH - stripInsetV,
      });
    }
  }
  const stripPlan: CandidatePlan = {
    arrangement: 'strip',
    totalW: stripCurX,
    totalH: stripH,
    cells: stripCells,
    separators: stripSeps,
  };

  // Candidate 2: Adaptive 2-row grid (for 3 or 4 active zones)
  let gridPlan: CandidatePlan | null = null;
  if (activeZones.length === 4) {
    const [z0, z1, z2, z3] = activeZones;
    const leftW = Math.max(minCellW, z0.w + padX * 2, z2.w + padX * 2);
    const rightW = Math.max(minCellW, z1.w + padX * 2, z3.w + padX * 2);
    const topH = Math.max(140, z0.h, z1.h) + padY * 2;
    const botH = Math.max(140, z2.h, z3.h) + padY * 2;
    const totalW = leftW + rightW;
    const totalH = topH + botH;
    const insetV = Math.min(36, totalH * 0.08);
    const insetH = Math.min(36, totalW * 0.04);

    gridPlan = {
      arrangement: 'grid',
      totalW,
      totalH,
      cells: [
        { zone: z0, x: 0, y: 0, w: leftW, h: topH },
        { zone: z1, x: leftW, y: 0, w: rightW, h: topH },
        { zone: z2, x: 0, y: topH, w: leftW, h: botH },
        { zone: z3, x: leftW, y: topH, w: rightW, h: botH },
      ],
      separators: [
        { x1: leftW, y1: insetV, x2: leftW, y2: totalH - insetV },
        { x1: insetH, y1: topH, x2: totalW - insetH, y2: topH },
      ],
    };
  } else if (activeZones.length === 3) {
    const [z0, z1, z2] = activeZones;
    let c0W = Math.max(minCellW, z0.w + padX * 2);
    let c1W = Math.max(minCellW, z1.w + padX * 2);
    const row1W = c0W + c1W;
    const row2W = Math.max(minCellW, z2.w + padX * 2);
    const totalW = Math.max(row1W, row2W);
    if (totalW > row1W) {
      const extra = totalW - row1W;
      const ratio0 = c0W / row1W;
      c0W += extra * ratio0;
      c1W += extra * (1 - ratio0);
    }
    const topH = Math.max(140, z0.h, z1.h) + padY * 2;
    const botH = Math.max(140, z2.h) + padY * 2;
    const totalH = topH + botH;
    const insetV = Math.min(32, topH * 0.08);
    const insetH = Math.min(36, totalW * 0.04);

    gridPlan = {
      arrangement: 'grid',
      totalW,
      totalH,
      cells: [
        { zone: z0, x: 0, y: 0, w: c0W, h: topH },
        { zone: z1, x: c0W, y: 0, w: c1W, h: topH },
        { zone: z2, x: 0, y: topH, w: totalW, h: botH },
      ],
      separators: [
        { x1: c0W, y1: insetV, x2: c0W, y2: topH - insetV },
        { x1: insetH, y1: topH, x2: totalW - insetH, y2: topH },
      ],
    };
  }

  // Pick whichever arrangement maximizes readable bubble scale inside the container aspect ratio
  const stripScale = Math.min(safeAspect / stripPlan.totalW, 1 / stripPlan.totalH);
  const gridScale = gridPlan
    ? Math.min(safeAspect / gridPlan.totalW, 1 / gridPlan.totalH)
    : -1;
  const chosen = gridPlan && gridScale > stripScale * 1.02 ? gridPlan : stripPlan;

  const combined: PlacedBubble[] = [];
  let finalBlobGeom: BlobGeometry | null = null;
  const zoneCells: ZoneCellBounds[] = [];

  for (const cell of chosen.cells) {
    const cx = cell.x + cell.w / 2;
    const cy = cell.y + cell.h / 2;
    zoneCells.push({ id: cell.zone.id, x: cell.x, y: cell.y, w: cell.w, h: cell.h });
    for (const p of cell.zone.placed) {
      combined.push({ item: p.item, x: p.x + cx, y: p.y + cy });
    }
    if (cell.zone.blobGeom) {
      finalBlobGeom = {
        ...cell.zone.blobGeom,
        cx: cell.zone.blobGeom.cx + cx,
        cy: cell.zone.blobGeom.cy + cy,
      };
    }
  }

  return {
    placed: combined,
    minX: 0,
    maxX: chosen.totalW,
    minY: 0,
    maxY: chosen.totalH,
    blobGeom: finalBlobGeom,
    separators: chosen.separators,
    zoneCells,
    nodeZoneMap,
    arrangement: chosen.arrangement,
  };
}

/**
 * Generates hairline rounded corner brackets (Option A) framing the borderless mist.
 */
function buildMistCornerPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  arm: number,
  cornerR: number
): string {
  const a = Math.min(arm, (x2 - x1) * 0.35, (y2 - y1) * 0.35);
  const r = Math.min(cornerR, a * 0.5);
  return [
    `M ${x1} ${y1 + a} L ${x1} ${y1 + r} Q ${x1} ${y1} ${x1 + r} ${y1} L ${x1 + a} ${y1}`,
    `M ${x2 - a} ${y1} L ${x2 - r} ${y1} Q ${x2} ${y1} ${x2} ${y1 + r} L ${x2} ${y1 + a}`,
    `M ${x1} ${y2 - a} L ${x1} ${y2 - r} Q ${x1} ${y2} ${x1 + r} ${y2} L ${x1 + a} ${y2}`,
    `M ${x2 - a} ${y2} L ${x2 - r} ${y2} Q ${x2} ${y2} ${x2} ${y2 - r} L ${x2} ${y2 - a}`,
  ].join(' ');
}

/**
 * Deterministic Mulberry32 PRNG so the organic point cloud stays stable across renders.
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Natural organic scatter point cloud inside the overflow mist:
 * 80% seeded dart-throwing (soft 7.4px buffer for genuine randomness without overlap)
 * + 20% Mitchell best-candidate gap-fill to eliminate empty bald spots without introducing regularity.
 */
function buildMistPointCloudDots(
  cx: number,
  cy: number,
  rx: number,
  ry: number
): Array<{ x: number; y: number; relY: number; relX: number; dotR: number; opacity: number }> {
  const x0 = cx - rx;
  const y0 = cy - ry;
  const w = rx * 2;
  const h = ry * 2;
  const pad = 9;
  const usableW = Math.max(10, w - pad * 2);
  const usableH = Math.max(10, h - pad * 2);
  const area = usableW * usableH;

  // Keep a clean elliptical reading zone around the centered multi-line label
  const clearRx = Math.max(58, rx * 0.68);
  const clearRy = Math.max(38, Math.min(54, ry * 0.34));
  const insideClear = (px: number, py: number): boolean => {
    const dx = (px - cx) / clearRx;
    const dy = (py - cy) / clearRy;
    return dx * dx + dy * dy < 1;
  };

  const targetCount = Math.max(48, Math.min(360, Math.round(area / 235)));
  const randomQuota = Math.round(targetCount * 0.8);
  const minDist = 7.4;
  const minDist2 = minDist * minDist;
  const rand = mulberry32(479909);

  const rawPts: Array<{ x: number; y: number; r1: number; r2: number }> = [];

  const nearestDist2 = (px: number, py: number): number => {
    let best = Infinity;
    for (let i = 0; i < rawPts.length; i++) {
      const dx = px - rawPts[i].x;
      const dy = py - rawPts[i].y;
      const d2 = dx * dx + dy * dy;
      if (d2 < best) best = d2;
    }
    return best;
  };

  // Pass 1: organic seeded dart-throwing
  const maxAttempts = randomQuota * 20;
  for (let a = 0; a < maxAttempts && rawPts.length < randomQuota; a++) {
    const px = x0 + pad + rand() * usableW;
    const py = y0 + pad + rand() * usableH;
    if (insideClear(px, py)) continue;
    if (nearestDist2(px, py) >= minDist2) {
      rawPts.push({ x: px, y: py, r1: rand(), r2: rand() });
    }
  }

  // Pass 2: gentle Mitchell best-candidate fill to close accidental empty spots
  const fillCount = targetCount - rawPts.length;
  for (let f = 0; f < fillCount; f++) {
    let bestX = 0;
    let bestY = 0;
    let bestD2 = -1;
    for (let c = 0; c < 6; c++) {
      const px = x0 + pad + rand() * usableW;
      const py = y0 + pad + rand() * usableH;
      if (insideClear(px, py)) continue;
      const d2 = nearestDist2(px, py);
      if (d2 >= minDist2 && d2 > bestD2) {
        bestD2 = d2;
        bestX = px;
        bestY = py;
      }
    }
    if (bestD2 >= minDist2) {
      rawPts.push({ x: bestX, y: bestY, r1: rand(), r2: rand() });
    }
  }

  return rawPts.map((p) => ({
    x: p.x,
    y: p.y,
    relX: Math.max(0, Math.min(1, (p.x - x0) / Math.max(1, w))),
    relY: Math.max(0, Math.min(1, (p.y - y0) / Math.max(1, h))),
    dotR: 1.2 + p.r1 * 0.78,
    opacity: 0.36 + p.r2 * 0.3,
  }));
}

/**
 * Builds smooth gradient stops for the proportional green / red / gray mist fill,
 * omitting 0-count segments so proportions remain faithful.
 */
function buildMistGradientStops(
  trueFrac: number,
  falseFrac: number,
  unknownFrac: number
): Array<{ offset: string; color: string }> {
  const segs: Array<{ color: string; frac: number }> = [];
  if (trueFrac > 0.0001) segs.push({ color: GREEN_SCHEME.fill, frac: trueFrac });
  if (falseFrac > 0.0001) segs.push({ color: RED_SCHEME.fill, frac: falseFrac });
  if (unknownFrac > 0.0001) segs.push({ color: GRAY_SCHEME.fill, frac: unknownFrac });
  if (segs.length === 0) {
    return [
      { offset: '0%', color: GRAY_SCHEME.fill },
      { offset: '100%', color: GRAY_SCHEME.fill },
    ];
  }
  if (segs.length === 1) {
    return [
      { offset: '0%', color: segs[0].color },
      { offset: '100%', color: segs[0].color },
    ];
  }

  const stops: Array<{ offset: string; color: string }> = [
    { offset: '0%', color: segs[0].color },
  ];
  let cum = 0;
  for (let i = 0; i < segs.length - 1; i++) {
    cum += segs[i].frac * 100;
    const blend = Math.min(3.8, segs[i].frac * 45, segs[i + 1].frac * 45);
    stops.push({ offset: `${Math.max(0, cum - blend).toFixed(2)}%`, color: segs[i].color });
    stops.push({ offset: `${Math.min(100, cum + blend).toFixed(2)}%`, color: segs[i + 1].color });
  }
  stops.push({ offset: '100%', color: segs[segs.length - 1].color });
  return stops;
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
  const mistFillGradId = `bubble-mist-fill-${reactId}`;
  const mistVeilGradId = `bubble-mist-veil-${reactId}`;
  const mistMaskHGradId = `bubble-mist-mh-grad-${reactId}`;
  const mistMaskVGradId = `bubble-mist-mv-grad-${reactId}`;
  const mistMaskHId = `bubble-mist-mh-${reactId}`;
  const mistMaskVId = `bubble-mist-mv-${reactId}`;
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
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [containerAspect, setContainerAspect] = useState(2.0);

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
    const el = canvasRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      // Fullscreen canvas fills available viewport height; inline canvas budgets up to 460px height
      const budgetH = isFullscreen ? Math.max(240, rect.height) : 460;
      const raw = rect.width / budgetH;
      const quantized = Math.max(0.5, Math.min(4.0, Math.round(raw * 20) / 20));
      setContainerAspect((prev) => (Math.abs(prev - quantized) > 0.01 ? quantized : prev));
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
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

    // 6. Adaptive 1:1 proportional layout across the 4 disjoint zones (4x1 strip vs adaptive 2x2)
    const computedLayout = layoutBubblesWithBlob(
      shownNodes,
      visibleRawEdges,
      blobSummary !== null,
      containerAspect
    );
    const placedByKey = new Map<string, PlacedBubble>();
    for (const pb of computedLayout.placed) {
      placedByKey.set(pb.item.key, pb);
    }
    const zoneCellById = new Map<BubbleZoneId, ZoneCellBounds>();
    for (const cell of computedLayout.zoneCells) {
      zoneCellById.set(cell.id, cell);
    }

    const bg = computedLayout.blobGeom;

    type CurveCandidate = {
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      cx?: number;
      cy?: number;
      cx2?: number;
      cy2?: number;
    };

    const evalCurve = (c: CurveCandidate, t: number): { x: number; y: number } => {
      const u = 1 - t;
      if (c.cx !== undefined && c.cy !== undefined && c.cx2 !== undefined && c.cy2 !== undefined) {
        const u3 = u * u * u;
        const u2t3 = 3 * u * u * t;
        const ut23 = 3 * u * t * t;
        const t3 = t * t * t;
        return {
          x: u3 * c.x1 + u2t3 * c.cx + ut23 * c.cx2 + t3 * c.x2,
          y: u3 * c.y1 + u2t3 * c.cy + ut23 * c.cy2 + t3 * c.y2,
        };
      }
      if (c.cx !== undefined && c.cy !== undefined) {
        return {
          x: u * u * c.x1 + 2 * u * t * c.cx + t * t * c.x2,
          y: u * u * c.y1 + 2 * u * t * c.cy + t * t * c.y2,
        };
      }
      return {
        x: c.x1 + (c.x2 - c.x1) * t,
        y: c.y1 + (c.y2 - c.y1) * t,
      };
    };

    const scoreCurve = (
      cand: CurveCandidate,
      excludeA: string,
      excludeB: string | null,
      startR: number,
      endR: number,
      cellBounds: ZoneCellBounds | undefined
    ): number => {
      const samples = 28;
      let cost = 0;
      let prev = evalCurve(cand, 0);
      let length = 0;
      for (let s = 1; s <= samples; s++) {
        const t = s / samples;
        const pt = evalCurve(cand, t);
        length += Math.hypot(pt.x - prev.x, pt.y - prev.y);
        prev = pt;

        // Keep curves cleanly inside their own zone so edges never cross inset solid rules
        if (cellBounds) {
          const margin = 8;
          if (
            pt.x < cellBounds.x + margin ||
            pt.x > cellBounds.x + cellBounds.w - margin ||
            pt.y < cellBounds.y + margin ||
            pt.y > cellBounds.y + cellBounds.h - margin
          ) {
            cost += 2200;
          }
        }

        // Skip points strictly inside the source/target bubbles themselves
        if (Math.hypot(pt.x - cand.x1, pt.y - cand.y1) < startR + 1) continue;
        if (endR > 0 && Math.hypot(pt.x - cand.x2, pt.y - cand.y2) < endR + 1) continue;

        for (const other of computedLayout.placed) {
          if (other.item.key === excludeA || other.item.key === excludeB) continue;
          const clearance = Math.hypot(pt.x - other.x, pt.y - other.y) - (other.item.radius + 7);
          if (clearance < 0) {
            cost += 3000 + (-clearance) * 180;
          } else if (clearance < 10) {
            cost += (10 - clearance) * 3.5;
          }
        }
      }
      return cost + length * 0.08;
    };

    const blobRightAnchor = (targetY: number): { x: number; y: number } => {
      if (!bg) return { x: computedLayout.minX - 40, y: targetY };
      const padY = Math.min(24, bg.ry * 0.25);
      const clampedY = Math.max(bg.cy - bg.ry + padY, Math.min(bg.cy + bg.ry - padY, targetY));
      return { x: bg.cx + bg.rx - 8, y: clampedY };
    };

    const routeEdgeSmart = (
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      excludeA: string,
      excludeB: string | null,
      startR: number,
      endR: number,
      isBlobEdge: boolean,
      zoneId: BubbleZoneId | undefined
    ): CurveCandidate => {
      const cellBounds = zoneId ? zoneCellById.get(zoneId) : undefined;
      const straight: CurveCandidate = { x1, y1, x2, y2 };
      let best = straight;
      let bestScore = scoreCurve(straight, excludeA, excludeB, startR, endR, cellBounds);
      if (bestScore < 120) return straight;

      const candidates: CurveCandidate[] = [];

      const dx = x2 - x1;
      const dy = y2 - y1;
      const dist = Math.max(1, Math.hypot(dx, dy));
      const nx = -dy / dist;
      const ny = dx / dist;
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;

      for (const offset of [34, -34, 68, -68, 110, -110, 160, -160, 220, -220, 290, -290]) {
        candidates.push({
          x1,
          y1,
          x2,
          y2,
          cx: mx + nx * offset,
          cy: my + ny * offset,
        });
      }

      // Compute top/bottom clearance corridors around blocking bubbles inside the same zone
      const minSegX = Math.min(x1, x2) - 20;
      const maxSegX = Math.max(x1, x2) + 20;
      let corridorTop = Math.min(y1, y2);
      let corridorBot = Math.max(y1, y2);
      for (const other of computedLayout.placed) {
        if (other.item.key === excludeA || other.item.key === excludeB) continue;
        if (zoneId && computedLayout.nodeZoneMap.get(other.item.key) !== zoneId) continue;
        if (other.x + other.item.radius >= minSegX && other.x - other.item.radius <= maxSegX) {
          corridorTop = Math.min(corridorTop, other.y - other.item.radius);
          corridorBot = Math.max(corridorBot, other.y + other.item.radius);
        }
      }

      const zoneMinY = cellBounds ? cellBounds.y + 12 : computedLayout.minY - 22;
      const zoneMaxY = cellBounds ? cellBounds.y + cellBounds.h - 12 : computedLayout.maxY + 22;
      const spanTopYs = [
        Math.max(zoneMinY, corridorTop - 22),
        Math.max(zoneMinY, corridorTop - 54),
        zoneMinY,
      ];
      const spanBotYs = [
        Math.min(zoneMaxY, corridorBot + 22),
        Math.min(zoneMaxY, corridorBot + 54),
        zoneMaxY,
      ];

      for (const laneY of [...spanTopYs, ...spanBotYs]) {
        candidates.push({
          x1,
          y1,
          x2,
          y2,
          cx: x1 * 0.72 + x2 * 0.28,
          cy: laneY,
          cx2: x1 * 0.28 + x2 * 0.72,
          cy2: laneY,
        });
        if (isBlobEdge && bg) {
          const altEnd = blobRightAnchor(laneY);
          candidates.push({
            x1,
            y1,
            x2: altEnd.x,
            y2: altEnd.y,
            cx: x1 * 0.68 + altEnd.x * 0.32,
            cy: laneY,
            cx2: x1 * 0.32 + altEnd.x * 0.68,
            cy2: (laneY + altEnd.y) * 0.5,
          });
        }
      }

      // Also test horizontal lanes passing between Column-2 bubbles for blob edges
      if (isBlobEdge && bg) {
        const laneShifts = [-95, -52, -26, 26, 52, 95];
        for (const shift of laneShifts) {
          const laneY = Math.max(zoneMinY, Math.min(zoneMaxY, y1 + shift));
          const altEnd = blobRightAnchor(laneY);
          candidates.push({
            x1,
            y1,
            x2: altEnd.x,
            y2: altEnd.y,
            cx: x1 * 0.65 + altEnd.x * 0.35,
            cy: laneY,
            cx2: x1 * 0.3 + altEnd.x * 0.7,
            cy2: laneY,
          });
          candidates.push({
            x1,
            y1,
            x2: altEnd.x,
            y2: altEnd.y,
          });
        }
      }

      for (const cand of candidates) {
        const sc = scoreCurve(cand, excludeA, excludeB, startR, endR, cellBounds);
        if (sc < bestScore) {
          bestScore = sc;
          best = cand;
        }
      }
      return best;
    };

    const placedLabels: Array<{ x: number; y: number }> = [];

    const pickClearLabelPoint = (
      curve: CurveCandidate,
      needsPersistentLabel: boolean
    ): { labelX: number; labelY: number } => {
      const tCandidates = [0.5, 0.42, 0.58, 0.35, 0.65, 0.28, 0.72, 0.22, 0.78];
      let bestPt = evalCurve(curve, 0.5);
      let bestPenalty = Infinity;

      for (const t of tCandidates) {
        const pt = evalCurve(curve, t);
        let penalty = Math.abs(t - 0.5) * 18;

        for (const pb of computedLayout.placed) {
          const d = Math.hypot(pt.x - pb.x, pt.y - pb.y) - (pb.item.radius + 15);
          if (d < 0) penalty += 1500 + (-d) * 80;
          else if (d < 8) penalty += (8 - d) * 6;
        }

        if (bg) {
          const nx = (pt.x - bg.cx) / (bg.rx + 16);
          const ny = (pt.y - bg.cy) / (bg.ry + 12);
          if (nx * nx + ny * ny < 1) {
            penalty += 1200;
          }
        }

        for (const lbl of placedLabels) {
          const dx = Math.abs(pt.x - lbl.x);
          const dy = Math.abs(pt.y - lbl.y);
          if (dx < 34 && dy < 18) {
            penalty += 900 + (34 - dx) * 10 + (18 - dy) * 15;
          }
        }

        if (penalty < bestPenalty) {
          bestPenalty = penalty;
          bestPt = pt;
        }
      }

      if (needsPersistentLabel) {
        placedLabels.push(bestPt);
      }
      return { labelX: bestPt.x, labelY: bestPt.y };
    };

    const positionedEdges: AggregatedBubbleEdge[] = visibleRawEdges.map((re) => {
      if (re.sourceBubbleKey === BLOB_KEY || re.targetBubbleKey === BLOB_KEY) {
        const nodeKey =
          re.sourceBubbleKey === BLOB_KEY
            ? re.targetBubbleKey
            : re.sourceBubbleKey;
        const pb = placedByKey.get(nodeKey)!;
        const anchor = blobRightAnchor(pb.y);
        const routed = routeEdgeSmart(
          pb.x,
          pb.y,
          anchor.x,
          anchor.y,
          nodeKey,
          null,
          pb.item.radius,
          0,
          true,
          'tail'
        );
        const { labelX, labelY } = pickClearLabelPoint(routed, re.pairCount > 1);
        return {
          ...re,
          ...routed,
          labelX,
          labelY,
        };
      }

      const pbA = placedByKey.get(re.sourceBubbleKey)!;
      const pbB = placedByKey.get(re.targetBubbleKey)!;
      const edgeZoneId = computedLayout.nodeZoneMap.get(re.sourceBubbleKey);
      const routed = routeEdgeSmart(
        pbA.x,
        pbA.y,
        pbB.x,
        pbB.y,
        re.sourceBubbleKey,
        re.targetBubbleKey,
        pbA.item.radius,
        pbB.item.radius,
        false,
        edgeZoneId
      );
      const { labelX, labelY } = pickClearLabelPoint(routed, re.pairCount > 1);
      return {
        ...re,
        ...routed,
        labelX,
        labelY,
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
  }, [classes, potentiallyIsomorphicPairs, twinCliqueQuotientEdges, maxNodes, containerAspect]);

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

  const pad = 8;
  const vbY = layout.minY - pad;
  const vbH = Math.max(190, layout.maxY - layout.minY + pad * 2);
  const rawW = layout.maxX - layout.minX + pad * 2;
  const vbW = Math.max(320, rawW);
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

  const formatRep = (id: string): string => {
    try {
      return formatStandardPresentation(decodeStandardId(id), wordStyle);
    } catch {
      return id;
    }
  };

  const activeBoolCfg = BOOLEAN_INVARIANT_CONFIGS[activeProperty];
  const activeBounds = propertyShareBounds?.[activeProperty] ?? null;

  const mistLeft = blobGeom ? blobGeom.cx - blobGeom.rx : 0;
  const mistTop = blobGeom ? blobGeom.cy - blobGeom.ry : 0;
  const mistW = blobGeom ? blobGeom.rx * 2 : 0;
  const mistH = blobGeom ? blobGeom.ry * 2 : 0;
  const mistIsVertical = blobGeom ? blobGeom.ry >= blobGeom.rx : true;
  const blobTotal = blobCounts
    ? Math.max(1, blobCounts.trueCount + blobCounts.falseCount + blobCounts.unknownCount)
    : 1;
  const blobTrueFrac = blobCounts ? blobCounts.trueCount / blobTotal : 0;
  const blobFalseFrac = blobCounts ? blobCounts.falseCount / blobTotal : 0;
  const blobUnknownFrac = Math.max(0, 1 - blobTrueFrac - blobFalseFrac);

  const mistGradientStops = useMemo(
    () => buildMistGradientStops(blobTrueFrac, blobFalseFrac, blobUnknownFrac),
    [blobTrueFrac, blobFalseFrac, blobUnknownFrac]
  );

  const mistDots = useMemo(() => {
    if (!blobGeom) return [];
    return buildMistPointCloudDots(blobGeom.cx, blobGeom.cy, blobGeom.rx, blobGeom.ry);
  }, [blobGeom]);

  const mistCornerPath = useMemo(() => {
    if (!blobGeom) return null;
    const ins = 6;
    return buildMistCornerPath(
      mistLeft + ins,
      mistTop + ins,
      mistLeft + mistW - ins,
      mistTop + mistH - ins,
      22,
      7
    );
  }, [blobGeom, mistLeft, mistTop, mistW, mistH]);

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

          <div ref={canvasRef} className="bubble-chart-canvas">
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

                {blob && blobGeom && (
                  <>
                    <linearGradient
                      id={mistFillGradId}
                      x1="0%"
                      y1="0%"
                      x2={mistIsVertical ? '0%' : '100%'}
                      y2={mistIsVertical ? '100%' : '0%'}
                    >
                      {mistGradientStops.map((s, idx) => (
                        <stop key={idx} offset={s.offset} stopColor={s.color} />
                      ))}
                    </linearGradient>
                    <radialGradient id={mistVeilGradId} cx="50%" cy="50%" r="50%">
                      <stop offset="0%" stopColor="#ffffff" stopOpacity="0.90" />
                      <stop offset="62%" stopColor="#ffffff" stopOpacity="0.66" />
                      <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
                    </radialGradient>
                    <linearGradient id={mistMaskHGradId} x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor="#000000" />
                      <stop offset="16%" stopColor="#ffffff" />
                      <stop offset="84%" stopColor="#ffffff" />
                      <stop offset="100%" stopColor="#000000" />
                    </linearGradient>
                    <linearGradient id={mistMaskVGradId} x1="0%" y1="0%" x2="0%" y2="100%">
                      <stop offset="0%" stopColor="#000000" />
                      <stop offset="12%" stopColor="#ffffff" />
                      <stop offset="88%" stopColor="#ffffff" />
                      <stop offset="100%" stopColor="#000000" />
                    </linearGradient>
                    <mask id={mistMaskHId}>
                      <rect
                        x={mistLeft}
                        y={mistTop}
                        width={mistW}
                        height={mistH}
                        fill={`url(#${mistMaskHGradId})`}
                      />
                    </mask>
                    <mask id={mistMaskVId}>
                      <rect
                        x={mistLeft}
                        y={mistTop}
                        width={mistW}
                        height={mistH}
                        fill={`url(#${mistMaskVGradId})`}
                      />
                    </mask>
                  </>
                )}
              </defs>

              {/* Subtle inset solid rules separating structural zones inside the shared canvas */}
              {layout.separators.length > 0 && (
                <g className="bubble-zone-separators" aria-hidden="true">
                  {layout.separators.map((sep, idx) => (
                    <line
                      key={idx}
                      x1={sep.x1}
                      y1={sep.y1}
                      x2={sep.x2}
                      y2={sep.y2}
                      stroke="#cbd5e1"
                      strokeWidth={1.15}
                      opacity={0.9}
                    />
                  ))}
                </g>
              )}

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
                    // Only highlight edges connected to the hovered/expanded item — never dim other edges (avoids flashing)
                    const highlighted =
                      isEdgeHovered || isEdgeExpanded || isIncidentToHovered;

                    const hasCubic =
                      edge.cx !== undefined &&
                      edge.cy !== undefined &&
                      edge.cx2 !== undefined &&
                      edge.cy2 !== undefined;
                    const hasQuad = !hasCubic && edge.cx !== undefined && edge.cy !== undefined;
                    const pathD = hasCubic
                      ? `M ${edge.x1} ${edge.y1} C ${edge.cx} ${edge.cy}, ${edge.cx2} ${edge.cy2}, ${edge.x2} ${edge.y2}`
                      : hasQuad
                        ? `M ${edge.x1} ${edge.y1} Q ${edge.cx} ${edge.cy} ${edge.x2} ${edge.y2}`
                        : undefined;

                    const strokeWidth = highlighted
                      ? Math.min(3.8, 2.1 + Math.log10(edge.pairCount + 1))
                      : Math.min(2.6, 1.3 + Math.log10(edge.pairCount + 1) * 0.55);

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
                        {pathD ? (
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
                              stroke={highlighted ? '#5b21b6' : '#7c3aed'}
                              strokeWidth={strokeWidth}
                              strokeDasharray={highlighted ? undefined : '4 3'}
                              opacity={highlighted ? 0.95 : 0.58}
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
                              stroke={highlighted ? '#5b21b6' : '#7c3aed'}
                              strokeWidth={strokeWidth}
                              strokeDasharray={highlighted ? undefined : '4 3'}
                              opacity={highlighted ? 0.95 : 0.58}
                            />
                          </>
                        )}
                      </g>
                    );
                  })}
                </g>
              )}

              {/* Borderless gradient mist + uniform point cloud + hairline rounded corners (Option A) */}
              {blob && blobGeom && mistCornerPath && (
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
                  {/* Full-area transparent hit target for effortless hover/click */}
                  <rect
                    x={mistLeft}
                    y={mistTop}
                    width={mistW}
                    height={mistH}
                    fill="transparent"
                  />

                  {/* Softly dissolving proportional gradient mist + uniform point cloud */}
                  <g mask={`url(#${mistMaskHId})`}>
                    <g mask={`url(#${mistMaskVId})`}>
                      <rect
                        x={mistLeft}
                        y={mistTop}
                        width={mistW}
                        height={mistH}
                        fill={`url(#${mistFillGradId})`}
                        opacity={0.95}
                      />
                      {mistDots.map((d, idx) => {
                        const pos = mistIsVertical ? d.relY : d.relX;
                        const dotColor =
                          pos < blobTrueFrac
                            ? GREEN_SCHEME.dot
                            : pos < blobTrueFrac + blobFalseFrac
                              ? RED_SCHEME.dot
                              : GRAY_SCHEME.dot;
                        return (
                          <circle
                            key={idx}
                            cx={d.x}
                            cy={d.y}
                            r={d.dotR}
                            fill={dotColor}
                            opacity={d.opacity}
                          />
                        );
                      })}
                    </g>
                  </g>

                  {/* Soft frosted center veil keeping typography crisp */}
                  <ellipse
                    cx={blobGeom.cx}
                    cy={blobGeom.cy}
                    rx={blobGeom.rx * 0.72}
                    ry={Math.max(40, Math.min(58, blobGeom.ry * 0.34))}
                    fill={`url(#${mistVeilGradId})`}
                  />

                  {/* Delicate rounded hairline corner accents */}
                  <path
                    d={mistCornerPath}
                    fill="none"
                    stroke={
                      isBlobConnectedToHoveredEdge
                        ? '#5b21b6'
                        : isBlobHovered || blobExpanded
                          ? '#334155'
                          : '#64748b'
                    }
                    strokeWidth={
                      isBlobHovered || blobExpanded || isBlobConnectedToHoveredEdge
                        ? 2.0
                        : 1.35
                    }
                    strokeLinecap="round"
                    opacity={
                      isBlobHovered || blobExpanded || isBlobConnectedToHoveredEdge
                        ? 0.95
                        : 0.74
                    }
                  />

                  {(() => {
                    const hasInternalOpen = showEdges && blob.internalPairCount > 0;
                    const baseY = blobGeom.cy - (hasInternalOpen ? 20 : 12);
                    return (
                      <>
                        <text
                          x={blobGeom.cx}
                          y={baseY}
                          textAnchor="middle"
                          fontSize={12.5}
                          fontWeight={700}
                          fill="#18202c"
                          paintOrder="stroke"
                          stroke="rgba(255, 255, 255, 0.88)"
                          strokeWidth={3.5}
                          strokeLinejoin="round"
                        >
                          {blob.classCount.toLocaleString()} smaller
                        </text>
                        <text
                          x={blobGeom.cx}
                          y={baseY + 15}
                          textAnchor="middle"
                          fontSize={12.5}
                          fontWeight={700}
                          fill="#18202c"
                          paintOrder="stroke"
                          stroke="rgba(255, 255, 255, 0.88)"
                          strokeWidth={3.5}
                          strokeLinejoin="round"
                        >
                          {blob.classCount === 1 ? 'class' : 'classes'}
                        </text>
                        <text
                          x={blobGeom.cx}
                          y={baseY + 32}
                          textAnchor="middle"
                          fontSize={9.8}
                          fontWeight={500}
                          fill="#334155"
                          paintOrder="stroke"
                          stroke="rgba(255, 255, 255, 0.88)"
                          strokeWidth={3}
                          strokeLinejoin="round"
                        >
                          {blob.totalPresentations.toLocaleString()} pres. · {blobSizeLabel}
                        </text>
                        {hasInternalOpen && (
                          <text
                            x={blobGeom.cx}
                            y={baseY + 46}
                            textAnchor="middle"
                            fontSize={9.4}
                            fontWeight={500}
                            fill="#475569"
                            paintOrder="stroke"
                            stroke="rgba(255, 255, 255, 0.88)"
                            strokeWidth={3}
                            strokeLinejoin="round"
                          >
                            {blob.internalPairCount.toLocaleString()} internal open
                          </text>
                        )}
                      </>
                    );
                  })()}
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

              {/* Edge count badges rendered on top of bubbles so numbers are never obscured */}
              {showEdges && bubbleEdges.length > 0 && (
                <g className="bubble-edge-labels-layer">
                  {bubbleEdges.map((edge) => {
                    const isEdgeHovered = hoveredEdgeKey === edge.key;
                    const isEdgeExpanded = expandedEdgeKey === edge.key;
                    const isIncidentToHovered =
                      hoveredKey !== null &&
                      (edge.sourceBubbleKey === hoveredKey ||
                        edge.targetBubbleKey === hoveredKey);
                    const highlighted =
                      isEdgeHovered || isEdgeExpanded || isIncidentToHovered;
                    if (edge.pairCount <= 1 && !highlighted) return null;

                    return (
                      <g
                        key={`lbl:${edge.key}`}
                        className="bubble-edge"
                        transform={`translate(${edge.labelX}, ${edge.labelY})`}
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
                        <rect
                          x={-15}
                          y={-8}
                          width={30}
                          height={16}
                          rx={8}
                          fill={highlighted ? '#5b21b6' : '#f5f3ff'}
                          stroke={highlighted ? '#4c1d95' : '#7c3aed'}
                          strokeWidth={1}
                          opacity={0.97}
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
                    );
                  })}
                </g>
              )}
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
            <strong>Smaller classes:</strong> aggregates{' '}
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
              ? ` plus ${blob.classCount.toLocaleString()} smaller classes`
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
