import {
  buildStandardPresentation,
  flattenStandardPresentation,
} from '../representation/standardId';
import type {
  InvariantRecord,
  SignedWord,
  StandardPresentation,
} from '../representation/contracts';
import { smithNormalFormWithTransform } from './snf';

export interface AbelianizationSummary {
  freeRank: number;
  torsionFactors: bigint[];
  formatted: string;
  isTrivial: boolean;
}

export interface ProperPowerTorsionWitness {
  root: SignedWord;
  exponent: number;
}

function modPow(base: bigint, exp: bigint, mod: bigint): bigint {
  let result = 1n;
  let b = ((base % mod) + mod) % mod;
  let e = exp;
  while (e > 0n) {
    if ((e & 1n) === 1n) result = (result * b) % mod;
    b = (b * b) % mod;
    e >>= 1n;
  }
  return result;
}

const SMALL_PRIMES: readonly bigint[] = [
  2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n,
];

/**
 * Exact deterministic primality check for BigInt integers up to 3.317e24
 * (using the proven deterministic 12-base Miller-Rabin set).
 * Returns null if n exceeds the deterministic bound so callers never make
 * probabilistic deductions.
 */
export function isPrimeExactBigInt(n: bigint): boolean | null {
  if (n < 2n) return false;
  for (const p of SMALL_PRIMES) {
    if (n === p) return true;
    if (n % p === 0n) return false;
  }
  if (n < 41n * 41n) return true;
  // Deterministic bound for bases 2..37 is > 3.317 * 10^24
  if (n >= 3_317_044_064_679_887_385_961_981n) return null;

  let d = n - 1n;
  let s = 0;
  while ((d & 1n) === 0n) {
    d >>= 1n;
    s++;
  }

  for (const a of SMALL_PRIMES) {
    if (a >= n) continue;
    let x = modPow(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    let composite = true;
    for (let r = 1; r < s; r++) {
      x = (x * x) % n;
      if (x === n - 1n) {
        composite = false;
        break;
      }
    }
    if (composite) return false;
  }
  return true;
}

/**
 * Returns the exact finite order of the abelianization if finite (freeRank === 0),
 * or null if infinite.
 */
export function abelianizationFiniteOrder(ab: AbelianizationSummary): bigint | null {
  if (ab.freeRank > 0) return null;
  let ord = 1n;
  for (const d of ab.torsionFactors) ord *= d;
  return ord;
}

/**
 * Parses a positive leading integer order from a `finite` ProvenTrue invariant value
 * (e.g., "6 (S₃)" -> 6n, "2" -> 2n, "1" -> 1n). Returns null if unparseable.
 */
function parseFiniteOrderValue(value?: string): bigint | null {
  if (!value) return null;
  const m = value.trim().match(/^(\d+)/);
  if (!m) return null;
  try {
    const parsed = BigInt(m[1]);
    return parsed >= 1n ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Checks whether a presentation has a proper-power relator r = w^k (k >= 2)
 * whose root w maps to a non-zero element of the abelianization G/[G,G].
 *
 * Soundness: if r = w^k is a relator, then w^k = 1 in G. If pi(w) != 0 in G^ab,
 * then w != 1 in G, so w is a provably non-trivial torsion element of order dividing k.
 * (Crucially, torsion in G^ab alone does NOT imply torsion in G — e.g. the Klein bottle
 * group <a, b | a^2 b^2> has 2-torsion in G^ab yet is torsion-free.)
 */
export function findProperPowerTorsionWitness(
  cp: StandardPresentation
): ProperPowerTorsionWitness | null {
  const flat = flattenStandardPresentation(cp);
  const rank = flat.generators.length;
  if (rank === 0 || rank > 24 || flat.relators.length === 0) return null;

  const candidates: ProperPowerTorsionWitness[] = [];
  for (const rel of flat.relators) {
    const len = rel.length;
    if (len < 2) continue;
    for (let period = 1; period <= len / 2; period++) {
      if (len % period !== 0) continue;
      let periodic = true;
      for (let i = period; i < len; i++) {
        if (rel[i] !== rel[i % period]) {
          periodic = false;
          break;
        }
      }
      if (periodic) {
        candidates.push({
          root: rel.slice(0, period),
          exponent: len / period,
        });
        break;
      }
    }
  }

  if (candidates.length === 0) return null;

  const matrix: bigint[][] = flat.relators.map((rel) => {
    const row = new Array<bigint>(rank).fill(0n);
    for (let i = 0; i < rel.length; i++) {
      const l = rel[i];
      row[Math.abs(l) - 1] += l > 0 ? 1n : -1n;
    }
    return row;
  });

  const { diag, V } = smithNormalFormWithTransform(matrix, rank);
  const s = diag.length;

  for (const cand of candidates) {
    const vec = new Array<bigint>(rank).fill(0n);
    for (let i = 0; i < cand.root.length; i++) {
      const l = cand.root[i];
      vec[Math.abs(l) - 1] += l > 0 ? 1n : -1n;
    }

    // Image of vec in Z/d_1 x ... x Z/d_s x Z^{rank-s} is vec * V.
    let nonZero = false;
    for (let col = 0; col < rank; col++) {
      let sum = 0n;
      for (let r = 0; r < rank; r++) {
        if (vec[r] !== 0n && V[r][col] !== 0n) {
          sum += vec[r] * V[r][col];
        }
      }
      if (col < s) {
        if (sum % diag[col] !== 0n) {
          nonZero = true;
          break;
        }
      } else if (sum !== 0n) {
        nonZero = true;
        break;
      }
    }

    if (nonZero) return cand;
  }

  return null;
}

function formatFreeRank(r: number): string {
  return r === 0 ? 'Rank 0 (F₀ = {1})' : r === 1 ? 'Rank 1 (F₁ ≅ ℤ)' : `Rank ${r} (F_${r})`;
}

/**
 * Applies sound free-product structural theorems to disconnected presentations
 * G = G_1 * G_2 * ... * G_k (k >= 2).
 */
export function applyFreeProductDeductions(
  cp: StandardPresentation,
  byProp: Map<string, InvariantRecord>,
  computeComponentInvariants: (singleComp: StandardPresentation) => InvariantRecord[]
): void {
  if (cp.isTrivial || cp.isConnected || cp.components.length < 2) return;

  const setIfMissing = (rec: InvariantRecord): void => {
    const existing = byProp.get(rec.property);
    if (!existing || existing.status === 'Unknown') {
      byProp.set(rec.property, rec);
    }
  };

  const compMaps = cp.components.map((comp) => {
    const single = buildStandardPresentation([comp]);
    const recs = computeComponentInvariants(single);
    const map = new Map<string, InvariantRecord>();
    for (const r of recs) map.set(r.property, r);
    return { comp, map };
  });

  const allTrue = (prop: string): boolean =>
    compMaps.every(({ map }) => map.get(prop)?.status === 'ProvenTrue');
  const anyFalse = (prop: string): boolean =>
    compMaps.some(({ map }) => map.get(prop)?.status === 'ProvenFalse');

  // Componentwise closure for free products
  if (allTrue('hyperbolic')) {
    setIfMissing({
      property: 'hyperbolic',
      status: 'ProvenTrue',
      value: 'Free product of hyperbolic factors',
      proofMethod: 'free_product_closure',
    });
  } else if (anyFalse('hyperbolic')) {
    // Free factors are retracts (quasi-isometrically embedded), so any non-hyperbolic factor obstructs hyperbolicity.
    setIfMissing({
      property: 'hyperbolic',
      status: 'ProvenFalse',
      value: 'Contains a non-hyperbolic free factor (retract)',
      proofMethod: 'free_product_closure',
    });
  }

  if (allTrue('cat0')) {
    setIfMissing({
      property: 'cat0',
      status: 'ProvenTrue',
      value: 'Free product of CAT(0) factors',
      proofMethod: 'free_product_closure',
    });
  }

  if (allTrue('residually_finite')) {
    setIfMissing({
      property: 'residually_finite',
      status: 'ProvenTrue',
      value: 'Free product of residually finite factors (Gruenberg)',
      proofMethod: 'free_product_closure',
    });
  } else if (anyFalse('residually_finite')) {
    setIfMissing({
      property: 'residually_finite',
      status: 'ProvenFalse',
      value: 'Contains a non-residually-finite free factor',
      proofMethod: 'free_product_closure',
    });
  }

  if (allTrue('torsion_free')) {
    setIfMissing({
      property: 'torsion_free',
      status: 'ProvenTrue',
      value: 'Free product of torsion-free factors (Kurosh)',
      proofMethod: 'free_product_closure',
    });
  } else if (anyFalse('torsion_free')) {
    setIfMissing({
      property: 'torsion_free',
      status: 'ProvenFalse',
      value: 'Contains a free factor with torsion',
      proofMethod: 'free_product_closure',
    });
  }

  if (allTrue('hopfian')) {
    setIfMissing({
      property: 'hopfian',
      status: 'ProvenTrue',
      value: 'Free product of finitely generated Hopfian factors (Dey–Neumann)',
      proofMethod: 'free_product_closure',
    });
  }

  // Nisnewitsch (1940): free product of groups linear over characteristic-0 fields is linear over char 0.
  const allChar0Linear = compMaps.every(
    ({ map }) =>
      map.get('finite')?.status === 'ProvenTrue' ||
      map.get('free')?.status === 'ProvenTrue' ||
      map.get('abelian')?.status === 'ProvenTrue' ||
      map.get('nilpotent')?.status === 'ProvenTrue'
  );
  if (allChar0Linear) {
    setIfMissing({
      property: 'linear',
      status: 'ProvenTrue',
      value: 'Free product of characteristic-0 linear factors (Nisnewitsch)',
      proofMethod: 'free_product_closure',
    });
  } else if (anyFalse('linear')) {
    setIfMissing({
      property: 'linear',
      status: 'ProvenFalse',
      value: 'Contains a non-linear free factor',
      proofMethod: 'free_product_closure',
    });
  }

  if (anyFalse('amenable')) {
    setIfMissing({
      property: 'amenable',
      status: 'ProvenFalse',
      value: 'Contains a non-amenable free factor',
      proofMethod: 'free_product_closure',
    });
  }

  if (anyFalse('finite_exponent')) {
    setIfMissing({
      property: 'finite_exponent',
      status: 'ProvenFalse',
      value: 'Contains a free factor without finite exponent',
      proofMethod: 'free_product_closure',
    });
  }

  // Non-trivial free product properties (at least 2 non-trivial factors)
  const nonTrivialComps = compMaps.filter(
    ({ map }) => map.get('trivial')?.status === 'ProvenFalse'
  );

  if (nonTrivialComps.length >= 2) {
    setIfMissing({
      property: 'finite',
      status: 'ProvenFalse',
      value: 'Free product of ≥ 2 non-trivial factors is infinite',
      proofMethod: 'free_product_closure',
    });
    setIfMissing({
      property: 'finite_exponent',
      status: 'ProvenFalse',
      value: 'Non-trivial free product contains infinite-order element ab',
      proofMethod: 'free_product_closure',
    });
    setIfMissing({
      property: 'abelian',
      status: 'ProvenFalse',
      value: 'Free product of ≥ 2 non-trivial factors is non-abelian',
      proofMethod: 'free_product_closure',
    });
    setIfMissing({
      property: 'nilpotent',
      status: 'ProvenFalse',
      value: 'Free product of ≥ 2 non-trivial factors is not nilpotent',
      proofMethod: 'free_product_closure',
    });
    setIfMissing({
      property: 'simple',
      status: 'ProvenFalse',
      value: 'Non-trivial free product has proper non-trivial kernel to direct product',
      proofMethod: 'free_product_closure',
    });

    // Does the free product contain a non-abelian free subgroup F_2?
    // A * B contains F_2 iff (|A| >= 2 and |B| >= 3) or (|A| >= 3 and |B| >= 2) or >= 3 non-trivial factors.
    const hasFactorOrderAtLeast3 = nonTrivialComps.some(({ map }) => {
      if (map.get('finite')?.status === 'ProvenFalse') return true;
      const finRec = map.get('finite');
      if (finRec?.status === 'ProvenTrue') {
        const ord = parseFiniteOrderValue(finRec.value);
        if (ord !== null && ord >= 3n) return true;
      }
      return false;
    });

    if (nonTrivialComps.length >= 3 || hasFactorOrderAtLeast3) {
      setIfMissing({
        property: 'amenable',
        status: 'ProvenFalse',
        value: 'Non-trivial free product contains F₂ (non-amenable)',
        proofMethod: 'free_product_closure',
      });
      setIfMissing({
        property: 'solvable',
        status: 'ProvenFalse',
        value: 'Non-trivial free product contains F₂ (non-solvable)',
        proofMethod: 'free_product_closure',
      });
    } else {
      // Check exact D_infinity = C_2 * C_2 (all other components trivial, exactly two of order 2)
      const allResolved = compMaps.every(
        ({ map }) =>
          map.get('trivial')?.status === 'ProvenTrue' ||
          (map.get('finite')?.status === 'ProvenTrue' &&
            parseFiniteOrderValue(map.get('finite')?.value) === 2n)
      );
      if (allResolved && nonTrivialComps.length === 2) {
        setIfMissing({
          property: 'solvable',
          status: 'ProvenTrue',
          value: 'Infinite dihedral C₂ ∗ C₂ ≅ ℤ ⋊ C₂ (metabelian)',
          proofMethod: 'free_product_closure',
        });
        setIfMissing({
          property: 'amenable',
          status: 'ProvenTrue',
          value: 'Infinite dihedral C₂ ∗ C₂ is virtually cyclic (amenable)',
          proofMethod: 'free_product_closure',
        });
      }
    }
  }
}

/**
 * Deterministic fixed-point closure of sound group-theoretic implications over
 * a presentation's (or isomorphism class's) invariant map.
 *
 * Never overwrites an already-proven record (`ProvenTrue` / `ProvenFalse`),
 * and only emits mathematically airtight one-sided theorems.
 */
export function applyStructuralImplications(
  byProp: Map<string, InvariantRecord>,
  ab: AbelianizationSummary
): void {
  let changed = true;
  let guard = 0;

  const setIfMissing = (rec: InvariantRecord): void => {
    const existing = byProp.get(rec.property);
    if (!existing || existing.status === 'Unknown') {
      byProp.set(rec.property, rec);
      changed = true;
    }
  };

  const statusOf = (prop: string): InvariantRecord['status'] =>
    byProp.get(prop)?.status ?? 'Unknown';

  while (changed && guard < 8) {
    changed = false;
    guard++;

    const isTrivial = statusOf('trivial');
    const isFinite = statusOf('finite');
    const isFree = statusOf('free');
    const isAbelian = statusOf('abelian');
    const isNilpotent = statusOf('nilpotent');
    const isSolvable = statusOf('solvable');
    const isHasFinIdx = statusOf('has_finite_index_subgroup');
    const isLinear = statusOf('linear');
    const isRF = statusOf('residually_finite');
    const isHopfian = statusOf('hopfian');
    const isAmenable = statusOf('amenable');

    // --- 1) Trivial group (|G| = 1) ---
    if (isTrivial === 'ProvenTrue') {
      setIfMissing({
        property: 'finite',
        status: 'ProvenTrue',
        value: '1',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'free',
        status: 'ProvenTrue',
        value: formatFreeRank(0),
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'abelian',
        status: 'ProvenTrue',
        value: 'Trivial group',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'nilpotent',
        status: 'ProvenTrue',
        value: 'Class 0',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'solvable',
        status: 'ProvenTrue',
        value: 'Trivial group',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'has_finite_index_subgroup',
        status: 'ProvenFalse',
        value: 'Trivial group has no proper subgroup',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'finite_exponent',
        status: 'ProvenTrue',
        value: 'Exponent 1',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'torsion_free',
        status: 'ProvenTrue',
        value: 'Trivial group has no non-identity torsion elements',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'simple',
        status: 'ProvenFalse',
        value: 'Trivial group is not simple by convention (|G| = 1)',
        proofMethod: 'structural_implication',
      });
    }

    // --- 2) Finite group ---
    if (isFinite === 'ProvenTrue') {
      setIfMissing({
        property: 'finite_exponent',
        status: 'ProvenTrue',
        value: 'Every finite group has finite exponent dividing |G|',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'hyperbolic',
        status: 'ProvenTrue',
        value: 'Every finite group is Gromov-hyperbolic',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'cat0',
        status: 'ProvenTrue',
        value: 'Every finite group acts properly cocompactly on a point',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'residually_finite',
        status: 'ProvenTrue',
        value: 'Every finite group is residually finite',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'amenable',
        status: 'ProvenTrue',
        value: 'Every finite group is amenable',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'hopfian',
        status: 'ProvenTrue',
        value: 'Every finite group is Hopfian',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'linear',
        status: 'ProvenTrue',
        value: 'Every finite group embeds in GLₙ(ℂ) via Cayley representation',
        proofMethod: 'structural_implication',
      });

      const parsedOrder = parseFiniteOrderValue(byProp.get('finite')?.value);
      if (parsedOrder !== null && parsedOrder > 1n) {
        setIfMissing({
          property: 'trivial',
          status: 'ProvenFalse',
          value: `Finite of order ${parsedOrder.toString()} > 1`,
          proofMethod: 'structural_implication',
        });
      }

      if (isTrivial === 'ProvenFalse' || (parsedOrder !== null && parsedOrder > 1n)) {
        setIfMissing({
          property: 'free',
          status: 'ProvenFalse',
          value: 'Non-trivial finite group (free groups of rank ≥ 1 are infinite)',
          proofMethod: 'free_group_obstruction',
        });
        setIfMissing({
          property: 'torsion_free',
          status: 'ProvenFalse',
          value: 'Non-trivial finite group consists of torsion elements',
          proofMethod: 'structural_implication',
        });
        setIfMissing({
          property: 'has_finite_index_subgroup',
          status: 'ProvenTrue',
          value: 'Trivial subgroup {1} has finite index |G| > 1',
          proofMethod: 'structural_implication',
        });
      }
    }

    // --- 3) Free group F_r (where r = ab.freeRank) ---
    if (isFree === 'ProvenTrue') {
      const r = ab.freeRank;
      setIfMissing({
        property: 'hyperbolic',
        status: 'ProvenTrue',
        value: `Free group F_${r} acts freely cocompactly on its Cayley tree`,
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'cat0',
        status: 'ProvenTrue',
        value: `Free group F_${r} acts properly cocompactly on a CAT(0) tree`,
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'residually_finite',
        status: 'ProvenTrue',
        value: 'Free groups are residually finite',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'torsion_free',
        status: 'ProvenTrue',
        value: 'Free groups are torsion-free',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'hopfian',
        status: 'ProvenTrue',
        value: 'Finitely generated free groups are Hopfian',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'linear',
        status: 'ProvenTrue',
        value: 'Free groups embed in SL₂(ℤ)',
        proofMethod: 'structural_implication',
      });

      if (r === 0) {
        setIfMissing({
          property: 'trivial',
          status: 'ProvenTrue',
          value: '|G| = 1 (F₀)',
          proofMethod: 'structural_implication',
        });
      } else if (r === 1) {
        setIfMissing({
          property: 'abelian',
          status: 'ProvenTrue',
          value: 'Infinite cyclic ℤ (F₁)',
          proofMethod: 'structural_implication',
        });
      } else if (r >= 2) {
        setIfMissing({
          property: 'abelian',
          status: 'ProvenFalse',
          value: `Free group F_${r} (r ≥ 2) is non-abelian`,
          proofMethod: 'structural_implication',
        });
        setIfMissing({
          property: 'nilpotent',
          status: 'ProvenFalse',
          value: `Free group F_${r} (r ≥ 2) is not nilpotent`,
          proofMethod: 'structural_implication',
        });
        setIfMissing({
          property: 'solvable',
          status: 'ProvenFalse',
          value: `Free group F_${r} (r ≥ 2) is not solvable`,
          proofMethod: 'structural_implication',
        });
        setIfMissing({
          property: 'amenable',
          status: 'ProvenFalse',
          value: `Free group F_${r} (r ≥ 2) contains F₂ (non-amenable)`,
          proofMethod: 'structural_implication',
        });
        setIfMissing({
          property: 'simple',
          status: 'ProvenFalse',
          value: `Free group F_${r} has proper non-trivial normal subgroups`,
          proofMethod: 'structural_implication',
        });
      }
    }

    // --- 4) Abelian group (finitely generated => G ~= G/[G,G]) ---
    if (isAbelian === 'ProvenTrue') {
      setIfMissing({
        property: 'nilpotent',
        status: 'ProvenTrue',
        value: 'Abelian ⇒ nilpotent (class ≤ 1)',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'solvable',
        status: 'ProvenTrue',
        value: 'Abelian ⇒ solvable (derived length ≤ 1)',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'cat0',
        status: 'ProvenTrue',
        value: `Finitely generated abelian group acts properly cocompactly on ℝ^${ab.freeRank}`,
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'residually_finite',
        status: 'ProvenTrue',
        value: 'Finitely generated abelian groups are residually finite',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'amenable',
        status: 'ProvenTrue',
        value: 'Every abelian group is amenable',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'hopfian',
        status: 'ProvenTrue',
        value: 'Finitely generated abelian groups are Hopfian',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'linear',
        status: 'ProvenTrue',
        value: 'Finitely generated abelian groups embed in GLₙ(ℂ)',
        proofMethod: 'structural_implication',
      });

      if (ab.freeRank === 0) {
        const ord = abelianizationFiniteOrder(ab)!;
        setIfMissing({
          property: 'finite',
          status: 'ProvenTrue',
          value: ord.toString(),
          proofMethod: 'structural_implication',
        });
        if (ab.isTrivial) {
          setIfMissing({
            property: 'trivial',
            status: 'ProvenTrue',
            value: '|G| = 1 (abelian with trivial abelianization)',
            proofMethod: 'structural_implication',
          });
        }
      }

      if (ab.freeRank <= 1) {
        setIfMissing({
          property: 'hyperbolic',
          status: 'ProvenTrue',
          value:
            ab.freeRank === 0
              ? 'Finite abelian group is hyperbolic'
              : 'Virtually cyclic abelian group (β₁ = 1) is hyperbolic',
          proofMethod: 'structural_implication',
        });
      } else {
        setIfMissing({
          property: 'hyperbolic',
          status: 'ProvenFalse',
          value: `Abelian group with β₁ = ${ab.freeRank} contains ℤ² (not hyperbolic)`,
          proofMethod: 'structural_implication',
        });
        setIfMissing({
          property: 'free',
          status: 'ProvenFalse',
          value: `Abelian group with β₁ = ${ab.freeRank} ≥ 2 cannot be free`,
          proofMethod: 'free_group_obstruction',
        });
      }

      if (ab.torsionFactors.length === 0) {
        setIfMissing({
          property: 'torsion_free',
          status: 'ProvenTrue',
          value: `Abelian group G ≅ ${ab.formatted} has no torsion`,
          proofMethod: 'structural_implication',
        });
        if (ab.freeRank === 1) {
          setIfMissing({
            property: 'free',
            status: 'ProvenTrue',
            value: formatFreeRank(1),
            proofMethod: 'structural_implication',
          });
        }
      } else {
        setIfMissing({
          property: 'torsion_free',
          status: 'ProvenFalse',
          value: `Abelian group G ≅ ${ab.formatted} has non-trivial torsion`,
          proofMethod: 'structural_implication',
        });
      }

      // Abelian group is simple iff cyclic of prime order
      if (ab.freeRank === 0 && ab.torsionFactors.length === 1) {
        const primeCheck = isPrimeExactBigInt(ab.torsionFactors[0]);
        if (primeCheck === true) {
          setIfMissing({
            property: 'simple',
            status: 'ProvenTrue',
            value: `Cyclic of prime order ${ab.torsionFactors[0].toString()}`,
            proofMethod: 'structural_implication',
          });
        } else if (primeCheck === false) {
          setIfMissing({
            property: 'simple',
            status: 'ProvenFalse',
            value: `Cyclic of composite order ${ab.torsionFactors[0].toString()}`,
            proofMethod: 'structural_implication',
          });
        }
      } else {
        setIfMissing({
          property: 'simple',
          status: 'ProvenFalse',
          value: `Abelian group ${ab.formatted} is not cyclic of prime order`,
          proofMethod: 'structural_implication',
        });
      }
    }

    // --- 5) Nilpotent group (finitely generated) ---
    if (isNilpotent === 'ProvenTrue') {
      setIfMissing({
        property: 'solvable',
        status: 'ProvenTrue',
        value: 'Nilpotent ⇒ solvable',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'residually_finite',
        status: 'ProvenTrue',
        value: 'Finitely generated nilpotent groups are residually finite (Hirsch)',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'amenable',
        status: 'ProvenTrue',
        value: 'Every nilpotent group is amenable',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'hopfian',
        status: 'ProvenTrue',
        value: 'Finitely generated nilpotent groups are Hopfian',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'linear',
        status: 'ProvenTrue',
        value: 'Finitely generated nilpotent groups embed in GLₙ(ℤ) (Auslander–Swan)',
        proofMethod: 'structural_implication',
      });
      if (ab.freeRank >= 2) {
        setIfMissing({
          property: 'hyperbolic',
          status: 'ProvenFalse',
          value: `Infinite nilpotent group with β₁ = ${ab.freeRank} ≥ 2 is not virtually cyclic (cannot be hyperbolic)`,
          proofMethod: 'structural_implication',
        });
      }
    }

    // --- 6) Solvable group ---
    if (isSolvable === 'ProvenTrue') {
      setIfMissing({
        property: 'amenable',
        status: 'ProvenTrue',
        value: 'Every solvable group is amenable (von Neumann)',
        proofMethod: 'structural_implication',
      });
    }

    // --- 7) General algebraic implications & contrapositives ---
    if (isLinear === 'ProvenTrue') {
      setIfMissing({
        property: 'residually_finite',
        status: 'ProvenTrue',
        value: "Finitely generated linear groups are residually finite (Mal'cev)",
        proofMethod: 'structural_implication',
      });
    }

    if (isRF === 'ProvenTrue') {
      setIfMissing({
        property: 'hopfian',
        status: 'ProvenTrue',
        value: "Finitely generated residually finite groups are Hopfian (Mal'cev)",
        proofMethod: 'structural_implication',
      });
      if (isTrivial === 'ProvenFalse') {
        setIfMissing({
          property: 'has_finite_index_subgroup',
          status: 'ProvenTrue',
          value: 'Non-trivial residually finite group has a proper finite-index subgroup',
          proofMethod: 'structural_implication',
        });
      }
    }

    if (isHasFinIdx === 'ProvenFalse' && isTrivial === 'ProvenFalse') {
      setIfMissing({
        property: 'residually_finite',
        status: 'ProvenFalse',
        value: 'Non-trivial group with no proper finite-index subgroup cannot be residually finite',
        proofMethod: 'structural_implication',
      });
    }

    if (isHopfian === 'ProvenFalse') {
      setIfMissing({
        property: 'residually_finite',
        status: 'ProvenFalse',
        value: "Non-Hopfian finitely generated group cannot be residually finite (Mal'cev)",
        proofMethod: 'structural_implication',
      });
    }

    if (isRF === 'ProvenFalse') {
      setIfMissing({
        property: 'linear',
        status: 'ProvenFalse',
        value: "Non-residually-finite finitely generated group cannot be linear (Mal'cev)",
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'finite',
        status: 'ProvenFalse',
        value: 'Not residually finite ⇒ infinite',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'free',
        status: 'ProvenFalse',
        value: 'Not residually finite ⇒ not free',
        proofMethod: 'free_group_obstruction',
      });
      setIfMissing({
        property: 'nilpotent',
        status: 'ProvenFalse',
        value: 'Not residually finite ⇒ not nilpotent',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'abelian',
        status: 'ProvenFalse',
        value: 'Not residually finite ⇒ not abelian',
        proofMethod: 'structural_implication',
      });
    }

    if (isAmenable === 'ProvenFalse') {
      setIfMissing({
        property: 'solvable',
        status: 'ProvenFalse',
        value: 'Non-amenable ⇒ not solvable',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'nilpotent',
        status: 'ProvenFalse',
        value: 'Non-amenable ⇒ not nilpotent',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'abelian',
        status: 'ProvenFalse',
        value: 'Non-amenable ⇒ not abelian',
        proofMethod: 'structural_implication',
      });
      setIfMissing({
        property: 'finite',
        status: 'ProvenFalse',
        value: 'Non-amenable ⇒ infinite',
        proofMethod: 'structural_implication',
      });
    }

    // --- 8) Simplicity obstructions ---
    // (a) Non-abelian with non-trivial abelianization => 1 != [G,G] < G is proper non-trivial normal
    if (isAbelian === 'ProvenFalse' && !ab.isTrivial) {
      setIfMissing({
        property: 'simple',
        status: 'ProvenFalse',
        value: `Non-abelian with non-trivial G/[G,G] = ${ab.formatted} ([G,G] is proper non-trivial normal)`,
        proofMethod: 'structural_implication',
      });
    }

    // (b) Surjects onto non-trivial, non-simple abelianization G/[G,G]
    if (!ab.isTrivial) {
      const abIsPrimeCyclic =
        ab.freeRank === 0 &&
        ab.torsionFactors.length === 1 &&
        isPrimeExactBigInt(ab.torsionFactors[0]) !== false;
      if (!abIsPrimeCyclic) {
        setIfMissing({
          property: 'simple',
          status: 'ProvenFalse',
          value: `Surjects onto non-simple abelian quotient ${ab.formatted}`,
          proofMethod: 'structural_implication',
        });
      }
    }

    // (c) Infinite group with proper finite-index subgroup H has infinite proper normal core Core_G(H)
    if (isFinite === 'ProvenFalse' && isHasFinIdx === 'ProvenTrue') {
      setIfMissing({
        property: 'simple',
        status: 'ProvenFalse',
        value: 'Infinite group with a proper finite-index subgroup has a proper non-trivial normal core',
        proofMethod: 'structural_implication',
      });
    }

    // --- 9) Cross-property free-group obstructions ---
    if (ab.isTrivial && isTrivial === 'ProvenFalse') {
      setIfMissing({
        property: 'free',
        status: 'ProvenFalse',
        value: 'Non-trivial perfect group (only free group with G/[G,G] = 0 is F₀ = {1})',
        proofMethod: 'free_group_obstruction',
      });
    }
    if (ab.torsionFactors.length === 0 && ab.freeRank <= 1 && isAbelian === 'ProvenFalse') {
      setIfMissing({
        property: 'free',
        status: 'ProvenFalse',
        value: `Non-abelian group with G/[G,G] = ${ab.formatted} (F₀ and F₁ are abelian)`,
        proofMethod: 'free_group_obstruction',
      });
    }
  }
}
