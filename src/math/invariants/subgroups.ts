import { flattenStandardPresentation } from '../representation/standardId';
import type { SignedWord, StandardPresentation } from '../representation/contracts';
import { enumerateTransitiveActionOrbits } from './finiteGroups';
import {
  formatAbelianGroup,
  smithNormalFormDiagonal,
  smithNormalFormWithTransform,
} from './snf';

export interface SubgroupAbelianization {
  freeRank: number;
  torsionFactors: bigint[];
  formatted: string;
  isTrivial: boolean;
}

export interface LowIndexSubgroupSummary {
  index: 2 | 3 | 4;
  /** Number of distinct subgroups of this index. */
  subgroupCount: number;
  /** Number of conjugacy classes of subgroups of this index. */
  conjugacyClassCount: number;
  /** Canonical formatted multiset string for exact invariant comparison. */
  formatted: string;
  /** True if at least one subgroup of this index has infinite abelianization (proves G infinite). */
  provesInfinite: boolean;
  /** True if at least one subgroup of this index has torsion in H/[H,H] (disproves G free). */
  hasTorsionSubgroup: boolean;
  /** Minimum Betti number β₁(H) across subgroups of this index (null if none). */
  minSubgroupFreeRank: number | null;
  /** Maximum Betti number β₁(H) across subgroups of this index (null if none). */
  maxSubgroupFreeRank: number | null;
}

export interface MetabelianQuotientResult {
  /** Order of G/[G,G] (the index [G : G']). */
  abelianizationOrder: number;
  /** Abelianization of G' = [G,G], i.e. G'/G''. */
  derivedAbelianization: SubgroupAbelianization;
}

/**
 * Exact Reidemeister-Schreier abelianization of H = Stab_G(0) for a transitive
 * right coset action genAction[g][coset] = coset * x_{g+1} on 0..index-1.
 */
export function computeSubgroupAbelianization(
  rank: number,
  relators: readonly SignedWord[],
  index: number,
  genAction: readonly (readonly number[])[]
): SubgroupAbelianization {
  // Build inverse right action: invAction[g][c * x_g] = c
  const invAction: number[][] = Array.from({ length: rank }, () =>
    new Array<number>(index)
  );
  for (let g = 0; g < rank; g++) {
    const act = genAction[g];
    const inv = invAction[g];
    for (let c = 0; c < index; c++) {
      inv[act[c]] = c;
    }
  }

  // Build Schreier spanning tree rooted at coset 0 via BFS
  const visited = new Uint8Array(index);
  const isTreeEdge = new Uint8Array(index * rank);
  const queue = new Int32Array(index);
  visited[0] = 1;
  queue[0] = 0;
  let head = 0;
  let tail = 1;

  while (head < tail) {
    const c = queue[head++];
    for (let g = 0; g < rank; g++) {
      const cFwd = genAction[g][c];
      if (!visited[cFwd]) {
        visited[cFwd] = 1;
        isTreeEdge[c * rank + g] = 1;
        queue[tail++] = cFwd;
      }
      const cBack = invAction[g][c];
      if (!visited[cBack]) {
        visited[cBack] = 1;
        isTreeEdge[cBack * rank + g] = 1;
        queue[tail++] = cBack;
      }
    }
  }

  // Assign column index to every non-tree edge (Schreier generator)
  const edgeToCol = new Int32Array(index * rank).fill(-1);
  let numCols = 0;
  for (let c = 0; c < index; c++) {
    for (let g = 0; g < rank; g++) {
      const e = c * rank + g;
      if (!isTreeEdge[e]) {
        edgeToCol[e] = numCols++;
      }
    }
  }

  if (numCols === 0) {
    return { freeRank: 0, torsionFactors: [], formatted: '0', isTrivial: true };
  }

  // Trace each relator from every coset to build the Schreier abelianization matrix
  const matrix: bigint[][] = [];
  for (let rIdx = 0; rIdx < relators.length; rIdx++) {
    const rel = relators[rIdx];
    if (rel.length === 0) continue;
    for (let c0 = 0; c0 < index; c0++) {
      const row = new Array<bigint>(numCols).fill(0n);
      let c = c0;
      let nonZero = false;
      for (let i = 0; i < rel.length; i++) {
        const l = rel[i];
        if (l > 0) {
          const g = l - 1;
          const col = edgeToCol[c * rank + g];
          if (col >= 0) {
            row[col] += 1n;
            nonZero = true;
          }
          c = genAction[g][c];
        } else {
          const g = -l - 1;
          const cNext = invAction[g][c];
          const col = edgeToCol[cNext * rank + g];
          if (col >= 0) {
            row[col] -= 1n;
            nonZero = true;
          }
          c = cNext;
        }
      }
      if (nonZero) {
        // Double-check at least one entry is actually non-zero after cancellations
        let any = false;
        for (let k = 0; k < numCols; k++) {
          if (row[k] !== 0n) {
            any = true;
            break;
          }
        }
        if (any) matrix.push(row);
      }
    }
  }

  const diag = smithNormalFormDiagonal(matrix);
  const freeRank = numCols - diag.length;
  const torsionFactors = diag.filter((d) => d > 1n);
  const formatted = formatAbelianGroup(freeRank, torsionFactors);
  return {
    freeRank,
    torsionFactors,
    formatted,
    isTrivial: freeRank === 0 && torsionFactors.length === 0,
  };
}

function buildAbelianizationMatrix(
  rank: number,
  relators: readonly SignedWord[]
): bigint[][] {
  return relators.map((rel) => {
    const row = new Array<bigint>(rank).fill(0n);
    for (let i = 0; i < rel.length; i++) {
      const l = rel[i];
      row[Math.abs(l) - 1] += l > 0 ? 1n : -1n;
    }
    return row;
  });
}

function formatSubgroupMultiset(counts: Map<string, number>): string {
  if (counts.size === 0) return 'none';
  return Array.from(counts.entries())
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([key, mult]) => (mult === 1 ? key : `${mult}×${key}`))
    .join('; ');
}

/**
 * Computes exact abelianizations of ALL index-2 subgroups of G (when dim_F2(G^ab/2) <= 5).
 */
export function computeIndex2SubgroupInvariants(
  cp: StandardPresentation
): LowIndexSubgroupSummary | null {
  const flat = flattenStandardPresentation(cp);
  const rank = flat.generators.length;
  if (rank === 0) {
    return {
      index: 2,
      subgroupCount: 0,
      conjugacyClassCount: 0,
      formatted: 'none',
      provesInfinite: false,
      hasTorsionSubgroup: false,
      minSubgroupFreeRank: null,
      maxSubgroupFreeRank: null,
    };
  }

  const matrix = buildAbelianizationMatrix(rank, flat.relators);
  const { diag, V } = smithNormalFormWithTransform(matrix, rank);

  // Columns of V that induce non-trivial homomorphisms G -> Z/2Z
  const evenCols: number[] = [];
  for (let k = 0; k < rank; k++) {
    if (k >= diag.length || diag[k] % 2n === 0n) {
      evenCols.push(k);
    }
  }

  const d2 = evenCols.length;
  if (d2 === 0) {
    return {
      index: 2,
      subgroupCount: 0,
      conjugacyClassCount: 0,
      formatted: 'none',
      provesInfinite: false,
      hasTorsionSubgroup: false,
      minSubgroupFreeRank: null,
      maxSubgroupFreeRank: null,
    };
  }
  if (d2 > 5 || rank > 60) return null;

  const numSubs = (1 << d2) - 1;
  const counts = new Map<string, number>();
  let provesInfinite = false;
  let hasTorsionSubgroup = false;
  let minSubgroupFreeRank = Infinity;
  let maxSubgroupFreeRank = -Infinity;

  for (let mask = 1; mask <= numSubs; mask++) {
    const genAction: number[][] = new Array(rank);
    for (let g = 0; g < rank; g++) {
      let sum = 0n;
      for (let b = 0; b < d2; b++) {
        if ((mask & (1 << b)) !== 0) {
          sum += V[g][evenCols[b]];
        }
      }
      genAction[g] = (sum & 1n) !== 0n ? [1, 0] : [0, 1];
    }
    const subAb = computeSubgroupAbelianization(rank, flat.relators, 2, genAction);
    if (subAb.freeRank > 0) provesInfinite = true;
    if (subAb.torsionFactors.length > 0) hasTorsionSubgroup = true;
    if (subAb.freeRank < minSubgroupFreeRank) minSubgroupFreeRank = subAb.freeRank;
    if (subAb.freeRank > maxSubgroupFreeRank) maxSubgroupFreeRank = subAb.freeRank;
    const key = `[${subAb.formatted}]`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return {
    index: 2,
    subgroupCount: numSubs,
    conjugacyClassCount: numSubs,
    formatted: formatSubgroupMultiset(counts),
    provesInfinite,
    hasTorsionSubgroup,
    minSubgroupFreeRank: Number.isFinite(minSubgroupFreeRank)
      ? minSubgroupFreeRank
      : null,
    maxSubgroupFreeRank: Number.isFinite(maxSubgroupFreeRank)
      ? maxSubgroupFreeRank
      : null,
  };
}

/**
 * Computes exact abelianizations of ALL conjugacy classes of index-3 or index-4
 * subgroups of G via S_n-conjugation orbits of transitive homomorphisms G -> S_n.
 */
export function computeLowIndexSnSubgroupInvariants(
  cp: StandardPresentation,
  index: 3 | 4
): LowIndexSubgroupSummary | null {
  const flat = flattenStandardPresentation(cp);
  const rank = flat.generators.length;
  if (rank === 0) {
    return {
      index,
      subgroupCount: 0,
      conjugacyClassCount: 0,
      formatted: 'none',
      provesInfinite: false,
      hasTorsionSubgroup: false,
      minSubgroupFreeRank: null,
      maxSubgroupFreeRank: null,
    };
  }
  if (index === 3 && rank > 4) return null;
  if (index === 4 && rank > 3) return null;

  const orbits = enumerateTransitiveActionOrbits(cp, index);
  const counts = new Map<string, number>();
  let subgroupCount = 0;
  let provesInfinite = false;
  let hasTorsionSubgroup = false;
  let minSubgroupFreeRank = Infinity;
  let maxSubgroupFreeRank = -Infinity;

  for (const orb of orbits) {
    subgroupCount += orb.conjugacyClassSize;
    const subAb = computeSubgroupAbelianization(
      rank,
      flat.relators,
      index,
      orb.genAction
    );
    if (subAb.freeRank > 0) provesInfinite = true;
    if (subAb.torsionFactors.length > 0) hasTorsionSubgroup = true;
    if (subAb.freeRank < minSubgroupFreeRank) minSubgroupFreeRank = subAb.freeRank;
    if (subAb.freeRank > maxSubgroupFreeRank) maxSubgroupFreeRank = subAb.freeRank;
    // Include conjugacy class size c = [G : N_G(H)] (normal iff c=1)
    const key =
      orb.conjugacyClassSize === 1
        ? `[${subAb.formatted}]`
        : `[${subAb.formatted}, c=${orb.conjugacyClassSize}]`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return {
    index,
    subgroupCount,
    conjugacyClassCount: orbits.length,
    formatted: formatSubgroupMultiset(counts),
    provesInfinite,
    hasTorsionSubgroup,
    minSubgroupFreeRank: Number.isFinite(minSubgroupFreeRank)
      ? minSubgroupFreeRank
      : null,
    maxSubgroupFreeRank: Number.isFinite(maxSubgroupFreeRank)
      ? maxSubgroupFreeRank
      : null,
  };
}

/**
 * Computes the metabelian commutator quotient G'/G'' = ([G,G])^ab whenever G^ab is
 * finite with 2 <= |G^ab| <= maxOrder, via Reidemeister-Schreier on the regular
 * action of G on G^ab.
 */
export function computeMetabelianQuotient(
  cp: StandardPresentation,
  maxOrder = 64,
  maxSchreierCols = 200
): MetabelianQuotientResult | null {
  const flat = flattenStandardPresentation(cp);
  const rank = flat.generators.length;
  if (rank === 0) return null;

  const matrix = buildAbelianizationMatrix(rank, flat.relators);
  const { diag, V } = smithNormalFormWithTransform(matrix, rank);
  const freeRank = rank - diag.length;
  if (freeRank > 0) return null; // Infinite abelianization

  const moduli: number[] = [];
  const modCols: number[] = [];
  let order = 1;
  for (let k = 0; k < diag.length; k++) {
    if (diag[k] > 1n) {
      if (diag[k] > BigInt(maxOrder)) return null;
      const d = Number(diag[k]);
      order *= d;
      if (order > maxOrder) return null;
      moduli.push(d);
      modCols.push(k);
    }
  }

  if (order <= 1) return null; // Perfect group (G' = G)
  // Guard Schreier generator count = order * (rank - 1) + 1 against high-rank blowup
  if (order * (rank - 1) + 1 > maxSchreierCols) return null;

  // Mixed-radix strides for encoding tuples in Z/d_1 x ... x Z/d_t
  const numFactors = moduli.length;
  const strides = new Array<number>(numFactors);
  let stride = 1;
  for (let f = numFactors - 1; f >= 0; f--) {
    strides[f] = stride;
    stride *= moduli[f];
  }

  // Shifts for each generator in Z/d_1 x ... x Z/d_t
  const shifts: number[][] = Array.from({ length: rank }, (_, g) =>
    modCols.map((col, f) => {
      const d = BigInt(moduli[f]);
      return Number(((V[g][col] % d) + d) % d);
    })
  );

  // Regular right action of G on G^ab
  const genAction: number[][] = Array.from({ length: rank }, () =>
    new Array<number>(order)
  );
  const coords = new Array<number>(numFactors);

  for (let c = 0; c < order; c++) {
    let rem = c;
    for (let f = 0; f < numFactors; f++) {
      coords[f] = Math.floor(rem / strides[f]);
      rem %= strides[f];
    }
    for (let g = 0; g < rank; g++) {
      let next = 0;
      const sh = shifts[g];
      for (let f = 0; f < numFactors; f++) {
        next += ((coords[f] + sh[f]) % moduli[f]) * strides[f];
      }
      genAction[g][c] = next;
    }
  }

  const derivedAbelianization = computeSubgroupAbelianization(
    rank,
    flat.relators,
    order,
    genAction
  );

  return {
    abelianizationOrder: order,
    derivedAbelianization,
  };
}
