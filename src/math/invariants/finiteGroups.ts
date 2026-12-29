import { flattenStandardPresentation } from '../representation/standardId';
import type { SignedWord, StandardPresentation } from '../representation/contracts';

export interface FiniteGroup {
  readonly name: string;
  readonly order: number;
  readonly isNilpotent: boolean;
  readonly isSolvable: boolean;
  readonly isSimple: boolean;
  /** Flat n x n multiplication table: mul[a * order + b] = a * b (identity is 0). */
  readonly mul: Uint8Array;
  /** Inverse table: inv[a] = a^-1. */
  readonly inv: Uint8Array;
  /** Element orders: elemOrder[a] = ord(a). */
  readonly elemOrder: Uint8Array;
  /** Full automorphism group Aut(Q) as permutations of 0..order-1. */
  readonly automorphisms: readonly Uint8Array[];
  /**
   * Optional permutation representation on 0..degree-1 (for S_3, S_4),
   * satisfying right-action composition: (p * q)[i] = q[p[i]].
   */
  readonly degree?: number;
  readonly perms?: readonly Uint8Array[];
}

export interface HomCountResult {
  readonly group: FiniteGroup;
  readonly homCount: number;
  readonly epiCount: number;
}

export interface TransitiveActionOrbit {
  /** Representative homomorphism: genAction[g - 1][coset] = coset * x_g. */
  readonly genAction: number[][];
  /** Size of the S_n-conjugation orbit in TransHom(G, S_n). */
  readonly orbitSize: number;
  /** Number of distinct subgroups in this conjugacy class: orbitSize / (n - 1)!. */
  readonly conjugacyClassSize: number;
}

function buildGroupFromTable(
  name: string,
  order: number,
  mulFn: (a: number, b: number) => number,
  meta: {
    isNilpotent: boolean;
    isSolvable: boolean;
    isSimple?: boolean;
    degree?: number;
    perms?: Uint8Array[];
  }
): FiniteGroup {
  const mul = new Uint8Array(order * order);
  const inv = new Uint8Array(order);
  const elemOrder = new Uint8Array(order);

  for (let a = 0; a < order; a++) {
    for (let b = 0; b < order; b++) {
      const p = mulFn(a, b);
      mul[a * order + b] = p;
      if (p === 0) inv[a] = b;
    }
  }

  for (let a = 0; a < order; a++) {
    let cur = a;
    let k = 1;
    while (cur !== 0) {
      cur = mul[cur * order + a];
      k++;
    }
    elemOrder[a] = k;
  }

  const automorphisms = computeAutomorphisms(order, mul, elemOrder);

  return {
    name,
    order,
    isNilpotent: meta.isNilpotent,
    isSolvable: meta.isSolvable,
    isSimple: meta.isSimple ?? false,
    mul,
    inv,
    elemOrder,
    automorphisms,
    degree: meta.degree,
    perms: meta.perms,
  };
}

function subgroupClosure(
  order: number,
  mul: Uint8Array,
  gens: readonly number[]
): Uint8Array {
  const seen = new Uint8Array(order);
  const queue: number[] = [0];
  seen[0] = 1;
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    for (let i = 0; i < gens.length; i++) {
      const next = mul[cur * order + gens[i]];
      if (!seen[next]) {
        seen[next] = 1;
        queue.push(next);
      }
    }
  }
  return seen;
}

function findMinimalGeneratingPair(
  order: number,
  mul: Uint8Array,
  elemOrder: Uint8Array
): [number, number] {
  const orderCounts = new Int32Array(order + 1);
  for (let x = 1; x < order; x++) orderCounts[elemOrder[x]]++;

  // Pick a generating pair (a, b) minimizing candidate pairs |C(ord a)| * |C(ord b)|
  // so computeAutomorphisms stays fast even for order 168 (PSL(2,7)).
  let bestPair: [number, number] | null = null;
  let bestCost = Number.MAX_SAFE_INTEGER;

  // Test one representative per element order for the first generator (or iterate sorted by count)
  const elems = Array.from({ length: order - 1 }, (_, i) => i + 1).sort(
    (x, y) => orderCounts[elemOrder[x]] - orderCounts[elemOrder[y]]
  );

  for (let i = 0; i < elems.length; i++) {
    const a = elems[i];
    const ca = orderCounts[elemOrder[a]];
    if (ca * ca >= bestCost) break;
    for (let j = i + 1; j < elems.length; j++) {
      const b = elems[j];
      const cost = ca * orderCounts[elemOrder[b]];
      if (cost >= bestCost) break;
      const closed = subgroupClosure(order, mul, [a, b]);
      let count = 0;
      for (let x = 0; x < order; x++) count += closed[x];
      if (count === order) {
        bestCost = cost;
        bestPair = [a, b];
        break;
      }
    }
  }
  if (!bestPair) {
    throw new Error('Reference finite group is not 2-generated');
  }
  return bestPair;
}

function computeAutomorphisms(
  order: number,
  mul: Uint8Array,
  elemOrder: Uint8Array
): Uint8Array[] {
  // All our reference groups (non-abelian up to PSL(2,7)) are 2-generated!
  const [g1, g2] = findMinimalGeneratingPair(order, mul, elemOrder);
  const ord1 = elemOrder[g1];
  const ord2 = elemOrder[g2];
  const cand1: number[] = [];
  const cand2: number[] = [];
  for (let x = 1; x < order; x++) {
    if (elemOrder[x] === ord1) cand1.push(x);
    if (elemOrder[x] === ord2) cand2.push(x);
  }

  // Precompute BFS spanning words from (g1, g2)
  const parent = new Int16Array(order).fill(-1);
  const stepGen = new Int8Array(order).fill(-1);
  const bfsOrder: number[] = [0];
  parent[0] = 0;
  let head = 0;
  while (head < bfsOrder.length) {
    const u = bfsOrder[head++];
    const v1 = mul[u * order + g1];
    if (parent[v1] === -1) {
      parent[v1] = u;
      stepGen[v1] = 0;
      bfsOrder.push(v1);
    }
    const v2 = mul[u * order + g2];
    if (parent[v2] === -1) {
      parent[v2] = u;
      stepGen[v2] = 1;
      bfsOrder.push(v2);
    }
  }

  const auts: Uint8Array[] = [];
  const img = new Uint8Array(order);
  const used = new Uint8Array(order);

  for (const h1 of cand1) {
    for (const h2 of cand2) {
      if (h1 === h2) continue;
      // Extend homomorphism along BFS tree
      img[0] = 0;
      used.fill(0);
      used[0] = 1;
      let ok = true;
      for (let idx = 1; idx < order; idx++) {
        const x = bfsOrder[idx];
        const p = parent[x];
        const h = stepGen[x] === 0 ? h1 : h2;
        const y = mul[img[p] * order + h];
        if (used[y]) {
          ok = false;
          break;
        }
        img[x] = y;
        used[y] = 1;
      }
      if (!ok) continue;

      // Verify full homomorphism property on generators (and all pairs)
      for (let a = 0; a < order && ok; a++) {
        const ia = img[a];
        if (img[mul[a * order + g1]] !== mul[ia * order + h1]) {
          ok = false;
          break;
        }
        if (img[mul[a * order + g2]] !== mul[ia * order + h2]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        auts.push(img.slice());
      }
    }
  }

  return auts;
}

function generateSymmetricGroup(
  degree: number,
  evenOnly: boolean,
  name: string,
  isSolvable: boolean
): FiniteGroup {
  const perms: Uint8Array[] = [];
  const cur = new Uint8Array(degree);
  const used = new Uint8Array(degree);

  function permParity(p: Uint8Array): number {
    let inv = 0;
    for (let i = 0; i < degree; i++) {
      for (let j = i + 1; j < degree; j++) {
        if (p[i] > p[j]) inv++;
      }
    }
    return inv & 1;
  }

  function dfs(pos: number): void {
    if (pos === degree) {
      if (!evenOnly || permParity(cur) === 0) {
        perms.push(cur.slice());
      }
      return;
    }
    for (let v = 0; v < degree; v++) {
      if (!used[v]) {
        used[v] = 1;
        cur[pos] = v;
        dfs(pos + 1);
        used[v] = 0;
      }
    }
  }
  dfs(0);
  // Identity [0, 1, ..., degree-1] is always generated first -> index 0!

  const indexMap = new Map<string, number>();
  for (let i = 0; i < perms.length; i++) {
    indexMap.set(perms[i].join(','), i);
  }

  const order = perms.length;
  const tmp = new Uint8Array(degree);
  return buildGroupFromTable(
    name,
    order,
    (a, b) => {
      const pa = perms[a];
      const pb = perms[b];
      // Right-action composition: (pa * pb)[i] = pb[pa[i]]
      for (let i = 0; i < degree; i++) tmp[i] = pb[pa[i]];
      return indexMap.get(tmp.join(','))!;
    },
    {
      isNilpotent: false,
      isSolvable,
      isSimple: evenOnly && (degree === 3 || degree >= 5),
      degree: evenOnly ? undefined : degree,
      perms: evenOnly ? undefined : perms,
    }
  );
}

function generateDihedralGroup(n: number, name: string): FiniteGroup {
  // D_{2n} of order 2n: elements (k, e) encoded as e * n + k, identity = (0, 0) = 0
  // (k1, e1) * (k2, e2) = ((k1 + (e1 ? n - k2 : k2)) % n, e1 ^ e2)
  const order = 2 * n;
  const isPowerOfTwo = (n & (n - 1)) === 0;
  return buildGroupFromTable(
    name,
    order,
    (a, b) => {
      const e1 = a >= n ? 1 : 0;
      const k1 = e1 ? a - n : a;
      const e2 = b >= n ? 1 : 0;
      const k2 = e2 ? b - n : b;
      const k = (k1 + (e1 ? n - k2 : k2)) % n;
      const e = e1 ^ e2;
      return e * n + k;
    },
    { isNilpotent: isPowerOfTwo, isSolvable: true }
  );
}

function generateDicyclicGroup(n: number, name: string): FiniteGroup {
  // Dic_n of order 4n: <a, x | a^{2n}=1, x^2=a^n, x a x^-1 = a^-1>
  // Elements (k, e) with k in 0..2n-1, e in {0, 1}, encoded as e * 2n + k
  const m = 2 * n;
  const order = 4 * n;
  const isPowerOfTwo = (n & (n - 1)) === 0;
  return buildGroupFromTable(
    name,
    order,
    (a, b) => {
      const e1 = a >= m ? 1 : 0;
      const k1 = e1 ? a - m : a;
      const e2 = b >= m ? 1 : 0;
      const k2 = e2 ? b - m : b;
      if (e1 === 0) {
        return e2 * m + ((k1 + k2) % m);
      }
      if (e2 === 0) {
        return m + ((k1 + m - k2) % m);
      }
      return (k1 + m - k2 + n) % m;
    },
    { isNilpotent: isPowerOfTwo, isSolvable: true }
  );
}

function generateAffineGroup(
  p: number,
  multSubgroup: readonly number[],
  name: string
): FiniteGroup {
  // Maps x -> a*x + b (mod p), encoded as mIdx * p + b, where multSubgroup[0] = 1
  const multIndex = new Map<number, number>();
  for (let i = 0; i < multSubgroup.length; i++) {
    multIndex.set(multSubgroup[i], i);
  }
  const order = multSubgroup.length * p;
  return buildGroupFromTable(
    name,
    order,
    (u, v) => {
      const a1 = multSubgroup[Math.floor(u / p)];
      const b1 = u % p;
      const a2 = multSubgroup[Math.floor(v / p)];
      const b2 = v % p;
      const a = (a1 * a2) % p;
      const b = (a1 * b2 + b1) % p;
      return multIndex.get(a)! * p + b;
    },
    { isNilpotent: false, isSolvable: true }
  );
}

function generateSL2F3(): FiniteGroup {
  const mats: [number, number, number, number][] = [];
  const indexMap = new Map<string, number>();
  // Put identity [1,0,0,1] at index 0
  mats.push([1, 0, 0, 1]);
  indexMap.set('1,0,0,1', 0);
  for (let a = 0; a < 3; a++) {
    for (let b = 0; b < 3; b++) {
      for (let c = 0; c < 3; c++) {
        for (let d = 0; d < 3; d++) {
          if ((a * d - b * c + 9) % 3 !== 1) continue;
          const key = `${a},${b},${c},${d}`;
          if (!indexMap.has(key)) {
            indexMap.set(key, mats.length);
            mats.push([a, b, c, d]);
          }
        }
      }
    }
  }
  return buildGroupFromTable(
    'SL2_3',
    mats.length,
    (i, j) => {
      const [a1, b1, c1, d1] = mats[i];
      const [a2, b2, c2, d2] = mats[j];
      const a = (a1 * a2 + b1 * c2) % 3;
      const b = (a1 * b2 + b1 * d2) % 3;
      const c = (c1 * a2 + d1 * c2) % 3;
      const d = (c1 * b2 + d1 * d2) % 3;
      return indexMap.get(`${a},${b},${c},${d}`)!;
    },
    { isNilpotent: false, isSolvable: true }
  );
}

function generatePSL2F7(): FiniteGroup {
  // PSL(2, 7) = SL(2, F_7) / {±I}, simple group of order 168.
  // Canonicalize ±M by requiring the first non-zero entry among (a, b, c, d) to lie in {1, 2, 3}.
  const canonicalize = (
    a: number,
    b: number,
    c: number,
    d: number
  ): [number, number, number, number] => {
    const first = a !== 0 ? a : b !== 0 ? b : c !== 0 ? c : d;
    if (first > 3) {
      return [(7 - a) % 7, (7 - b) % 7, (7 - c) % 7, (7 - d) % 7];
    }
    return [a, b, c, d];
  };

  const mats: [number, number, number, number][] = [];
  const indexTable = new Int16Array(2401).fill(-1);
  const keyOf = (a: number, b: number, c: number, d: number): number =>
    ((a * 7 + b) * 7 + c) * 7 + d;

  // Put identity [1, 0, 0, 1] at index 0
  mats.push([1, 0, 0, 1]);
  indexTable[keyOf(1, 0, 0, 1)] = 0;

  for (let a = 0; a < 7; a++) {
    for (let b = 0; b < 7; b++) {
      for (let c = 0; c < 7; c++) {
        for (let d = 0; d < 7; d++) {
          if (((a * d - b * c) % 7 + 7) % 7 !== 1) continue;
          const [ca, cb, cc, cd] = canonicalize(a, b, c, d);
          const k = keyOf(ca, cb, cc, cd);
          if (indexTable[k] === -1) {
            indexTable[k] = mats.length;
            mats.push([ca, cb, cc, cd]);
          }
        }
      }
    }
  }

  return buildGroupFromTable(
    'PSL2_7',
    mats.length,
    (i, j) => {
      const [a1, b1, c1, d1] = mats[i];
      const [a2, b2, c2, d2] = mats[j];
      const a = (a1 * a2 + b1 * c2) % 7;
      const b = (a1 * b2 + b1 * d2) % 7;
      const c = (c1 * a2 + d1 * c2) % 7;
      const d = (c1 * b2 + d1 * d2) % 7;
      const [ca, cb, cc, cd] = canonicalize(a, b, c, d);
      return indexTable[keyOf(ca, cb, cc, cd)];
    },
    { isNilpotent: false, isSolvable: false, isSimple: true }
  );
}

let cachedLibrary: Map<string, FiniteGroup> | null = null;

function initLibrary(): Map<string, FiniteGroup> {
  if (cachedLibrary) return cachedLibrary;
  const groups: FiniteGroup[] = [
    generateSymmetricGroup(3, false, 'S3', true),
    generateDihedralGroup(4, 'D8'),
    generateDicyclicGroup(2, 'Q8'),
    generateDihedralGroup(5, 'D10'),
    generateSymmetricGroup(4, true, 'A4', true),
    generateDicyclicGroup(3, 'Dic3'),
    generateDihedralGroup(7, 'D14'),
    generateAffineGroup(5, [1, 2, 4, 3], 'F20'),
    generateAffineGroup(7, [1, 2, 4], 'C7xC3'),
    generateSymmetricGroup(4, false, 'S4', true),
    generateSL2F3(),
    generateSymmetricGroup(5, true, 'A5', false),
    generatePSL2F7(),
  ];
  cachedLibrary = new Map<string, FiniteGroup>();
  for (const g of groups) cachedLibrary.set(g.name, g);
  return cachedLibrary;
}

export function getReferenceFiniteGroup(name: string): FiniteGroup {
  const g = initLibrary().get(name);
  if (!g) throw new Error(`Unknown reference finite group: ${name}`);
  return g;
}

/**
 * Returns the reference finite groups whose exact Hom/Epi counts can be computed
 * rapidly in the browser for a given presentation rank.
 */
export function getReferenceGroupsForRank(rank: number): FiniteGroup[] {
  const lib = initLibrary();
  if (rank <= 2) {
    return [
      lib.get('S3')!,
      lib.get('D8')!,
      lib.get('Q8')!,
      lib.get('D10')!,
      lib.get('A4')!,
      lib.get('Dic3')!,
      lib.get('D14')!,
      lib.get('F20')!,
      lib.get('C7xC3')!,
      lib.get('S4')!,
      lib.get('SL2_3')!,
      lib.get('A5')!,
      lib.get('PSL2_7')!,
    ];
  }
  if (rank === 3) {
    return [
      lib.get('S3')!,
      lib.get('D8')!,
      lib.get('Q8')!,
      lib.get('D10')!,
      lib.get('A4')!,
      lib.get('Dic3')!,
      lib.get('D14')!,
      lib.get('F20')!,
      lib.get('C7xC3')!,
      lib.get('S4')!,
      lib.get('SL2_3')!,
      lib.get('A5')!,
    ];
  }
  if (rank === 4) {
    return [
      lib.get('S3')!,
      lib.get('D8')!,
      lib.get('Q8')!,
      lib.get('D10')!,
      lib.get('A4')!,
      lib.get('Dic3')!,
    ];
  }
  if (rank === 5) {
    return [lib.get('S3')!, lib.get('D8')!, lib.get('Q8')!];
  }
  return [];
}

interface CompiledRelators {
  /** Mapping from DFS depth 0..rank-1 -> 0-based original generator index. */
  genOrder: number[];
  /** Relators rewritten into depth-indexed signed letters (1-based depth+1) grouped by max depth. */
  relatorsByDepth: Int32Array[][];
}

function compileRelatorsForSearch(
  rank: number,
  relators: readonly SignedWord[]
): CompiledRelators {
  const relMasks: bigint[] = [];
  for (const rel of relators) {
    let mask = 0n;
    for (let i = 0; i < rel.length; i++) {
      mask |= 1n << BigInt(Math.abs(rel[i]) - 1);
    }
    relMasks.push(mask);
  }

  // Greedily pick next generator to complete shortest relators as early as possible
  const genOrder: number[] = [];
  const chosen = new Uint8Array(rank);
  let assignedMask = 0n;

  for (let d = 0; d < rank; d++) {
    let bestGen = -1;
    let bestScore = -1;
    for (let g = 0; g < rank; g++) {
      if (chosen[g]) continue;
      const gBit = 1n << BigInt(g);
      const nextMask = assignedMask | gBit;
      let score = 0;
      for (let r = 0; r < relators.length; r++) {
        if ((relMasks[r] & assignedMask) === relMasks[r]) continue;
        if ((relMasks[r] & nextMask) === relMasks[r]) {
          // Completing a relator early is huge!
          score += 10_000 + Math.max(0, 100 - relators[r].length);
        } else if ((relMasks[r] & gBit) !== 0n) {
          // Appearing in short relators is also good
          score += Math.max(1, 50 - relators[r].length);
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestGen = g;
      }
    }
    if (bestGen === -1) {
      for (let g = 0; g < rank; g++) {
        if (!chosen[g]) {
          bestGen = g;
          break;
        }
      }
    }
    chosen[bestGen] = 1;
    assignedMask |= 1n << BigInt(bestGen);
    genOrder.push(bestGen);
  }

  const genToDepth = new Int32Array(rank);
  for (let d = 0; d < rank; d++) genToDepth[genOrder[d]] = d;

  const relatorsByDepth: Int32Array[][] = Array.from({ length: rank }, () => []);
  for (const rel of relators) {
    if (rel.length === 0) continue;
    let maxD = 0;
    const encoded = new Int32Array(rel.length);
    for (let i = 0; i < rel.length; i++) {
      const l = rel[i];
      const d = genToDepth[Math.abs(l) - 1];
      if (d > maxD) maxD = d;
      encoded[i] = l > 0 ? d + 1 : -(d + 1);
    }
    relatorsByDepth[maxD].push(encoded);
  }

  return { genOrder, relatorsByDepth };
}

function checkRelators(
  rels: readonly Int32Array[],
  assigned: Uint8Array,
  mul: Uint8Array,
  inv: Uint8Array,
  order: number
): boolean {
  for (let r = 0; r < rels.length; r++) {
    const w = rels[r];
    let acc = 0;
    for (let i = 0; i < w.length; i++) {
      const l = w[i];
      const elem = l > 0 ? assigned[l - 1] : inv[assigned[-l - 1]];
      acc = mul[acc * order + elem];
    }
    if (acc !== 0) return false;
  }
  return true;
}

function generatesFullGroup(
  assigned: Uint8Array,
  rank: number,
  mul: Uint8Array,
  elemOrder: Uint8Array,
  order: number,
  seenBuf: Uint8Array,
  queueBuf: Uint8Array
): boolean {
  if (rank === 0) return order === 1;
  if (rank === 1) return elemOrder[assigned[0]] === order;
  seenBuf.fill(0);
  seenBuf[0] = 1;
  queueBuf[0] = 0;
  let head = 0;
  let tail = 1;
  while (head < tail) {
    const cur = queueBuf[head++];
    const rowOff = cur * order;
    for (let i = 0; i < rank; i++) {
      const g = assigned[i];
      if (g === 0) continue;
      const next = mul[rowOff + g];
      if (!seenBuf[next]) {
        seenBuf[next] = 1;
        queueBuf[tail++] = next;
        if (tail === order) return true;
      }
    }
  }
  return tail === order;
}

/**
 * Exact count of |Hom(G, Q)| and |Epi(G, Q)| via Aut(Q) orbit-stabilizer
 * decomposition and early relator pruning.
 */
export function countHomomorphisms(
  cp: StandardPresentation,
  group: FiniteGroup
): HomCountResult {
  const flat = flattenStandardPresentation(cp);
  const rank = flat.generators.length;
  if (rank === 0) {
    return { group, homCount: 1, epiCount: 0 };
  }

  const { relatorsByDepth } = compileRelatorsForSearch(rank, flat.relators);
  const { order, mul, inv, elemOrder, automorphisms } = group;
  const assigned = new Uint8Array(rank);
  const seenBuf = new Uint8Array(order);
  const queueBuf = new Uint8Array(order);

  let homCount = 0;
  let epiCount = 0;

  // Identity automorphism index (find once; or simply pass all indices)
  const allAutIndices = new Int32Array(automorphisms.length);
  for (let i = 0; i < automorphisms.length; i++) allAutIndices[i] = i;

  function dfs(depth: number, stab: Int32Array, weight: number): void {
    const rels = relatorsByDepth[depth];
    const isLast = depth === rank - 1;

    if (stab.length <= 1) {
      // No symmetry remaining — tight inner loop
      for (let val = 0; val < order; val++) {
        assigned[depth] = val;
        if (rels.length > 0 && !checkRelators(rels, assigned, mul, inv, order)) {
          continue;
        }
        if (isLast) {
          homCount += weight;
          if (
            generatesFullGroup(
              assigned,
              rank,
              mul,
              elemOrder,
              order,
              seenBuf,
              queueBuf
            )
          ) {
            epiCount += weight;
          }
        } else {
          dfs(depth + 1, stab, weight);
        }
      }
      return;
    }

    // Partition 0..order-1 into orbits under `stab`
    const orbVisited = new Uint8Array(order);
    for (let rep = 0; rep < order; rep++) {
      if (orbVisited[rep]) continue;

      let orbitSize = 0;
      let stabCount = 0;
      for (let i = 0; i < stab.length; i++) {
        const mapped = automorphisms[stab[i]][rep];
        if (!orbVisited[mapped]) {
          orbVisited[mapped] = 1;
          orbitSize++;
        }
        if (mapped === rep) stabCount++;
      }

      assigned[depth] = rep;
      if (rels.length > 0 && !checkRelators(rels, assigned, mul, inv, order)) {
        continue;
      }

      const nextWeight = weight * orbitSize;
      if (isLast) {
        homCount += nextWeight;
        if (
          generatesFullGroup(
            assigned,
            rank,
            mul,
            elemOrder,
            order,
            seenBuf,
            queueBuf
          )
        ) {
          epiCount += nextWeight;
        }
      } else {
        const nextStab = new Int32Array(stabCount);
        let pos = 0;
        for (let i = 0; i < stab.length; i++) {
          const idx = stab[i];
          if (automorphisms[idx][rep] === rep) {
            nextStab[pos++] = idx;
          }
        }
        dfs(depth + 1, nextStab, nextWeight);
      }
    }
  }

  dfs(0, allAutIndices, 1);
  return { group, homCount, epiCount };
}

function isTransitiveAction(
  assigned: Uint8Array,
  rank: number,
  perms: readonly Uint8Array[],
  degree: number
): boolean {
  const seen = new Uint8Array(degree);
  const queue = new Uint8Array(degree);
  seen[0] = 1;
  queue[0] = 0;
  let head = 0;
  let tail = 1;
  while (head < tail) {
    const u = queue[head++];
    for (let i = 0; i < rank; i++) {
      const next = perms[assigned[i]][u];
      if (!seen[next]) {
        seen[next] = 1;
        queue[tail++] = next;
        if (tail === degree) return true;
      }
    }
  }
  return tail === degree;
}

/**
 * Enumerates all S_n-conjugation orbits of transitive homomorphisms G -> S_n
 * for n in {3, 4} (where Aut(S_n) = Inn(S_n)).
 * Each orbit corresponds to exactly ONE conjugacy class of index-n subgroups of G,
 * with conjugacyClassSize = orbitSize / (n - 1)!.
 */
export function enumerateTransitiveActionOrbits(
  cp: StandardPresentation,
  index: 3 | 4
): TransitiveActionOrbit[] {
  const flat = flattenStandardPresentation(cp);
  const rank = flat.generators.length;
  if (rank === 0) return [];

  const group = getReferenceFiniteGroup(index === 3 ? 'S3' : 'S4');
  const perms = group.perms!;
  const degree = group.degree!;
  const factMinus1 = index === 3 ? 2 : 6;

  const { genOrder, relatorsByDepth } = compileRelatorsForSearch(
    rank,
    flat.relators
  );
  const { order, mul, inv, automorphisms } = group;
  const assigned = new Uint8Array(rank);

  const allAutIndices = new Int32Array(automorphisms.length);
  for (let i = 0; i < automorphisms.length; i++) allAutIndices[i] = i;

  const orbits: TransitiveActionOrbit[] = [];

  function recordIfTransitive(weight: number): void {
    if (!isTransitiveAction(assigned, rank, perms, degree)) return;
    // Reorder assigned back to original generator order 0..rank-1
    const genAction: number[][] = new Array(rank);
    for (let d = 0; d < rank; d++) {
      const origGen = genOrder[d];
      genAction[origGen] = Array.from(perms[assigned[d]]);
    }
    orbits.push({
      genAction,
      orbitSize: weight,
      conjugacyClassSize: Math.round(weight / factMinus1),
    });
  }

  function dfs(depth: number, stab: Int32Array, weight: number): void {
    const rels = relatorsByDepth[depth];
    const isLast = depth === rank - 1;

    if (stab.length <= 1) {
      for (let val = 0; val < order; val++) {
        assigned[depth] = val;
        if (rels.length > 0 && !checkRelators(rels, assigned, mul, inv, order)) {
          continue;
        }
        if (isLast) {
          recordIfTransitive(weight);
        } else {
          dfs(depth + 1, stab, weight);
        }
      }
      return;
    }

    const orbVisited = new Uint8Array(order);
    for (let rep = 0; rep < order; rep++) {
      if (orbVisited[rep]) continue;

      let orbitSize = 0;
      let stabCount = 0;
      for (let i = 0; i < stab.length; i++) {
        const mapped = automorphisms[stab[i]][rep];
        if (!orbVisited[mapped]) {
          orbVisited[mapped] = 1;
          orbitSize++;
        }
        if (mapped === rep) stabCount++;
      }

      assigned[depth] = rep;
      if (rels.length > 0 && !checkRelators(rels, assigned, mul, inv, order)) {
        continue;
      }

      const nextWeight = weight * orbitSize;
      if (isLast) {
        recordIfTransitive(nextWeight);
      } else {
        const nextStab = new Int32Array(stabCount);
        let pos = 0;
        for (let i = 0; i < stab.length; i++) {
          const idx = stab[i];
          if (automorphisms[idx][rep] === rep) {
            nextStab[pos++] = idx;
          }
        }
        dfs(depth + 1, nextStab, nextWeight);
      }
    }
  }

  dfs(0, allAutIndices, 1);
  return orbits;
}
