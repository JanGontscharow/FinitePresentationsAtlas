import { flattenStandardPresentation } from '../representation/standardId';
import type { GeneratorMap, SignedWord, StandardPresentation } from '../representation/contracts';
import { cyclicallyReduce, substituteWord } from '../representation/freeGroup';
import {
  formatAbelianGroup,
  smithNormalFormDiagonal,
  smithNormalFormWithTransform,
} from './snf';

export interface LcsFactor2Result {
  freeRank: number;
  torsionFactors: bigint[];
  formatted: string;
  isTrivial: boolean;
}

export interface ExponentPCentralSeriesEntry {
  prime: number;
  /** Dimensions [dim_{F_p}(P_0/P_1), dim_{F_p}(P_1/P_2)]. */
  dims: [number, number];
}

export interface ExponentPCentralSeriesResult {
  entries: ExponentPCentralSeriesEntry[];
  /** Canonical formatted fingerprint, e.g. "p=2:(2,1); p=3:(0,0); p=5:(0,0)". */
  formatted: string;
}

/**
 * Element of the class-2 free nilpotent group F_2 = F(x_1, ..., x_r) / gamma_3(F)
 * in Hall normal form:
 *   x_1^{a_1} ... x_r^{a_r} * prod_{0 <= i < j < r} [x_i, x_j]^{b_{i,j}}
 * where [u, v] = u^{-1} v^{-1} u v and x_j^q x_i^p = x_i^p x_j^q [x_i, x_j]^{-p*q}.
 */
interface HallClass2Element {
  a: bigint[];
  b: bigint[];
}

function pairIndex(r: number, i: number, j: number): number {
  // 0 <= i < j < r mapped to 0 .. r*(r-1)/2 - 1
  return (i * (2 * r - i - 1)) / 2 + (j - i - 1);
}

function evalWordInFreeClass2(word: SignedWord, r: number): HallClass2Element {
  const numPairs = (r * (r - 1)) / 2;
  const a = new Array<bigint>(r).fill(0n);
  const b = new Array<bigint>(numPairs).fill(0n);

  for (let idx = 0; idx < word.length; idx++) {
    const l = word[idx];
    const g = Math.abs(l) - 1;
    const s = l > 0 ? 1n : -1n;
    // Right-multiplying by x_g^s moves x_g^s left past x_j^{a_j} for all j > g:
    //   x_j^{a_j} x_g^s = x_g^s x_j^{a_j} c_{g,j}^{-a_j * s}
    for (let j = g + 1; j < r; j++) {
      if (a[j] !== 0n) {
        b[pairIndex(r, g, j)] -= a[j] * s;
      }
    }
    a[g] += s;
  }

  return { a, b };
}

function hallClass2Mul(
  u: HallClass2Element,
  v: HallClass2Element,
  r: number
): HallClass2Element {
  const numPairs = (r * (r - 1)) / 2;
  const a = new Array<bigint>(r);
  for (let i = 0; i < r; i++) a[i] = u.a[i] + v.a[i];

  const b = new Array<bigint>(numPairs);
  let p = 0;
  for (let i = 0; i < r; i++) {
    const vi = v.a[i];
    for (let j = i + 1; j < r; j++) {
      b[p] = u.b[p] + v.b[p] - u.a[j] * vi;
      p++;
    }
  }
  return { a, b };
}

function hallClass2Pow(
  u: HallClass2Element,
  n: bigint,
  r: number
): HallClass2Element {
  const numPairs = (r * (r - 1)) / 2;
  const a = new Array<bigint>(r);
  for (let i = 0; i < r; i++) a[i] = n * u.a[i];

  // Holds for all integers n (positive, zero, and negative):
  //   (a, b)^n = (n*a, n*b - (n*(n-1)/2) * vec_{i<j}(a_j * a_i))
  const tri = (n * (n - 1n)) / 2n;
  const b = new Array<bigint>(numPairs);
  let p = 0;
  for (let i = 0; i < r; i++) {
    const ai = u.a[i];
    for (let j = i + 1; j < r; j++) {
      b[p] = n * u.b[p] - tri * u.a[j] * ai;
      p++;
    }
  }
  return { a, b };
}

function hallClass2Identity(r: number): HallClass2Element {
  const numPairs = (r * (r - 1)) / 2;
  return {
    a: new Array<bigint>(r).fill(0n),
    b: new Array<bigint>(numPairs).fill(0n),
  };
}

/**
 * Computes the exact integral Lower Central Series factor gamma_2(G) / gamma_3(G)
 * (the commutator subgroup of the class-2 nilpotent quotient G / gamma_3(G)).
 *
 * Mathematical basis:
 *   Let F_2 = F / gamma_3(F) and K = <<w_1, ..., w_m>>_{F_2}.
 *   Let C = span_Z{ [w_k, x_l] } <= gamma_2(F_2).
 *   In F_2 / C every w_k is central, so Phi: Z^m -> F_2 / C sending
 *   n -> prod_k w_k^{n_k} mod C is a surjective group homomorphism onto K / C.
 *   Hence K cap gamma_2(F_2) = C + Phi(ker_Z(A^T)), and
 *     gamma_2(G) / gamma_3(G) ~= gamma_2(F_2) / (K cap gamma_2(F_2)).
 */
export function computeLcsFactor2(
  cp: StandardPresentation,
  maxRank = 16
): LcsFactor2Result | null {
  const flat = flattenStandardPresentation(cp);
  const r = flat.generators.length;
  if (r <= 1) {
    return { freeRank: 0, torsionFactors: [], formatted: '0', isTrivial: true };
  }
  if (r > maxRank) return null;

  const m = flat.relators.length;
  const numPairs = (r * (r - 1)) / 2;

  if (m === 0) {
    return {
      freeRank: numPairs,
      torsionFactors: [],
      formatted: formatAbelianGroup(numPairs, []),
      isTrivial: false,
    };
  }

  const hallRels = flat.relators.map((w) => evalWordInFreeClass2(w, r));
  const relRows: bigint[][] = [];

  // 1) Central commutators [w_k, x_l] = a^(k) ^ e_l
  for (let k = 0; k < m; k++) {
    const ak = hallRels[k].a;
    for (let l = 0; l < r; l++) {
      const row = new Array<bigint>(numPairs).fill(0n);
      let nonZero = false;
      for (let i = 0; i < l; i++) {
        if (ak[i] !== 0n) {
          row[pairIndex(r, i, l)] = ak[i];
          nonZero = true;
        }
      }
      for (let j = l + 1; j < r; j++) {
        if (ak[j] !== 0n) {
          row[pairIndex(r, l, j)] = -ak[j];
          nonZero = true;
        }
      }
      if (nonZero) relRows.push(row);
    }
  }

  // 2) Image of Z-basis of ker_Z(A^T) under Phi(n) = prod_k w_k^{n_k}
  //    A^T is r x m with entry (g, k) = a^(k)_g.
  const AT: bigint[][] = Array.from({ length: r }, (_, g) =>
    Array.from({ length: m }, (_, k) => hallRels[k].a[g])
  );
  const { diag, V } = smithNormalFormWithTransform(AT, m);
  const rankA = diag.length;

  for (let col = rankA; col < m; col++) {
    let prod = hallClass2Identity(r);
    for (let k = 0; k < m; k++) {
      const exp = V[k][col];
      if (exp !== 0n) {
        prod = hallClass2Mul(prod, hallClass2Pow(hallRels[k], exp, r), r);
      }
    }
    if (prod.b.some((v) => v !== 0n)) {
      relRows.push(prod.b);
    }
  }

  const snfDiag = smithNormalFormDiagonal(relRows);
  const freeRank = numPairs - snfDiag.length;
  const torsionFactors = snfDiag.filter((d) => d > 1n);
  const formatted = formatAbelianGroup(freeRank, torsionFactors);
  return {
    freeRank,
    torsionFactors,
    formatted,
    isTrivial: freeRank === 0 && torsionFactors.length === 0,
  };
}

function isPrime(n: number): boolean {
  if (!Number.isInteger(n) || n < 2) return false;
  if (n % 2 === 0) return n === 2;
  for (let d = 3; d * d <= n; d += 2) {
    if (n % d === 0) return false;
  }
  return true;
}

function modP(x: bigint, p: number): number {
  const bp = BigInt(p);
  const r = Number(x % bp);
  return r < 0 ? r + p : r;
}

function modInvP(a: number, p: number): number {
  // Works for any small prime p (2, 3, 5, 7, ...)
  let t = 0;
  let newT = 1;
  let r = p;
  let newR = ((a % p) + p) % p;
  while (newR !== 0) {
    const q = Math.floor(r / newR);
    [t, newT] = [newT, t - q * newT];
    [r, newR] = [newR, r - q * newR];
  }
  return t < 0 ? t + p : t;
}

/**
 * Computes RREF of an rows x cols matrix over F_p and returns its rank and
 * a basis of its right nullspace ker_{F_p}(M).
 */
function rrefAndNullspaceModP(
  matrix: number[][],
  cols: number,
  p: number
): { rank: number; nullspaceBasis: number[][] } {
  const rows = matrix.length;
  const M = matrix.map((row) => row.slice());
  const pivotCols: number[] = [];
  const isPivotCol = new Uint8Array(cols);
  let r = 0;

  for (let c = 0; c < cols && r < rows; c++) {
    let pivot = -1;
    for (let i = r; i < rows; i++) {
      if (M[i][c] !== 0) {
        pivot = i;
        break;
      }
    }
    if (pivot === -1) continue;

    if (pivot !== r) {
      const tmp = M[r];
      M[r] = M[pivot];
      M[pivot] = tmp;
    }

    const inv = modInvP(M[r][c], p);
    if (inv !== 1) {
      for (let j = c; j < cols; j++) {
        M[r][j] = (M[r][j] * inv) % p;
      }
    }

    for (let i = 0; i < rows; i++) {
      if (i !== r && M[i][c] !== 0) {
        const factor = M[i][c];
        for (let j = c; j < cols; j++) {
          M[i][j] = (M[i][j] - factor * M[r][j] + p * p) % p;
        }
      }
    }

    pivotCols.push(c);
    isPivotCol[c] = 1;
    r++;
  }

  const nullspaceBasis: number[][] = [];
  for (let c = 0; c < cols; c++) {
    if (isPivotCol[c]) continue;
    const vec = new Array<number>(cols).fill(0);
    vec[c] = 1;
    for (let i = 0; i < pivotCols.length; i++) {
      const pc = pivotCols[i];
      if (M[i][c] !== 0) {
        vec[pc] = (p - M[i][c]) % p;
      }
    }
    nullspaceBasis.push(vec);
  }

  return { rank: r, nullspaceBasis };
}

function rankModP(rows: number[][], cols: number, p: number): number {
  if (rows.length === 0 || cols === 0) return 0;
  const M = rows.map((row) => row.slice());
  let r = 0;
  for (let c = 0; c < cols && r < M.length; c++) {
    let pivot = -1;
    for (let i = r; i < M.length; i++) {
      if (M[i][c] !== 0) {
        pivot = i;
        break;
      }
    }
    if (pivot === -1) continue;
    if (pivot !== r) {
      const tmp = M[r];
      M[r] = M[pivot];
      M[pivot] = tmp;
    }
    const inv = modInvP(M[r][c], p);
    for (let i = r + 1; i < M.length; i++) {
      if (M[i][c] !== 0) {
        const factor = (M[i][c] * inv) % p;
        for (let j = c; j < cols; j++) {
          M[i][j] = (M[i][j] - factor * M[r][j] + p * p) % p;
        }
      }
    }
    r++;
  }
  return r;
}

/**
 * Computes exact F_p-dimensions [dim(P_0/P_1), dim(P_1/P_2)] of the lower
 * exponent-p central series P_0 = G, P_{i+1} = [P_i, G] P_i^p for a prime p.
 *
 * Mathematical basis:
 *   F / P_2(F) = F_2 / ((p^2 Z)^r x (p Z)^{r choose 2}), where
 *   P_1(F) / P_2(F) ~= F_p^{r + (r choose 2)} is central and elementary abelian.
 *   For relators w_1, ..., w_m, K_p cap P_1(F/P_2(F)) is spanned over F_p by:
 *     1) central commutators [w_k, x_l] = (0, a^(k) ^ e_l mod p),
 *     2) p-th powers w_k^p = (a^(k) mod p, -C(p,2) * vec_{i<j}(a^(k)_j a^(k)_i) mod p),
 *     3) kernel products prod_k w_k^{v_k} for a basis {v} of ker_{F_p}(A^T mod p).
 */
export function computeExponentPCentralSeriesForPrime(
  cp: StandardPresentation,
  p: number,
  maxRank = 20
): ExponentPCentralSeriesEntry | null {
  if (!isPrime(p)) {
    throw new RangeError(
      `computeExponentPCentralSeriesForPrime requires a prime p >= 2, got ${p}`
    );
  }
  const flat = flattenStandardPresentation(cp);
  const r = flat.generators.length;
  if (r === 0) return { prime: p, dims: [0, 0] };
  if (r > maxRank) return null;

  const m = flat.relators.length;
  const numPairs = (r * (r - 1)) / 2;
  const p1Dim = r + numPairs;

  if (m === 0) {
    return { prime: p, dims: [r, p1Dim] };
  }

  const hallRels = flat.relators.map((w) => evalWordInFreeClass2(w, r));

  // A^T mod p (r x m)
  const ATmodP: number[][] = Array.from({ length: r }, (_, g) =>
    Array.from({ length: m }, (_, k) => modP(hallRels[k].a[g], p))
  );
  const { rank: rankA, nullspaceBasis } = rrefAndNullspaceModP(ATmodP, m, p);
  const d1 = r - rankA;
  if (d1 === 0) {
    // If P_0/P_1 = 0 then P_0 = P_1 = P_2 = ...
    return { prime: p, dims: [0, 0] };
  }

  const relRows: number[][] = [];

  // 1) Central commutators [w_k, x_l] in P_1/P_2
  for (let k = 0; k < m; k++) {
    const ak = hallRels[k].a;
    for (let l = 0; l < r; l++) {
      const row = new Array<number>(p1Dim).fill(0);
      let nonZero = false;
      for (let i = 0; i < l; i++) {
        const val = modP(ak[i], p);
        if (val !== 0) {
          row[r + pairIndex(r, i, l)] = val;
          nonZero = true;
        }
      }
      for (let j = l + 1; j < r; j++) {
        const val = modP(-ak[j], p);
        if (val !== 0) {
          row[r + pairIndex(r, l, j)] = val;
          nonZero = true;
        }
      }
      if (nonZero) relRows.push(row);
    }
  }

  // 2) p-th powers w_k^p in P_1/P_2
  const bp = BigInt(p);
  const triModP = ((p * (p - 1)) / 2) % p; // 1 for p=2, 0 for all odd primes
  for (let k = 0; k < m; k++) {
    const ak = hallRels[k].a;
    const row = new Array<number>(p1Dim).fill(0);
    let nonZero = false;
    for (let i = 0; i < r; i++) {
      const val = modP(ak[i], p);
      if (val !== 0) {
        row[i] = val;
        nonZero = true;
      }
    }
    if (triModP !== 0) {
      let idx = 0;
      for (let i = 0; i < r; i++) {
        const ai = modP(ak[i], p);
        for (let j = i + 1; j < r; j++) {
          if (ai !== 0) {
            const aj = modP(ak[j], p);
            if (aj !== 0) {
              const v = (p - ((triModP * aj * ai) % p)) % p;
              if (v !== 0) {
                row[r + idx] = v;
                nonZero = true;
              }
            }
          }
          idx++;
        }
      }
    }
    if (nonZero) relRows.push(row);
  }

  // 3) Kernel products prod_k w_k^{v_k} for v in basis of ker_{F_p}(A^T mod p)
  for (const vec of nullspaceBasis) {
    let prod = hallClass2Identity(r);
    for (let k = 0; k < m; k++) {
      const exp = vec[k];
      if (exp !== 0) {
        prod = hallClass2Mul(prod, hallClass2Pow(hallRels[k], BigInt(exp), r), r);
      }
    }
    const row = new Array<number>(p1Dim).fill(0);
    let nonZero = false;
    for (let i = 0; i < r; i++) {
      // prod.a[i] is guaranteed divisible by p since vec is in ker_{F_p}(A^T)
      const val = modP(prod.a[i] / bp, p);
      if (val !== 0) {
        row[i] = val;
        nonZero = true;
      }
    }
    for (let idx = 0; idx < numPairs; idx++) {
      const val = modP(prod.b[idx], p);
      if (val !== 0) {
        row[r + idx] = val;
        nonZero = true;
      }
    }
    if (nonZero) relRows.push(row);
  }

  const rk2 = rankModP(relRows, p1Dim, p);
  const d2 = p1Dim - rk2;
  return { prime: p, dims: [d1, d2] };
}

/**
 * Computes the lower exponent-p central series class-2 dimension fingerprint
 * across primes p = 2, 3, 5.
 */
export function computeExponentPCentralSeries(
  cp: StandardPresentation,
  primes: readonly number[] = [2, 3, 5]
): ExponentPCentralSeriesResult | null {
  const entries: ExponentPCentralSeriesEntry[] = [];
  for (const p of primes) {
    const entry = computeExponentPCentralSeriesForPrime(cp, p);
    if (!entry) return null;
    entries.push(entry);
  }
  const formatted = entries
    .map((e) => `p=${e.prime}:(${e.dims[0]},${e.dims[1]})`)
    .join('; ');
  return { entries, formatted };
}

const NIELSEN_F2_CYCLIC_MOVES: readonly GeneratorMap[] = [
  { 1: [1, 2], 2: [2] },
  { 1: [1, -2], 2: [2] },
  { 1: [1], 2: [2, 1] },
  { 1: [1], 2: [2, -1] },
];

/**
 * Decides whether a word `word` in the rank-2 free group F_2 = F(a, b) is primitive
 * (part of a free basis of F_2) via Whitehead's Peak Reduction Theorem (1936).
 *
 * In F_2, every Type II Whitehead automorphism acts on cyclic words identically to
 * one of the 4 elementary Nielsen moves {a -> a b^±1, b -> b a^±1} (left multiplications
 * differ only by inner conjugation, which preserves cyclic words). Thus a non-empty
 * cyclically reduced word in F_2 is primitive iff greedy strictly cyclic-length-reducing
 * elementary Nielsen moves reduce it to length 1.
 */
export function isPrimitiveInF2(word: SignedWord): boolean {
  for (let i = 0; i < word.length; i++) {
    const g = Math.abs(word[i]);
    if (g < 1 || g > 2) {
      throw new RangeError(
        `isPrimitiveInF2 expects generator indices in {1, 2}, got ${g}`
      );
    }
  }
  let cur = cyclicallyReduce(word);
  if (cur.length === 0) return false;
  while (cur.length > 1) {
    let best = cur;
    for (const mv of NIELSEN_F2_CYCLIC_MOVES) {
      const cand = cyclicallyReduce(substituteWord(cur, mv));
      if (cand.length < best.length) {
        best = cand;
      }
    }
    if (best.length === cur.length) {
      return false;
    }
    cur = best;
  }
  return cur.length === 1;
}
