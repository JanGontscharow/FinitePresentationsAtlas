import { flattenCanonicalPresentation } from './canonicalId';
import type { CanonicalPresentation, InvariantRecord } from './contracts';

export interface InvariantCatalogEntry {
  property: string;
  label: string;
  decidability: 'Decidable' | 'Semi-decidable' | 'Not semi-decidable' | 'Open';
  hint: string;
}

/**
 * Full catalog of group-theoretic invariants tracked by the Atlas (from PLAN.md).
 * Used to surface open / Unknown properties on Entry Pages so contributors can
 * see what remains to be proven.
 */
export const TARGET_INVARIANT_CATALOG: readonly InvariantCatalogEntry[] = [
  {
    property: 'abelianization',
    label: 'Abelianization G/[G,G]',
    decidability: 'Decidable',
    hint: 'Computed automatically via Smith Normal Form over ℤ.',
  },
  {
    property: 'perfect',
    label: 'Perfect (G = [G,G])',
    decidability: 'Decidable',
    hint: 'True iff abelianization is trivial.',
  },
  {
    property: 'trivial',
    label: 'Trivial (|G| = 1)',
    decidability: 'Semi-decidable',
    hint: 'Prove x = 1 for all generators via conjugate-product witnesses, or disprove via a non-trivial quotient.',
  },
  {
    property: 'finite',
    label: 'Finite (and order |G|)',
    decidability: 'Semi-decidable',
    hint: 'Prove via Todd–Coxeter coset enumeration, or disprove via infinite abelianization / quotient.',
  },
  {
    property: 'abelian',
    label: 'Abelian',
    decidability: 'Semi-decidable',
    hint: 'Prove [a, b] = 1 for all generator pairs, or disprove via a non-abelian quotient.',
  },
  {
    property: 'nilpotent',
    label: 'Nilpotent',
    decidability: 'Semi-decidable',
    hint: "Test nilpotency class c = 1, 2, ... via Sims's algorithm.",
  },
  {
    property: 'has_finite_index_subgroup',
    label: 'Proper finite-index subgroup',
    decidability: 'Semi-decidable',
    hint: 'Search for transitive homomorphisms G → Sₙ for n = 2, 3, ...',
  },
  {
    property: 'solvable',
    label: 'Solvable',
    decidability: 'Open',
    hint: 'Undecidable in general; free solvable groups are not finitely presented.',
  },
  {
    property: 'finite_exponent',
    label: 'Finite exponent',
    decidability: 'Not semi-decidable',
    hint: 'Cannot be certified merely by checking generator powers.',
  },
];

export interface ClassificationNotice {
  family: string;
  title: string;
  explanation: string;
  classification: string;
}

/**
 * Mathematical classification notices shown when a user filters Browse by a
 * family of groups that already has a complete structure theorem.
 */
export const CLASSIFICATION_NOTICES: Record<string, ClassificationNotice> = {
  abelian: {
    family: 'Finitely Generated Abelian Groups',
    title: 'Complete Classification Exists — Presentation Enumeration Is Redundant Here',
    explanation:
      'Every finitely presented abelian group is finitely generated, and all finitely generated abelian groups are completely classified up to isomorphism. Rather than browsing redundant presentations, every isomorphism class is uniquely parametrized by its free rank r ≥ 0 and invariant torsion factors d₁ | d₂ | … | dₖ.',
    classification: 'G ≅ ℤʳ ⊕ ℤ/d₁ℤ ⊕ ⋯ ⊕ ℤ/dₖℤ   (d₁ | d₂ | ⋯ | dₖ, dᵢ > 1)',
  },
  trivial: {
    family: 'Trivial Group',
    title: 'Unique Up to Isomorphism (Canonical Entry: 0)',
    explanation:
      'There is only one trivial group up to isomorphism (represented canonically by ID 0 = ⟨ | ⟩). Recognizing whether an arbitrary presentation defines the trivial group is undecidable (Adian–Rabin), so only presentations already proven trivial appear under a "known trivial" filter.',
    classification: 'G ≅ {1}   (unique isomorphism class)',
  },
  cyclic_rank1: {
    family: '1-Generator (Cyclic) Groups',
    title: 'Complete Classification Exists for Rank-1 Presentations',
    explanation:
      'Every 1-generator presentation ⟨a | a^{k₁}, …, a^{kₘ}⟩ presents a cyclic group completely determined by d = gcd(k₁, …, kₘ): infinite cyclic ℤ if d = 0, or finite cyclic ℤ/dℤ if d ≥ 1.',
    classification: 'G ≅ ℤ (d = 0)  or  ℤ/dℤ (d = gcd of relator exponents)',
  },
};

function bigAbs(x: bigint): bigint {
  return x < 0n ? -x : x;
}

/**
 * Computes the Smith Normal Form invariant factors of an m x n integer matrix using BigInt.
 * Returns the list of positive diagonal entries d_1 | d_2 | ... | d_s.
 */
export function smithNormalFormDiagonal(matrix: bigint[][]): bigint[] {
  const m = matrix.length;
  const n = m === 0 ? 0 : matrix[0].length;
  if (m === 0 || n === 0) return [];

  const A = matrix.map((row) => row.slice());
  let row = 0;
  let col = 0;
  const diag: bigint[] = [];

  while (row < m && col < n) {
    let bestR = -1;
    let bestC = -1;
    let bestVal = 0n;

    for (let i = row; i < m; i++) {
      for (let j = col; j < n; j++) {
        const val = bigAbs(A[i][j]);
        if (val > 0n && (bestR === -1 || val < bestVal)) {
          bestVal = val;
          bestR = i;
          bestC = j;
        }
      }
    }

    if (bestR === -1) break;

    if (bestR !== row) {
      const tmp = A[row];
      A[row] = A[bestR];
      A[bestR] = tmp;
    }
    if (bestC !== col) {
      for (let i = 0; i < m; i++) {
        const tmp = A[i][col];
        A[i][col] = A[i][bestC];
        A[i][bestC] = tmp;
      }
    }
    if (A[row][col] < 0n) {
      for (let j = col; j < n; j++) A[row][j] = -A[row][j];
    }

    let changed = true;
    while (changed) {
      changed = false;
      const pivot = A[row][col];

      for (let i = row + 1; i < m; i++) {
        if (A[i][col] !== 0n) {
          const q = A[i][col] / pivot;
          for (let j = col; j < n; j++) {
            A[i][j] -= q * A[row][j];
          }
          if (A[i][col] !== 0n) {
            const tmp = A[row];
            A[row] = A[i];
            A[i] = tmp;
            if (A[row][col] < 0n) {
              for (let j = col; j < n; j++) A[row][j] = -A[row][j];
            }
            changed = true;
            break;
          }
        }
      }
      if (changed) continue;

      for (let j = col + 1; j < n; j++) {
        if (A[row][j] !== 0n) {
          const q = A[row][j] / pivot;
          for (let i = row; i < m; i++) {
            A[i][j] -= q * A[i][col];
          }
          if (A[row][j] !== 0n) {
            for (let i = 0; i < m; i++) {
              const tmp = A[i][col];
              A[i][col] = A[i][j];
              A[i][j] = tmp;
            }
            if (A[row][col] < 0n) {
              for (let k = col; k < n; k++) A[row][k] = -A[row][k];
            }
            changed = true;
            break;
          }
        }
      }
      if (changed) continue;

      outer: for (let i = row + 1; i < m; i++) {
        for (let j = col + 1; j < n; j++) {
          if (A[i][j] % pivot !== 0n) {
            for (let k = col; k < n; k++) {
              A[row][k] += A[i][k];
            }
            changed = true;
            break outer;
          }
        }
      }
    }

    diag.push(bigAbs(A[row][col]));
    row++;
    col++;
  }

  return diag;
}

export interface AbelianizationResult {
  freeRank: number;
  torsionFactors: bigint[];
  formatted: string;
  isTrivial: boolean;
}

export function computeAbelianization(
  cp: CanonicalPresentation
): AbelianizationResult {
  const flat = flattenCanonicalPresentation(cp);
  const rank = flat.generators.length;

  if (rank === 0) {
    return {
      freeRank: 0,
      torsionFactors: [],
      formatted: '0',
      isTrivial: true,
    };
  }

  const matrix: bigint[][] = flat.relators.map((rel) => {
    const row = new Array<bigint>(rank).fill(0n);
    for (let i = 0; i < rel.length; i++) {
      const l = rel[i];
      const idx = Math.abs(l) - 1;
      row[idx] += l > 0 ? 1n : -1n;
    }
    return row;
  });

  const diag = smithNormalFormDiagonal(matrix);
  const freeRank = rank - diag.length;
  const torsionFactors = diag.filter((d) => d > 1n);

  const parts: string[] = [];
  if (freeRank === 1) parts.push('Z');
  else if (freeRank > 1) parts.push(`Z^${freeRank}`);
  for (const d of torsionFactors) {
    parts.push(`Z/${d.toString()}Z`);
  }

  const formatted = parts.length === 0 ? '0' : parts.join(' x ');
  const isTrivial = freeRank === 0 && torsionFactors.length === 0;
  return { freeRank, torsionFactors, formatted, isTrivial };
}

/**
 * Computes fast, strictly decidable client-side invariants for a presentation.
 */
export function computeDecidableInvariants(
  cp: CanonicalPresentation
): InvariantRecord[] {
  const ab = computeAbelianization(cp);
  const records: InvariantRecord[] = [
    {
      property: 'abelianization',
      status: 'ProvenTrue',
      value: ab.formatted,
      proofMethod: 'smith_normal_form',
    },
    {
      property: 'perfect',
      status: ab.isTrivial ? 'ProvenTrue' : 'ProvenFalse',
      value: ab.isTrivial ? 'G = [G, G]' : `G/[G, G] = ${ab.formatted}`,
      proofMethod: 'smith_normal_form',
    },
  ];

  // Non-trivial abelianization immediately disproves triviality and proves a proper finite-index subgroup!
  if (!ab.isTrivial) {
    records.push({
      property: 'trivial',
      status: 'ProvenFalse',
      value: `Non-trivial abelianization (${ab.formatted})`,
      proofMethod: 'smith_normal_form',
    });
    records.push({
      property: 'has_finite_index_subgroup',
      status: 'ProvenTrue',
      value: 'Surjects onto non-trivial finite cyclic quotient',
      proofMethod: 'abelianization_quotient',
    });
  }

  // If abelianization is infinite (freeRank > 0), the group is provably infinite!
  if (ab.freeRank > 0) {
    records.push({
      property: 'finite',
      status: 'ProvenFalse',
      value: `Infinite (Betti number β₁ = ${ab.freeRank})`,
      proofMethod: 'abelianization_free_rank',
    });
    records.push({
      property: 'finite_exponent',
      status: 'ProvenFalse',
      value: 'Surjects onto ℤ (infinite-order element)',
      proofMethod: 'abelianization_free_rank',
    });
  } else if (cp.isTrivial) {
    records.push({
      property: 'trivial',
      status: 'ProvenTrue',
      value: '|G| = 1',
      proofMethod: 'empty_presentation',
    });
    records.push({
      property: 'finite',
      status: 'ProvenTrue',
      value: '1',
      proofMethod: 'empty_presentation',
    });
    records.push({
      property: 'abelian',
      status: 'ProvenTrue',
      value: 'Trivial group',
      proofMethod: 'empty_presentation',
    });
    records.push({
      property: 'nilpotent',
      status: 'ProvenTrue',
      value: 'Class 0',
      proofMethod: 'empty_presentation',
    });
    records.push({
      property: 'solvable',
      status: 'ProvenTrue',
      value: 'Trivial group',
      proofMethod: 'empty_presentation',
    });
  } else if (cp.rank === 1) {
    // Rank-1 groups are cyclic (completely classified!)
    records.push({
      property: 'abelian',
      status: 'ProvenTrue',
      value: `Cyclic (${ab.formatted})`,
      proofMethod: 'rank_1_classification',
    });
    records.push({
      property: 'nilpotent',
      status: 'ProvenTrue',
      value: 'Abelian ⇒ nilpotent',
      proofMethod: 'rank_1_classification',
    });
    records.push({
      property: 'solvable',
      status: 'ProvenTrue',
      value: 'Abelian ⇒ solvable',
      proofMethod: 'rank_1_classification',
    });
    if (ab.freeRank === 0) {
      const order = ab.torsionFactors.length === 0 ? '1' : ab.torsionFactors[0].toString();
      records.push({
        property: 'finite',
        status: 'ProvenTrue',
        value: order,
        proofMethod: 'rank_1_classification',
      });
    }
  }

  return records;
}

export interface FullInvariantRow {
  catalog: InvariantCatalogEntry;
  record: InvariantRecord;
}

/**
 * Merges known/propagated invariants with the full TARGET_INVARIANT_CATALOG,
 * populating missing properties as `Unknown` so users can browse open properties.
 */
export function buildFullInvariantRows(
  knownRecords: readonly InvariantRecord[]
): { known: FullInvariantRow[]; unknown: FullInvariantRow[] } {
  const byProp = new Map<string, InvariantRecord>();
  for (const r of knownRecords) {
    byProp.set(r.property, r);
  }

  const known: FullInvariantRow[] = [];
  const unknown: FullInvariantRow[] = [];

  for (const cat of TARGET_INVARIANT_CATALOG) {
    const existing = byProp.get(cat.property);
    if (existing && existing.status !== 'Unknown') {
      known.push({ catalog: cat, record: existing });
    } else {
      unknown.push({
        catalog: cat,
        record: existing ?? { property: cat.property, status: 'Unknown' },
      });
    }
    byProp.delete(cat.property);
  }

  // Include any extra custom invariants not in the default catalog
  for (const extra of byProp.values()) {
    const cat: InvariantCatalogEntry = {
      property: extra.property,
      label: extra.property,
      decidability: 'Semi-decidable',
      hint: '',
    };
    if (extra.status === 'Unknown') unknown.push({ catalog: cat, record: extra });
    else known.push({ catalog: cat, record: extra });
  }

  return { known, unknown };
}

export interface InvariantConflict {
  property: string;
  left: InvariantRecord;
  right: InvariantRecord;
  message: string;
}

/**
 * Compares two sets of invariant records and returns all mathematical contradictions.
 */
export function detectInvariantConflicts(
  leftRecords: readonly InvariantRecord[],
  rightRecords: readonly InvariantRecord[]
): InvariantConflict[] {
  const rightByProp = new Map<string, InvariantRecord>();
  for (const r of rightRecords) rightByProp.set(r.property, r);

  const conflicts: InvariantConflict[] = [];
  for (const l of leftRecords) {
    const r = rightByProp.get(l.property);
    if (!r) continue;
    if (l.status === 'Unknown' || r.status === 'Unknown') continue;

    if (l.status !== r.status) {
      conflicts.push({
        property: l.property,
        left: l,
        right: r,
        message: `Property "${l.property}" is ${l.status} on source (${l.value ?? ''}) but ${r.status} on target (${r.value ?? ''}).`,
      });
    } else if (
      l.status === 'ProvenTrue' &&
      l.property === 'abelianization' &&
      l.value &&
      r.value &&
      l.value !== r.value
    ) {
      conflicts.push({
        property: 'abelianization',
        left: l,
        right: r,
        message: `Non-isomorphic abelianizations: ${l.value} vs ${r.value}. These groups cannot be isomorphic.`,
      });
    }
  }

  return conflicts;
}
