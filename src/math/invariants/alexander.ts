import { flattenStandardPresentation } from '../representation/standardId';
import type { SignedWord, StandardPresentation } from '../representation/contracts';
import { bigAbs, bigGcd, smithNormalFormWithTransform } from './snf';

/**
 * Exact Laurent polynomial in Z[t, t^-1]:
 *   p(t) = t^shift * sum_{i=0}^{coeffs.length - 1} coeffs[i] * t^i
 * Invariant: either coeffs.length === 0 (the zero polynomial), or
 * coeffs[0] !== 0n and coeffs[coeffs.length - 1] !== 0n.
 */
export interface LaurentPoly {
  shift: number;
  coeffs: bigint[];
}

export const ZERO_POLY: LaurentPoly = { shift: 0, coeffs: [] };
export const ONE_POLY: LaurentPoly = { shift: 0, coeffs: [1n] };

function normalizeLaurent(shift: number, raw: bigint[]): LaurentPoly {
  let lo = 0;
  while (lo < raw.length && raw[lo] === 0n) lo++;
  if (lo === raw.length) return ZERO_POLY;
  let hi = raw.length - 1;
  while (hi > lo && raw[hi] === 0n) hi--;
  return {
    shift: shift + lo,
    coeffs: raw.slice(lo, hi + 1),
  };
}

export function laurentAdd(a: LaurentPoly, b: LaurentPoly): LaurentPoly {
  if (a.coeffs.length === 0) return b;
  if (b.coeffs.length === 0) return a;
  const minS = Math.min(a.shift, b.shift);
  const maxE = Math.max(a.shift + a.coeffs.length, b.shift + b.coeffs.length);
  const out = new Array<bigint>(maxE - minS).fill(0n);
  const offA = a.shift - minS;
  for (let i = 0; i < a.coeffs.length; i++) out[offA + i] += a.coeffs[i];
  const offB = b.shift - minS;
  for (let i = 0; i < b.coeffs.length; i++) out[offB + i] += b.coeffs[i];
  return normalizeLaurent(minS, out);
}

export function laurentSub(a: LaurentPoly, b: LaurentPoly): LaurentPoly {
  if (b.coeffs.length === 0) return a;
  if (a.coeffs.length === 0) {
    return { shift: b.shift, coeffs: b.coeffs.map((c) => -c) };
  }
  const minS = Math.min(a.shift, b.shift);
  const maxE = Math.max(a.shift + a.coeffs.length, b.shift + b.coeffs.length);
  const out = new Array<bigint>(maxE - minS).fill(0n);
  const offA = a.shift - minS;
  for (let i = 0; i < a.coeffs.length; i++) out[offA + i] += a.coeffs[i];
  const offB = b.shift - minS;
  for (let i = 0; i < b.coeffs.length; i++) out[offB + i] -= b.coeffs[i];
  return normalizeLaurent(minS, out);
}

export function laurentMul(a: LaurentPoly, b: LaurentPoly): LaurentPoly {
  if (a.coeffs.length === 0 || b.coeffs.length === 0) return ZERO_POLY;
  const out = new Array<bigint>(a.coeffs.length + b.coeffs.length - 1).fill(0n);
  for (let i = 0; i < a.coeffs.length; i++) {
    const ai = a.coeffs[i];
    if (ai === 0n) continue;
    for (let j = 0; j < b.coeffs.length; j++) {
      out[i + j] += ai * b.coeffs[j];
    }
  }
  return normalizeLaurent(a.shift + b.shift, out);
}

// ============================================================================
// Exact Polynomial GCD in Z[t] (up to units +-t^n)
// ============================================================================

function trimPoly(p: readonly bigint[]): bigint[] {
  let hi = p.length - 1;
  while (hi >= 0 && p[hi] === 0n) hi--;
  return hi < 0 ? [] : p.slice(0, hi + 1);
}

function polyContent(p: readonly bigint[]): bigint {
  let g = 0n;
  for (let i = 0; i < p.length; i++) {
    g = bigGcd(g, p[i]);
    if (g === 1n) return 1n;
  }
  return g;
}

function normalizePositiveLeading(p: readonly bigint[]): bigint[] {
  const t = trimPoly(p);
  if (t.length === 0) return [];
  if (t[t.length - 1] < 0n) return t.map((c) => -c);
  return t;
}

function stripPowerOfT(p: readonly bigint[]): bigint[] {
  let lo = 0;
  while (lo < p.length && p[lo] === 0n) lo++;
  if (lo === p.length) return [];
  let hi = p.length - 1;
  while (hi > lo && p[hi] === 0n) hi--;
  return p.slice(lo, hi + 1);
}

function primitivePart(p: readonly bigint[]): bigint[] {
  const t = normalizePositiveLeading(p);
  if (t.length === 0) return [];
  const c = polyContent(t);
  if (c <= 1n) return t;
  return t.map((x) => x / c);
}

function pseudoRemainder(a: readonly bigint[], b: readonly bigint[]): bigint[] {
  const r = a.slice();
  const degB = b.length - 1;
  const lcB = b[degB];

  for (let k = r.length - 1; k >= degB; k--) {
    const coeff = r[k];
    if (coeff === 0n) continue;
    // Scale r by lcB and subtract coeff * t^{k - degB} * b
    const g = bigGcd(coeff, lcB);
    const scaleR = lcB / g;
    const scaleB = coeff / g;
    for (let i = 0; i < k; i++) r[i] *= scaleR;
    r[k] = 0n;
    const off = k - degB;
    for (let j = 0; j < degB; j++) {
      r[off + j] -= scaleB * b[j];
    }
  }
  return trimPoly(r);
}

/**
 * Exact GCD in Z[t, t^-1], returned as a polynomial in Z[t] with
 * nonzero constant term and positive leading coefficient (or [] for 0).
 */
export function laurentGcd(p1: readonly bigint[], p2: readonly bigint[]): bigint[] {
  const f = normalizePositiveLeading(stripPowerOfT(p1));
  const g = normalizePositiveLeading(stripPowerOfT(p2));
  if (f.length === 0) return g;
  if (g.length === 0) return f;

  const cf = polyContent(f);
  const cg = polyContent(g);
  const c = bigGcd(cf, cg);

  let a = cf > 1n ? f.map((x) => x / cf) : f;
  let b = cg > 1n ? g.map((x) => x / cg) : g;

  if (a.length < b.length) {
    const tmp = a;
    a = b;
    b = tmp;
  }

  while (b.length > 0) {
    if (b.length === 1) {
      return [c];
    }
    const rem = pseudoRemainder(a, b);
    a = b;
    b = rem.length === 0 ? [] : primitivePart(rem);
  }

  // Strip any factor of t (unit in Z[t, t^-1])
  const unitStripped = normalizePositiveLeading(stripPowerOfT(a));
  return c === 1n ? unitStripped : unitStripped.map((x) => x * c);
}

function compareNormalizedPolys(a: readonly bigint[], b: readonly bigint[]): number {
  if (a.length !== b.length) return a.length - b.length;
  for (let i = a.length - 1; i >= 0; i--) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

/**
 * Canonicalizes a polynomial in Z[t, t^-1] up to units +-t^n AND
 * the Aut(Z) = {+-1} inversion symmetry t <-> t^-1.
 */
export function canonicalizeAlexanderPoly(poly: readonly bigint[]): bigint[] {
  const p = normalizePositiveLeading(stripPowerOfT(poly));
  if (p.length === 0) return [];
  const rev = normalizePositiveLeading(p.slice().reverse());
  return compareNormalizedPolys(p, rev) <= 0 ? p : rev;
}

/**
 * Canonicalizes a tuple of Alexander polynomials (Delta_1, Delta_2, ...)
 * simultaneously under the single Aut(Z) = {+-1} orientation flip t <-> t^-1.
 */
function canonicalizeAlexanderTuple(polys: readonly (readonly bigint[])[]): bigint[][] {
  const fwd = polys.map((p) => normalizePositiveLeading(stripPowerOfT(p)));
  const rev = fwd.map((p) =>
    p.length === 0 ? [] : normalizePositiveLeading(p.slice().reverse())
  );
  for (let i = 0; i < fwd.length; i++) {
    const cmp = compareNormalizedPolys(fwd[i], rev[i]);
    if (cmp !== 0) return cmp < 0 ? fwd : rev;
  }
  return fwd;
}

export function formatAlexanderPoly(poly: readonly bigint[]): string {
  if (poly.length === 0) return '0';
  const deg = poly.length - 1;
  const parts: string[] = [];

  for (let d = deg; d >= 0; d--) {
    const c = poly[d];
    if (c === 0n) continue;
    const absC = bigAbs(c);
    const sign = c < 0n ? '-' : '+';

    let term = '';
    if (d === 0) {
      term = absC.toString();
    } else if (d === 1) {
      term = absC === 1n ? 't' : `${absC.toString()}t`;
    } else {
      term = absC === 1n ? `t^${d}` : `${absC.toString()}t^${d}`;
    }

    if (parts.length === 0) {
      parts.push(c < 0n ? `-${term}` : term);
    } else {
      parts.push(` ${sign} ${term}`);
    }
  }

  return parts.join('');
}

// ============================================================================
// Fox Free Calculus & Elementary Ideal Minors
// ============================================================================

function computeFoxJacobian(
  rank: number,
  relators: readonly SignedWord[],
  epsilon: readonly number[]
): LaurentPoly[][] {
  return relators.map((rel) => {
    const maps: Map<number, bigint>[] = Array.from(
      { length: rank },
      () => new Map<number, bigint>()
    );
    let prefixExp = 0;

    for (let i = 0; i < rel.length; i++) {
      const l = rel[i];
      if (l > 0) {
        const g = l - 1;
        const m = maps[g];
        m.set(prefixExp, (m.get(prefixExp) ?? 0n) + 1n);
        prefixExp += epsilon[g];
      } else {
        const g = -l - 1;
        prefixExp -= epsilon[g];
        const m = maps[g];
        m.set(prefixExp, (m.get(prefixExp) ?? 0n) - 1n);
      }
    }

    return maps.map((m) => {
      let minE = Number.POSITIVE_INFINITY;
      let maxE = Number.NEGATIVE_INFINITY;
      for (const [e, v] of m.entries()) {
        if (v !== 0n) {
          if (e < minE) minE = e;
          if (e > maxE) maxE = e;
        }
      }
      if (!Number.isFinite(minE)) return ZERO_POLY;
      const coeffs = new Array<bigint>(maxE - minE + 1).fill(0n);
      for (const [e, v] of m.entries()) {
        if (v !== 0n) coeffs[e - minE] = v;
      }
      return normalizeLaurent(minE, coeffs);
    });
  });
}

function laurentDet(mat: LaurentPoly[][]): LaurentPoly {
  const n = mat.length;
  if (n === 0) return ONE_POLY;
  if (n === 1) return mat[0][0];
  if (n === 2) {
    return laurentSub(
      laurentMul(mat[0][0], mat[1][1]),
      laurentMul(mat[0][1], mat[1][0])
    );
  }
  if (n === 3) {
    const m0 = laurentMul(
      mat[0][0],
      laurentSub(laurentMul(mat[1][1], mat[2][2]), laurentMul(mat[1][2], mat[2][1]))
    );
    const m1 = laurentMul(
      mat[0][1],
      laurentSub(laurentMul(mat[1][0], mat[2][2]), laurentMul(mat[1][2], mat[2][0]))
    );
    const m2 = laurentMul(
      mat[0][2],
      laurentSub(laurentMul(mat[1][0], mat[2][1]), laurentMul(mat[1][1], mat[2][0]))
    );
    return laurentAdd(laurentSub(m0, m1), m2);
  }

  let acc = ZERO_POLY;
  for (let c = 0; c < n; c++) {
    const entry = mat[0][c];
    if (entry.coeffs.length === 0) continue;
    const sub: LaurentPoly[][] = [];
    for (let r = 1; r < n; r++) {
      const row: LaurentPoly[] = [];
      for (let j = 0; j < n; j++) {
        if (j !== c) row.push(mat[r][j]);
      }
      sub.push(row);
    }
    const term = laurentMul(entry, laurentDet(sub));
    acc = c % 2 === 0 ? laurentAdd(acc, term) : laurentSub(acc, term);
  }
  return acc;
}

function combinations(n: number, k: number): number[][] {
  const res: number[][] = [];
  const cur: number[] = [];
  function dfs(start: number): void {
    if (cur.length === k) {
      res.push(cur.slice());
      return;
    }
    for (let i = start; i <= n - (k - cur.length); i++) {
      cur.push(i);
      dfs(i + 1);
      cur.pop();
    }
  }
  dfs(0);
  return res;
}

export interface AlexanderResult {
  /** Canonicalized Alexander polynomials [Delta_1(t), Delta_2(t), ...], trailing 1s trimmed. */
  polynomials: string[];
  /** Formatted string representation for invariant display and comparison. */
  formatted: string;
}

/**
 * Computes the canonical Alexander polynomial(s) Delta_1(t), Delta_2(t), ...
 * via Fox free calculus whenever G^ab has Betti number b_1 = 1.
 * Returns null if b_1 != 1 or if the minor count exceeds safety limits.
 */
export function computeAlexanderPolynomials(
  cp: StandardPresentation
): AlexanderResult | null {
  const flat = flattenStandardPresentation(cp);
  const rank = flat.generators.length;
  if (rank === 0) return null;

  const abMatrix = flat.relators.map((rel) => {
    const row = new Array<bigint>(rank).fill(0n);
    for (let i = 0; i < rel.length; i++) {
      const l = rel[i];
      row[Math.abs(l) - 1] += l > 0 ? 1n : -1n;
    }
    return row;
  });

  const { diag, V } = smithNormalFormWithTransform(abMatrix, rank);
  const freeRank = rank - diag.length;
  if (freeRank !== 1) return null;

  // Rank 1 with b_1 = 1 is Z: Delta_1(t) = 1
  if (rank === 1) {
    return { polynomials: ['1'], formatted: '1' };
  }

  const freeCol = rank - 1;
  const epsilon: number[] = [];
  for (let g = 0; g < rank; g++) {
    const v = V[g][freeCol];
    if (bigAbs(v) > 1_000_000n) return null;
    epsilon.push(Number(v));
  }

  const m = flat.relators.length;
  const J = computeFoxJacobian(rank, flat.relators, epsilon);

  const rawDeltas: bigint[][] = [];
  for (let k = 1; k < rank; k++) {
    const minorSize = rank - k;
    if (minorSize > m) {
      rawDeltas.push([]);
      continue;
    }
    if (minorSize > 5) return null;

    const rowCombs = combinations(m, minorSize);
    const colCombs = combinations(rank, minorSize);
    if (rowCombs.length * colCombs.length > 600) return null;

    let gcdPoly: bigint[] = [];
    outer: for (const rows of rowCombs) {
      for (const cols of colCombs) {
        const sub: LaurentPoly[][] = rows.map((r) => cols.map((c) => J[r][c]));
        const det = laurentDet(sub);
        if (det.coeffs.length === 0) continue;
        gcdPoly = laurentGcd(gcdPoly, det.coeffs);
        if (gcdPoly.length === 1 && gcdPoly[0] === 1n) {
          break outer;
        }
      }
    }

    rawDeltas.push(normalizePositiveLeading(stripPowerOfT(gcdPoly)));
  }

  // Drop trailing '1's (keeping at least Delta_1) for presentation-rank independence
  while (
    rawDeltas.length > 1 &&
    rawDeltas[rawDeltas.length - 1].length === 1 &&
    rawDeltas[rawDeltas.length - 1][0] === 1n
  ) {
    rawDeltas.pop();
  }

  const deltas = canonicalizeAlexanderTuple(rawDeltas).map(formatAlexanderPoly);

  const formatted =
    deltas.length === 1
      ? deltas[0]
      : deltas.map((d, idx) => `Δ${idx + 1}=${d}`).join('; ');

  return { polynomials: deltas, formatted };
}
