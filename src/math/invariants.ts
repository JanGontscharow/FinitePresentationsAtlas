import { computeAlexanderPolynomials } from './alexander';
import { flattenCanonicalPresentation } from './canonicalId';
import type { CanonicalPresentation, InvariantRecord } from './contracts';
import {
  countHomomorphisms,
  getReferenceGroupsForRank,
} from './finiteGroups';
import {
  computeExponentPCentralSeries,
  computeLcsFactor2,
  isPrimitiveInF2,
} from './nilpotentQuotient';
import {
  formatAbelianGroup,
  smithNormalFormDiagonal,
  smithNormalFormWithTransform,
} from './snf';
import {
  computeIndex2SubgroupInvariants,
  computeLowIndexSnSubgroupInvariants,
  computeMetabelianQuotient,
} from './subgroups';

export {
  formatAbelianGroup,
  smithNormalFormDiagonal,
  smithNormalFormWithTransform,
};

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
    property: 'lcs_2',
    label: 'LCS factor γ₂(G)/γ₃(G)',
    decidability: 'Decidable',
    hint: 'Exact class-2 lower central series factor [G,G]/[[G,G],G] via Hall normal form and SNF.',
  },
  {
    property: 'p_central_series',
    label: 'Exponent-p central series (p=2,3,5)',
    decidability: 'Decidable',
    hint: 'Exact F_p-dimensions [dim(P₀/P₁), dim(P₁/P₂)] of the lower exponent-p central series.',
  },
  {
    property: 'alexander_polynomial',
    label: 'Alexander polynomial Δ(t)',
    decidability: 'Decidable',
    hint: 'Computed via Fox free calculus when β₁ = 1 (canonicalized up to ±tⁿ and t ↔ t⁻¹).',
  },
  {
    property: 'subgroups_idx2',
    label: 'Index-2 subgroup abelianizations',
    decidability: 'Decidable',
    hint: 'Exact multiset of H/[H,H] over all index-2 subgroups via Reidemeister–Schreier.',
  },
  {
    property: 'subgroups_idx3',
    label: 'Index-3 subgroup abelianizations',
    decidability: 'Decidable',
    hint: 'Exact multiset of H/[H,H] over all conjugacy classes of index-3 subgroups.',
  },
  {
    property: 'subgroups_idx4',
    label: 'Index-4 subgroup abelianizations',
    decidability: 'Decidable',
    hint: 'Exact multiset of H/[H,H] over all conjugacy classes of index-4 subgroups (rank ≤ 3).',
  },
  {
    property: 'metabelian_quotient',
    label: 'Metabelian quotient G′/G″',
    decidability: 'Decidable',
    hint: 'Abelianization of [G,G] via Reidemeister–Schreier when 1 < |G^ab| ≤ 64.',
  },
  {
    property: 'hom_counts',
    label: 'Homomorphism counts |Hom(G, Q)|',
    decidability: 'Decidable',
    hint: 'Exact |Hom(G, Q)| / |Epi(G, Q)| into small finite groups via Aut(Q) orbit-stabilizer search.',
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

  const formatted = formatAbelianGroup(freeRank, torsionFactors);
  const isTrivial = freeRank === 0 && torsionFactors.length === 0;
  return { freeRank, torsionFactors, formatted, isTrivial };
}

/**
 * Exact canonical-value invariant properties whose differing ProvenTrue values
 * provably imply two presentations define non-isomorphic groups.
 */
const CANONICAL_VALUE_INVARIANTS: ReadonlySet<string> = new Set([
  'abelianization',
  'lcs_2',
  'p_central_series',
  'alexander_polynomial',
  'subgroups_idx2',
  'subgroups_idx3',
  'subgroups_idx4',
  'metabelian_quotient',
]);

export function parseHomCountsMap(value: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of value.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(':');
    if (colon <= 0) continue;
    out.set(trimmed.slice(0, colon).trim(), trimmed.slice(colon + 1).trim());
  }
  return out;
}

export function mergeHomCountValues(a: string, b: string): string {
  const mapA = parseHomCountsMap(a);
  const mapB = parseHomCountsMap(b);
  for (const [k, v] of mapB.entries()) {
    if (!mapA.has(k)) mapA.set(k, v);
  }
  return Array.from(mapA.entries())
    .map(([k, v]) => `${k}:${v}`)
    .join(', ');
}

const DECIDABLE_INVARIANT_CACHE = new Map<string, InvariantRecord[]>();
const MAX_INVARIANT_CACHE_SIZE = 4096;

/**
 * Computes fast, strictly decidable client-side invariants for a presentation:
 * - Smith Normal Form abelianization G/[G,G]
 * - Lower Central Series class-2 factor γ₂(G)/γ₃(G) and lower exponent-p central series (p = 2, 3, 5)
 * - Whitehead primitivity test for 2-generator 1-relator groups with G^ab ≅ ℤ
 * - Alexander polynomial(s) Δ_k(t) via Fox calculus (when β₁ = 1)
 * - Low-index subgroup abelianization multisets for index 2, 3, 4 (Reidemeister–Schreier)
 * - Metabelian quotient G'/G'' when 1 < |G^ab| ≤ 64
 * - Homomorphism & epimorphism counts |Hom(G, Q)| / |Epi(G, Q)| into small finite groups (up to PSL(2,7))
 */
export function computeDecidableInvariants(
  cp: CanonicalPresentation
): InvariantRecord[] {
  const cached = DECIDABLE_INVARIANT_CACHE.get(cp.id);
  if (cached) {
    return cached.slice();
  }

  const ab = computeAbelianization(cp);
  const byProp = new Map<string, InvariantRecord>();
  const setRec = (rec: InvariantRecord): void => {
    if (!byProp.has(rec.property)) {
      byProp.set(rec.property, rec);
    }
  };

  setRec({
    property: 'abelianization',
    status: 'ProvenTrue',
    value: ab.formatted,
    proofMethod: 'smith_normal_form',
  });
  setRec({
    property: 'perfect',
    status: ab.isTrivial ? 'ProvenTrue' : 'ProvenFalse',
    value: ab.isTrivial ? 'G = [G, G]' : `G/[G, G] = ${ab.formatted}`,
    proofMethod: 'smith_normal_form',
  });

  // Non-trivial abelianization immediately disproves triviality and proves a proper finite-index subgroup!
  if (!ab.isTrivial) {
    setRec({
      property: 'trivial',
      status: 'ProvenFalse',
      value: `Non-trivial abelianization (${ab.formatted})`,
      proofMethod: 'smith_normal_form',
    });
    setRec({
      property: 'has_finite_index_subgroup',
      status: 'ProvenTrue',
      value: 'Surjects onto non-trivial finite cyclic quotient',
      proofMethod: 'abelianization_quotient',
    });
  }

  // If abelianization is infinite (freeRank > 0), the group is provably infinite!
  if (ab.freeRank > 0) {
    setRec({
      property: 'finite',
      status: 'ProvenFalse',
      value: `Infinite (Betti number β₁ = ${ab.freeRank})`,
      proofMethod: 'abelianization_free_rank',
    });
    setRec({
      property: 'finite_exponent',
      status: 'ProvenFalse',
      value: 'Surjects onto ℤ (infinite-order element)',
      proofMethod: 'abelianization_free_rank',
    });
  }

  if (cp.isTrivial) {
    setRec({
      property: 'trivial',
      status: 'ProvenTrue',
      value: '|G| = 1',
      proofMethod: 'empty_presentation',
    });
    setRec({
      property: 'finite',
      status: 'ProvenTrue',
      value: '1',
      proofMethod: 'empty_presentation',
    });
    setRec({
      property: 'abelian',
      status: 'ProvenTrue',
      value: 'Trivial group',
      proofMethod: 'empty_presentation',
    });
    setRec({
      property: 'nilpotent',
      status: 'ProvenTrue',
      value: 'Class 0',
      proofMethod: 'empty_presentation',
    });
    setRec({
      property: 'solvable',
      status: 'ProvenTrue',
      value: 'Trivial group',
      proofMethod: 'empty_presentation',
    });
    setRec({
      property: 'has_finite_index_subgroup',
      status: 'ProvenFalse',
      value: 'Trivial group has no proper subgroup',
      proofMethod: 'empty_presentation',
    });
    setRec({
      property: 'finite_exponent',
      status: 'ProvenTrue',
      value: 'Exponent 1',
      proofMethod: 'empty_presentation',
    });
  } else if (cp.rank === 1) {
    // Rank-1 groups are cyclic (completely classified, both finite and infinite ℤ!)
    setRec({
      property: 'abelian',
      status: 'ProvenTrue',
      value: `Cyclic (${ab.formatted})`,
      proofMethod: 'rank_1_classification',
    });
    setRec({
      property: 'nilpotent',
      status: 'ProvenTrue',
      value: 'Abelian ⇒ nilpotent',
      proofMethod: 'rank_1_classification',
    });
    setRec({
      property: 'solvable',
      status: 'ProvenTrue',
      value: 'Abelian ⇒ solvable',
      proofMethod: 'rank_1_classification',
    });
    if (ab.freeRank === 0) {
      const order =
        ab.torsionFactors.length === 0 ? '1' : ab.torsionFactors[0].toString();
      setRec({
        property: 'finite',
        status: 'ProvenTrue',
        value: order,
        proofMethod: 'rank_1_classification',
      });
      setRec({
        property: 'finite_exponent',
        status: 'ProvenTrue',
        value: `Exponent ${order}`,
        proofMethod: 'rank_1_classification',
      });
      if (ab.isTrivial) {
        setRec({
          property: 'trivial',
          status: 'ProvenTrue',
          value: '|G| = 1 (gcd of exponents = 1)',
          proofMethod: 'rank_1_classification',
        });
        setRec({
          property: 'has_finite_index_subgroup',
          status: 'ProvenFalse',
          value: 'Trivial group has no proper subgroup',
          proofMethod: 'rank_1_classification',
        });
      }
    }
  }

  // 0) Lower Central Series factor γ₂(G)/γ₃(G) and lower exponent-p central series (p=2,3,5)
  const lcs2 = computeLcsFactor2(cp);
  if (lcs2) {
    setRec({
      property: 'lcs_2',
      status: 'ProvenTrue',
      value: lcs2.formatted,
      proofMethod: 'nilpotent_quotient_c2',
    });
    if (!lcs2.isTrivial) {
      setRec({
        property: 'abelian',
        status: 'ProvenFalse',
        value: `Non-trivial γ₂(G)/γ₃(G) = ${lcs2.formatted}`,
        proofMethod: 'nilpotent_quotient_c2',
      });
    }
    if (lcs2.freeRank > 0) {
      setRec({
        property: 'finite',
        status: 'ProvenFalse',
        value: `Infinite γ₂(G)/γ₃(G) = ${lcs2.formatted}`,
        proofMethod: 'nilpotent_quotient_c2',
      });
      setRec({
        property: 'finite_exponent',
        status: 'ProvenFalse',
        value: 'Infinite class-2 nilpotent quotient (cannot have finite exponent)',
        proofMethod: 'nilpotent_quotient_c2',
      });
    }
  }

  const pSeries = computeExponentPCentralSeries(cp);
  if (pSeries) {
    setRec({
      property: 'p_central_series',
      status: 'ProvenTrue',
      value: pSeries.formatted,
      proofMethod: 'exponent_p_central_series',
    });
  }

  // 0b) Whitehead primitivity test for 2-generator 1-relator presentations with G^ab ≅ ℤ:
  // By Magnus's normal-closure theorem + Whitehead's theorem, <a, b | w> with G^ab ≅ ℤ
  // is abelian (equivalently ≅ ℤ) if and only if w is primitive in F_2.
  if (cp.rank === 2 && ab.freeRank === 1 && ab.torsionFactors.length === 0) {
    const flat2 = flattenCanonicalPresentation(cp);
    if (flat2.relators.length === 1) {
      if (isPrimitiveInF2(flat2.relators[0])) {
        setRec({
          property: 'abelian',
          status: 'ProvenTrue',
          value: 'Cyclic ℤ (primitive relator in F₂)',
          proofMethod: 'whitehead_primitivity_f2',
        });
        setRec({
          property: 'nilpotent',
          status: 'ProvenTrue',
          value: 'Cyclic ℤ (abelian ⇒ nilpotent)',
          proofMethod: 'whitehead_primitivity_f2',
        });
        setRec({
          property: 'solvable',
          status: 'ProvenTrue',
          value: 'Cyclic ℤ (abelian ⇒ solvable)',
          proofMethod: 'whitehead_primitivity_f2',
        });
      } else {
        setRec({
          property: 'abelian',
          status: 'ProvenFalse',
          value: 'Non-primitive relator in F₂ with G^ab ≅ ℤ (cannot be ℤ)',
          proofMethod: 'whitehead_primitivity_f2',
        });
      }
    }
  }

  // 1) Alexander polynomial(s) via Fox calculus when β₁ = 1
  if (ab.freeRank === 1) {
    const alex = computeAlexanderPolynomials(cp);
    if (alex) {
      setRec({
        property: 'alexander_polynomial',
        status: 'ProvenTrue',
        value: alex.formatted,
        proofMethod: 'fox_calculus',
      });
    }
  }

  // 2) Low-index subgroup abelianizations (index 2, 3, 4) via Reidemeister-Schreier
  const idx2 = computeIndex2SubgroupInvariants(cp);
  if (idx2) {
    setRec({
      property: 'subgroups_idx2',
      status: 'ProvenTrue',
      value: idx2.formatted,
      proofMethod: 'reidemeister_schreier',
    });
    if (idx2.subgroupCount > 0) {
      setRec({
        property: 'trivial',
        status: 'ProvenFalse',
        value: `Has ${idx2.subgroupCount} index-2 subgroup(s)`,
        proofMethod: 'reidemeister_schreier',
      });
      setRec({
        property: 'has_finite_index_subgroup',
        status: 'ProvenTrue',
        value: `${idx2.subgroupCount} index-2 subgroup(s)`,
        proofMethod: 'reidemeister_schreier',
      });
    }
    if (idx2.provesInfinite) {
      setRec({
        property: 'finite',
        status: 'ProvenFalse',
        value: 'Index-2 subgroup has infinite abelianization',
        proofMethod: 'reidemeister_schreier',
      });
      setRec({
        property: 'finite_exponent',
        status: 'ProvenFalse',
        value: 'Index-2 subgroup surjects onto ℤ',
        proofMethod: 'reidemeister_schreier',
      });
    }
  }

  for (const idx of [3, 4] as const) {
    const sub = computeLowIndexSnSubgroupInvariants(cp, idx);
    if (!sub) continue;
    setRec({
      property: idx === 3 ? 'subgroups_idx3' : 'subgroups_idx4',
      status: 'ProvenTrue',
      value: sub.formatted,
      proofMethod: 'reidemeister_schreier',
    });
    if (sub.subgroupCount > 0) {
      setRec({
        property: 'trivial',
        status: 'ProvenFalse',
        value: `Has ${sub.subgroupCount} index-${idx} subgroup(s)`,
        proofMethod: 'reidemeister_schreier',
      });
      setRec({
        property: 'has_finite_index_subgroup',
        status: 'ProvenTrue',
        value: `${sub.subgroupCount} index-${idx} subgroup(s)`,
        proofMethod: 'reidemeister_schreier',
      });
    }
    if (sub.provesInfinite) {
      setRec({
        property: 'finite',
        status: 'ProvenFalse',
        value: `Index-${idx} subgroup has infinite abelianization`,
        proofMethod: 'reidemeister_schreier',
      });
      setRec({
        property: 'finite_exponent',
        status: 'ProvenFalse',
        value: `Index-${idx} subgroup surjects onto ℤ`,
        proofMethod: 'reidemeister_schreier',
      });
    }
  }

  // 3) Metabelian quotient G'/G'' when G^ab is finite with 1 < |G^ab| <= 64
  if (ab.freeRank === 0 && !ab.isTrivial) {
    const meta = computeMetabelianQuotient(cp, 64);
    if (meta) {
      setRec({
        property: 'metabelian_quotient',
        status: 'ProvenTrue',
        value: meta.derivedAbelianization.formatted,
        proofMethod: 'reidemeister_schreier_derived',
      });
      if (!meta.derivedAbelianization.isTrivial) {
        setRec({
          property: 'abelian',
          status: 'ProvenFalse',
          value: `Non-trivial commutator quotient G′/G″ = ${meta.derivedAbelianization.formatted}`,
          proofMethod: 'reidemeister_schreier_derived',
        });
      }
      if (meta.derivedAbelianization.freeRank > 0) {
        setRec({
          property: 'finite',
          status: 'ProvenFalse',
          value: `Infinite commutator quotient G′/G″ = ${meta.derivedAbelianization.formatted}`,
          proofMethod: 'reidemeister_schreier_derived',
        });
        setRec({
          property: 'finite_exponent',
          status: 'ProvenFalse',
          value: 'Commutator subgroup surjects onto ℤ',
          proofMethod: 'reidemeister_schreier_derived',
        });
      }
    }
  }

  // 4) Homomorphism & epimorphism counts into small non-abelian finite groups
  const refGroups = getReferenceGroupsForRank(cp.rank);
  if (refGroups.length > 0) {
    const homParts: string[] = [];
    for (const q of refGroups) {
      const res = countHomomorphisms(cp, q);
      homParts.push(`${q.name}:${res.homCount}/${res.epiCount}`);
      if (res.epiCount > 0) {
        setRec({
          property: 'trivial',
          status: 'ProvenFalse',
          value: `Surjects onto ${q.name}`,
          proofMethod: 'finite_quotient_epimorphism',
        });
        setRec({
          property: 'abelian',
          status: 'ProvenFalse',
          value: `Surjects onto non-abelian ${q.name}`,
          proofMethod: 'finite_quotient_epimorphism',
        });
        setRec({
          property: 'has_finite_index_subgroup',
          status: 'ProvenTrue',
          value: `Surjects onto finite group ${q.name}`,
          proofMethod: 'finite_quotient_epimorphism',
        });
        if (!q.isNilpotent) {
          setRec({
            property: 'nilpotent',
            status: 'ProvenFalse',
            value: `Surjects onto non-nilpotent ${q.name}`,
            proofMethod: 'finite_quotient_epimorphism',
          });
        }
        if (!q.isSolvable) {
          setRec({
            property: 'solvable',
            status: 'ProvenFalse',
            value: `Surjects onto non-solvable ${q.name}`,
            proofMethod: 'finite_quotient_epimorphism',
          });
        }
      }
    }
    setRec({
      property: 'hom_counts',
      status: 'ProvenTrue',
      value: homParts.join(', '),
      proofMethod: 'aut_orbit_hom_search',
    });
  }

  const records = Array.from(byProp.values());
  if (DECIDABLE_INVARIANT_CACHE.size >= MAX_INVARIANT_CACHE_SIZE) {
    DECIDABLE_INVARIANT_CACHE.clear();
  }
  DECIDABLE_INVARIANT_CACHE.set(cp.id, records);
  return records.slice();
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
      CANONICAL_VALUE_INVARIANTS.has(l.property) &&
      l.value &&
      r.value &&
      l.value !== r.value
    ) {
      conflicts.push({
        property: l.property,
        left: l,
        right: r,
        message: `Non-isomorphic "${l.property}": ${l.value} vs ${r.value}. These groups cannot be isomorphic.`,
      });
    } else if (
      l.status === 'ProvenTrue' &&
      l.property === 'hom_counts' &&
      l.value &&
      r.value
    ) {
      const leftMap = parseHomCountsMap(l.value);
      const rightMap = parseHomCountsMap(r.value);
      for (const [qName, lVal] of leftMap.entries()) {
        const rVal = rightMap.get(qName);
        if (rVal !== undefined && lVal !== rVal) {
          conflicts.push({
            property: 'hom_counts',
            left: l,
            right: r,
            message: `Different |Hom(G, ${qName})|/|Epi(G, ${qName})|: ${lVal} vs ${rVal}. These groups cannot be isomorphic.`,
          });
          break;
        }
      }
    }
  }

  return conflicts;
}
