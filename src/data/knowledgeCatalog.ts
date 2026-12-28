import type { InvariantCatalogEntry } from '../math/invariants/invariants';

export type DecidabilityClass = InvariantCatalogEntry['decidability'];

export interface PropertyDoc {
  id: string;
  label: string;
  shortName: string;
  decidability: DecidabilityClass;
  summary: string;
  definition: string;
  decidabilityExplanation: string;
  atlasBehavior: string;
  algorithmIds: string[];
  relatedPropertyIds: string[];
}

export interface AlgorithmDoc {
  id: string;
  aliases: string[];
  name: string;
  shortName: string;
  category: 'Invariant Computation' | 'Isomorphism & Simplification' | 'Enumeration & Standardization' | 'Classical / Reference';
  implementedInAtlas: boolean;
  summary: string;
  howItWorks: string[];
  complexityAndLimits: string;
  propertyIds: string[];
  relatedAlgorithmIds: string[];
}

export const PROPERTY_DOCS: readonly PropertyDoc[] = [
  {
    id: 'abelianization',
    label: 'Abelianization G/[G,G]',
    shortName: 'Abelianization',
    decidability: 'Decidable',
    summary:
      'The largest abelian quotient of G, obtained by forcing all generators to commute.',
    definition:
      'For a finitely presented group G = ⟨x₁, …, xᵣ | r₁, …, rₘ⟩, the abelianization is the quotient G^ab = G/[G, G], where [G, G] is the commutator subgroup. By the Fundamental Theorem of Finitely Generated Abelian Groups, G^ab ≅ ℤ^β₁ ⊕ ℤ/d₁ℤ ⊕ ⋯ ⊕ ℤ/dₖℤ with d₁ | d₂ | ⋯ | dₖ (dᵢ > 1). The integer β₁ is the first Betti number (free rank).',
    decidabilityExplanation:
      'Fully decidable in polynomial time (up to intermediate integer growth). Because every relator in G^ab reduces to its net generator exponent vector, G^ab is completely determined by the integer relation matrix M ∈ ℤ^{m×r}, whose Smith Normal Form yields the exact invariant factors dᵢ and free rank β₁.',
    atlasBehavior:
      'Computed automatically client-side for every presentation. Also used directly to deduce Perfect (G^ab = 0), Infinite (β₁ > 0), Non-trivial (G^ab ≠ 0), Non-free (torsion > 0), and Proper finite-index subgroup (G^ab ≠ 0).',
    algorithmIds: ['smith_normal_form'],
    relatedPropertyIds: ['perfect', 'finite', 'free', 'lcs_2', 'metabelian_quotient'],
  },
  {
    id: 'lcs_2',
    label: 'LCS factor γ₂(G)/γ₃(G)',
    shortName: 'LCS factor γ₂/γ₃',
    decidability: 'Decidable',
    summary:
      'The class-2 lower central series quotient [G, G] / [[G, G], G], capturing the first non-abelian commutator layer.',
    definition:
      'The lower central series is defined recursively by γ₁(G) = G and γ_{k+1}(G) = [γ_k(G), G]. The second factor γ₂(G)/γ₃(G) = [G, G]/[[G, G], G] is a finitely generated abelian group that is an isomorphism invariant of G (and of its maximal class-2 nilpotent quotient G/γ₃(G)).',
    decidabilityExplanation:
      'Fully decidable for any finite presentation. Every word in a class-2 nilpotent group reduces to a unique Hall normal form using generator powers and basic commutators [xᵢ, xⱼ] (i < j), so the relators translate into a finite integer linear system solved via Smith Normal Form.',
    atlasBehavior:
      'Computed automatically client-side. A non-trivial γ₂/γ₃ immediately disproves Abelian; an infinite γ₂/γ₃ disproves Finite and Finite Exponent; and any deviation from Witt’s formula ℤ^{r(r-1)/2} (for r = β₁) disproves Free.',
    algorithmIds: ['nilpotent_quotient_c2', 'smith_normal_form'],
    relatedPropertyIds: ['abelianization', 'p_central_series', 'abelian', 'nilpotent', 'free'],
  },
  {
    id: 'p_central_series',
    label: 'Exponent-p central series (p=2,3,5)',
    shortName: 'Exponent-p series',
    decidability: 'Decidable',
    summary:
      'Exact 𝔽_p-dimensions of the first two quotients of the lower exponent-p central series for primes p = 2, 3, 5.',
    definition:
      'For a prime p, the lower exponent-p central series is defined by P₀(G) = G and P_{k+1}(G) = [P_k(G), G] · P_k(G)^p. Each quotient P_k(G)/P_{k+1}(G) is an elementary abelian p-group (a vector space over 𝔽_p). Its dimension vector [dim(P₀/P₁), dim(P₁/P₂)] is a strong isomorphism invariant.',
    decidabilityExplanation:
      'Fully decidable for any fixed prime p and class bound c. The quotient G/P_c(G) is a finite p-group whose presentation is obtained by linear algebra over 𝔽_p.',
    atlasBehavior:
      'Computed automatically client-side for p ∈ {2, 3, 5} up to class 2 and used by the conflict guard and statistics lower-bound solver to distinguish non-isomorphic groups.',
    algorithmIds: ['exponent_p_central_series'],
    relatedPropertyIds: ['lcs_2', 'abelianization', 'nilpotent'],
  },
  {
    id: 'alexander_polynomial',
    label: 'Alexander polynomial Δ(t)',
    shortName: 'Alexander polynomial',
    decidability: 'Decidable',
    summary:
      'Classical Laurent polynomial invariant Δ(t) ∈ ℤ[t, t⁻¹] derived from the Fox Jacobian when β₁(G) = 1.',
    definition:
      'When a group G has free abelian rank β₁(G) = 1, the abelianization map projects G onto ℤ = ⟨t⟩. Evaluating the Fox free derivatives ∂rᵢ/∂xⱼ in the group ring ℤ[t, t⁻¹] yields the Alexander matrix; the gcd of its (r−1)×(r−1) minors is the Alexander polynomial Δ(t), well-defined up to multiplication by units ±tⁿ and inversion t ↔ t⁻¹.',
    decidabilityExplanation:
      'Fully decidable whenever β₁(G) = 1 (and more generally for any fixed epimorphism G → ℤ). Computing Fox derivatives and polynomial gcds over ℤ[t, t⁻¹] is completely algorithmic.',
    atlasBehavior:
      'Computed automatically client-side whenever β₁(G) = 1 and canonicalized up to ±tⁿ and t ↔ t⁻¹. Especially powerful for distinguishing knot groups and 1-relator groups with G^ab ≅ ℤ; any Δ(t) ≠ 1 also disproves G ≅ F₁ = ℤ.',
    algorithmIds: ['fox_calculus', 'smith_normal_form'],
    relatedPropertyIds: ['abelianization', 'free'],
  },
  {
    id: 'subgroups_idx2',
    label: 'Index-2 subgroup abelianizations',
    shortName: 'Index-2 subgroups',
    decidability: 'Decidable',
    summary:
      'Exact multiset of abelianizations H/[H, H] across all subgroups H ≤ G of index 2.',
    definition:
      'Subgroups of index 2 correspond bijectively to surjective homomorphisms G → ℤ/2ℤ (equivalently, non-zero elements of Hom(G^ab, ℤ/2ℤ)). Computing the abelianization H/[H, H] of every such subgroup produces a canonical multiset invariant of G.',
    decidabilityExplanation:
      'Fully decidable for every finitely presented group. Index-2 subgroups are read directly from G^ab / 2G^ab, and Reidemeister–Schreier yields an exact finite presentation (and SNF abelianization) for each subgroup.',
    atlasBehavior:
      'Computed automatically client-side whenever dim_{𝔽₂}(G^ab/2) ≤ 5. Any index-2 subgroup with infinite abelianization proves G infinite; any torsion or deviation from Nielsen–Schreier rank 1 + 2(β₁ − 1) disproves Free.',
    algorithmIds: ['reidemeister_schreier', 'smith_normal_form'],
    relatedPropertyIds: ['subgroups_idx3', 'subgroups_idx4', 'has_finite_index_subgroup', 'finite', 'free'],
  },
  {
    id: 'subgroups_idx3',
    label: 'Index-3 subgroup abelianizations',
    shortName: 'Index-3 subgroups',
    decidability: 'Decidable',
    summary:
      'Exact multiset of abelianizations H/[H, H] (with conjugacy class sizes) over all index-3 subgroups.',
    definition:
      'Conjugacy classes of index-3 subgroups correspond to S₃-conjugacy orbits of transitive homomorphisms G → S₃. For each orbit, H = Stab_G(1) has a well-defined abelianization H/[H, H] and conjugacy class size c = [G : N_G(H)] ∈ {1, 3}.',
    decidabilityExplanation:
      'Fully decidable for every fixed finite index n: there are finitely many maps X → Sₙ to test for relator preservation and transitivity, and Reidemeister–Schreier + SNF computes H/[H, H] exactly.',
    atlasBehavior:
      'Computed automatically client-side for rank ≤ 4. Provides strong separation even for groups with identical abelianizations, proves infinity when any H^ab is infinite, and checks Nielsen–Schreier obstructions to freeness.',
    algorithmIds: ['reidemeister_schreier', 'aut_orbit_hom_search', 'smith_normal_form'],
    relatedPropertyIds: ['subgroups_idx2', 'subgroups_idx4', 'has_finite_index_subgroup', 'finite', 'free'],
  },
  {
    id: 'subgroups_idx4',
    label: 'Index-4 subgroup abelianizations',
    shortName: 'Index-4 subgroups',
    decidability: 'Decidable',
    summary:
      'Exact multiset of abelianizations H/[H, H] (with conjugacy class sizes) over all index-4 subgroups.',
    definition:
      'Conjugacy classes of index-4 subgroups correspond to S₄-conjugacy orbits of transitive actions G → S₄. Recording each stabilizer’s abelianization H/[H, H] together with its conjugacy class size c yields a rich isomorphism invariant.',
    decidabilityExplanation:
      'Fully decidable for any finite presentation via exhaustive transitive action enumeration into S₄ followed by Reidemeister–Schreier abelianization.',
    atlasBehavior:
      'Computed automatically client-side for rank ≤ 3. Distinguishes subtle finite and infinite groups (including many 2-generator groups with identical index-2 and index-3 profiles).',
    algorithmIds: ['reidemeister_schreier', 'aut_orbit_hom_search', 'smith_normal_form'],
    relatedPropertyIds: ['subgroups_idx2', 'subgroups_idx3', 'has_finite_index_subgroup', 'finite', 'free'],
  },
  {
    id: 'metabelian_quotient',
    label: 'Metabelian quotient G′/G″',
    shortName: 'Metabelian quotient',
    decidability: 'Decidable',
    summary:
      'Abelianization of the commutator subgroup G′ = [G, G] whenever G^ab is finite.',
    definition:
      'The second derived quotient G′/G″ = [G, G] / [[G, G], [G, G]] is the abelianization of the commutator subgroup G′. When G^ab = G/G′ is finite, G′ has finite index |G^ab| in G and is therefore itself finitely presented.',
    decidabilityExplanation:
      'Fully decidable whenever G^ab is finite (since G′ has known finite index |G^ab|, allowing Reidemeister–Schreier on the regular coset action of G on G^ab). When G^ab is infinite, G′ need not be finitely generated.',
    atlasBehavior:
      'Computed automatically client-side whenever 1 < |G^ab| ≤ 64. If G′/G″ ≠ 0, G is provably non-abelian; if G′/G″ is infinite, G is provably infinite.',
    algorithmIds: ['reidemeister_schreier', 'smith_normal_form'],
    relatedPropertyIds: ['abelianization', 'abelian', 'finite', 'solvable'],
  },
  {
    id: 'hom_counts',
    label: 'Homomorphism counts |Hom(G, Q)|',
    shortName: 'Homomorphism counts',
    decidability: 'Decidable',
    summary:
      'Exact counts of homomorphisms |Hom(G, Q)| and epimorphisms |Epi(G, Q)| into small finite reference groups Q.',
    definition:
      'For any fixed finite group Q, the set Hom(G, Q) of group homomorphisms G → Q is finite (bounded by |Q|^r where r = |X|). Both |Hom(G, Q)| and the number of surjections |Epi(G, Q)| are strict isomorphism invariants of G.',
    decidabilityExplanation:
      'Fully decidable for any fixed finite target group Q: a map X → Q extends to a homomorphism G → Q if and only if every relator evaluates to 1 in Q.',
    atlasBehavior:
      'Computed automatically client-side using Aut(Q) orbit-stabilizer symmetry reduction over non-abelian reference targets (such as S₃, A₄, D₄, Q₈, S₄, A₅, PSL(2, 7)). Any epimorphism onto a non-abelian / non-nilpotent / non-solvable Q immediately disproves those properties for G.',
    algorithmIds: ['aut_orbit_hom_search'],
    relatedPropertyIds: ['trivial', 'abelian', 'nilpotent', 'solvable', 'has_finite_index_subgroup'],
  },
  {
    id: 'perfect',
    label: 'Perfect (G = [G,G])',
    shortName: 'Perfect',
    decidability: 'Decidable',
    summary:
      'A group G is perfect if it equals its own commutator subgroup, i.e., G/[G, G] = 0.',
    definition:
      'G is perfect iff [G, G] = G, equivalently iff G admits no non-trivial abelian quotient (G^ab = 0). Examples include the trivial group {1}, all non-abelian simple groups such as A₅, and binary icosahedral groups.',
    decidabilityExplanation:
      'Fully decidable! Despite the Adian–Rabin theorem making most properties undecidable, being perfect depends solely on the abelianization G/[G, G], which is computable via Smith Normal Form.',
    atlasBehavior:
      'Decided automatically for every presentation from Smith Normal Form. Notice that a non-trivial perfect group is also provably non-free.',
    algorithmIds: ['smith_normal_form'],
    relatedPropertyIds: ['abelianization', 'trivial', 'solvable', 'free'],
  },
  {
    id: 'trivial',
    label: 'Trivial (|G| = 1)',
    shortName: 'Trivial',
    decidability: 'Semi-decidable',
    summary:
      'Whether G consists solely of the identity element (G ≅ {1}, standard ID 0).',
    definition:
      'A presentation ⟨X | R⟩ defines the trivial group if and only if every generator x ∈ X lies in the normal closure ⟨⟨R⟩⟩ of the relators in the free group F(X).',
    decidabilityExplanation:
      'Undecidable in general (Adian–Rabin theorem, 1955–1958), but semi-decidable: if G = {1}, enumerating finite products of conjugates of relators (or running Knuth–Bendix / Todd–Coxeter) is guaranteed to eventually witness x = 1 for every generator x ∈ X. Conversely, any non-trivial quotient (abelianization, subgroup, or finite epimorphism) proves G ≠ {1}, though no algorithm can detect all non-trivial presentations.',
    atlasBehavior:
      'Proved true via empty presentation, rank-1 gcd = 1, or a verified isomorphism certificate to standard ID 0. Disproved automatically whenever G^ab ≠ 0, a low-index subgroup exists, or G surjects onto a non-trivial finite group Q.',
    algorithmIds: [
      'proof_knuth_bendix',
      'tietze_simplification',
      'conjugate_witness_verification',
      'smith_normal_form',
      'aut_orbit_hom_search',
      'reidemeister_schreier',
      'todd_coxeter',
    ],
    relatedPropertyIds: ['finite', 'free', 'perfect', 'has_finite_index_subgroup'],
  },
  {
    id: 'finite',
    label: 'Finite (and order |G|)',
    shortName: 'Finite',
    decidability: 'Semi-decidable',
    summary:
      'Whether G has finitely many elements, together with its exact order |G| when known.',
    definition:
      'A group G is finite if its cardinality |G| < ∞. When proven finite in the Atlas, the invariant value records the exact order |G| (when determined) alongside the proof method.',
    decidabilityExplanation:
      'Undecidable in general (being finite is a Markov property, hence undecidable by Adian–Rabin), but semi-decidable: Todd–Coxeter coset enumeration on the trivial subgroup {1} is guaranteed to terminate and return the exact order |G| whenever G is finite, while it may run forever if G is infinite. Infinity can often be proved by exhibiting an infinite quotient or a finite-index subgroup with positive Betti number.',
    atlasBehavior:
      'Proved finite automatically for trivial and finite rank-1 cyclic presentations (and via seeded/verified finite proofs or isomorphism propagation). Proved infinite automatically whenever β₁(G) > 0, β₁(γ₂/γ₃) > 0, G′/G″ is infinite, or any index-2/3/4 subgroup has infinite abelianization.',
    algorithmIds: [
      'todd_coxeter',
      'smith_normal_form',
      'nilpotent_quotient_c2',
      'reidemeister_schreier',
      'rank_1_classification',
      'classical_seed',
    ],
    relatedPropertyIds: ['trivial', 'free', 'finite_exponent', 'abelianization'],
  },
  {
    id: 'free',
    label: 'Free (and rank r)',
    shortName: 'Free',
    decidability: 'Semi-decidable',
    summary:
      'Whether G is isomorphic to a free group F_r, displaying its exact rank r when proven free.',
    definition:
      'A group G is free of rank r ≥ 0 (denoted F_r) if it is isomorphic to ⟨x₁, …, xᵣ | ⟩ with no non-trivial relations: F₀ = {1}, F₁ ≅ ℤ, F₂ = ⟨a, b | ⟩, etc. By the invariance of rank (since F_r^ab ≅ ℤ^r), the rank r is uniquely determined.',
    decidabilityExplanation:
      'Undecidable in general (being free is a Markov property, so Adian–Rabin applies), yet semi-decidable! One can dovetail over ranks r = 0, 1, 2, … and search for verified isomorphism certificates G ≅ F_r (equivalently Tietze transformations to a relator-free presentation). For special families such as 2-generator 1-relator groups with G^ab ≅ ℤ, Whitehead’s algorithm decides freeness (G ≅ ℤ) completely.',
    atlasBehavior:
      'Proved true (with rank r) automatically for trivial (F₀), relator-free presentations (F_r), and 2-generator 1-relator presentations with a primitive relator in F₂ (F₁ ≅ ℤ), and propagated across isomorphism classes. Disproved automatically via torsion in G^ab, non-trivial finite order, Witt’s formula on γ₂/γ₃ ≠ ℤ^{r(r-1)/2}, Nielsen–Schreier rank/torsion checks on index-2/3/4 subgroups, non-trivial Alexander polynomial Δ(t) ≠ 1, or non-abelianity when β₁ ≤ 1.',
    algorithmIds: [
      'whitehead_primitivity_f2',
      'free_group_obstruction',
      'tietze_simplification',
      'proof_knuth_bendix',
      'smith_normal_form',
      'nilpotent_quotient_c2',
      'reidemeister_schreier',
      'fox_calculus',
      'rank_1_classification',
    ],
    relatedPropertyIds: ['finite', 'trivial', 'abelianization', 'lcs_2', 'alexander_polynomial'],
  },
  {
    id: 'abelian',
    label: 'Abelian',
    shortName: 'Abelian',
    decidability: 'Semi-decidable',
    summary:
      'Whether all elements of G commute (xy = yx for all x, y ∈ G).',
    definition:
      'A finitely presented group G = ⟨X | R⟩ is abelian if and only if every commutator [xᵢ, xⱼ] = xᵢxⱼxᵢ⁻¹xⱼ⁻¹ represents the identity element in G (equivalently, G ≅ G/[G, G]).',
    decidabilityExplanation:
      'Undecidable in general (Markov property by Adian–Rabin), but semi-decidable: if G is abelian, searching for conjugate-product witnesses proving [xᵢ, xⱼ] = 1 for all generator pairs eventually terminates. Non-abelianity can be proved by exhibiting any non-abelian quotient or non-trivial commutator layer.',
    atlasBehavior:
      'Proved true for trivial, rank-1 cyclic, and Whitehead-primitive F₂ presentations (plus seeded proofs and isomorphism propagation). Disproved automatically via non-trivial γ₂/γ₃, non-trivial G′/G″, non-primitive 2-gen 1-relator with G^ab ≅ ℤ, or any epimorphism onto a non-abelian finite group Q.',
    algorithmIds: [
      'nilpotent_quotient_c2',
      'reidemeister_schreier',
      'aut_orbit_hom_search',
      'whitehead_primitivity_f2',
      'rank_1_classification',
      'proof_knuth_bendix',
      'classical_seed',
    ],
    relatedPropertyIds: ['abelianization', 'nilpotent', 'solvable', 'lcs_2', 'metabelian_quotient'],
  },
  {
    id: 'nilpotent',
    label: 'Nilpotent',
    shortName: 'Nilpotent',
    decidability: 'Semi-decidable',
    summary:
      'Whether the lower central series γ₁(G) ⊇ γ₂(G) ⊇ ⋯ reaches {1} in finitely many steps.',
    definition:
      'A group G is nilpotent of class at most c if γ_{c+1}(G) = {1}, meaning every (c+1)-fold nested commutator vanishes in G. Every abelian group is nilpotent of class ≤ 1, and every finite p-group is nilpotent.',
    decidabilityExplanation:
      'Undecidable in general (Adian–Rabin), but semi-decidable via Sims’s algorithm (1987): one can test nilpotency of class c = 1, 2, 3, … sequentially by computing the maximal class-c nilpotent quotient and verifying whether the kernel is trivial. Non-nilpotency can be certified by any epimorphism onto a non-nilpotent finite group (such as S₃ or A₄).',
    atlasBehavior:
      'Proved true whenever G is proven abelian; disproved automatically whenever G surjects onto a non-nilpotent finite reference group Q (e.g., S₃, A₄, S₄, A₅, PSL(2, 7)).',
    algorithmIds: ['sims_nilpotency', 'aut_orbit_hom_search', 'nilpotent_quotient_c2', 'rank_1_classification'],
    relatedPropertyIds: ['abelian', 'solvable', 'lcs_2', 'p_central_series'],
  },
  {
    id: 'has_finite_index_subgroup',
    label: 'Proper finite-index subgroup',
    shortName: 'Proper finite-index subgroup',
    decidability: 'Semi-decidable',
    summary:
      'Whether G possesses at least one proper subgroup H < G with finite index [G : H] < ∞.',
    definition:
      'A group G has a proper subgroup of finite index n ≥ 2 if and only if G admits a transitive permutation action G → Sₙ (equivalently, G has a non-trivial finite quotient). Infinite simple groups and the Higman group have no proper finite-index subgroups.',
    decidabilityExplanation:
      'Semi-decidable (recursively enumerable for true instances): dovetailing over n = 2, 3, 4, … and enumerating transitive homomorphisms G → Sₙ is guaranteed to halt if a proper finite-index subgroup exists, though it cannot in general certify that none exists (e.g., recognizing the trivial group reduces to it).',
    atlasBehavior:
      'Proved true automatically whenever G^ab ≠ 0, any index-2/3/4 subgroup is found, or G surjects onto any non-trivial finite reference group Q. Proved false for the trivial group.',
    algorithmIds: ['reidemeister_schreier', 'aut_orbit_hom_search', 'smith_normal_form'],
    relatedPropertyIds: ['subgroups_idx2', 'subgroups_idx3', 'subgroups_idx4', 'hom_counts', 'trivial'],
  },
  {
    id: 'solvable',
    label: 'Solvable',
    shortName: 'Solvable',
    decidability: 'Open',
    summary:
      'Whether the derived series G^(0) ⊇ G^(1) ⊇ G^(2) ⊇ ⋯ reaches {1} in finitely many steps.',
    definition:
      'Define the derived series by G^(0) = G and G^(k+1) = [G^(k), G^(k)]. G is solvable if G^(d) = {1} for some finite derived length d ≥ 0. Every nilpotent (and hence abelian) group is solvable, while non-abelian simple groups like A₅ are not.',
    decidabilityExplanation:
      'Undecidable by Adian–Rabin, and whether solvability (or even metabelianity) of finitely presented groups is semi-decidable remains a famous open problem! Unlike nilpotency, free solvable groups of derived length ≥ 2 are not finitely presented, so checking finitely many commutator laws is insufficient.',
    atlasBehavior:
      'Proved true whenever G is proven abelian (or nilpotent); disproved automatically whenever G surjects onto a non-solvable finite reference group such as A₅ or PSL(2, 7).',
    algorithmIds: ['aut_orbit_hom_search', 'reidemeister_schreier', 'rank_1_classification'],
    relatedPropertyIds: ['abelian', 'nilpotent', 'metabelian_quotient', 'perfect'],
  },
  {
    id: 'finite_exponent',
    label: 'Finite exponent',
    shortName: 'Finite exponent',
    decidability: 'Not semi-decidable',
    summary:
      'Whether there exists a positive integer n ≥ 1 such that gⁿ = 1 for every element g ∈ G.',
    definition:
      'The exponent of G is the least positive integer n such that gⁿ = 1 for all g ∈ G (if such an n exists). Every finite group has finite exponent dividing |G|; infinite Burnside groups B(m, n) also have finite exponent for sufficiently large n.',
    decidabilityExplanation:
      'Neither decidable nor semi-decidable in general! Checking xⁿ = 1 on the generators does not imply gⁿ = 1 for all words g ∈ G, and infinite finitely presented groups of finite exponent are closely tied to the Burnside problem and non-recursively enumerable properties.',
    atlasBehavior:
      'Proved true automatically whenever G is proven finite (e.g., trivial or finite cyclic). Disproved automatically whenever G surjects onto ℤ (via infinite abelianization, infinite γ₂/γ₃, infinite G′/G″, or an infinite-abelianization finite-index subgroup).',
    algorithmIds: ['smith_normal_form', 'nilpotent_quotient_c2', 'reidemeister_schreier', 'rank_1_classification'],
    relatedPropertyIds: ['finite', 'abelianization', 'lcs_2'],
  },
];

export const ALGORITHM_DOCS: readonly AlgorithmDoc[] = [
  {
    id: 'smith_normal_form',
    aliases: ['smith_normal_form', 'abelianization_free_rank', 'abelianization_quotient'],
    name: 'Smith Normal Form (SNF) over ℤ',
    shortName: 'Smith Normal Form',
    category: 'Invariant Computation',
    implementedInAtlas: true,
    summary:
      'Exact integer matrix diagonalization computing abelianizations G/[G, G], Betti numbers, and torsion factors.',
    howItWorks: [
      'Form the m × r integer relation matrix M where entry M_{i,j} is the net exponent sum of generator x_j in relator r_i.',
      'Apply unimodular row and column operations over ℤ (using arbitrary-precision BigInt arithmetic to prevent overflow) until M is diagonal with non-negative entries d₁ | d₂ | ⋯ | d_k.',
      'Read off the free rank β₁ = r − k and the non-unit torsion invariant factors d_i > 1.',
      'When unimodular transform matrices (U, V) are also tracked, the columns of V directly parametrize homomorphisms G → ℤ/2ℤ and finite abelian quotients.',
    ],
    complexityAndLimits:
      'Runs in milliseconds client-side for presentations in the Atlas using BigInt pivoting. Exact with zero false positives or floating-point drift.',
    propertyIds: [
      'abelianization',
      'perfect',
      'trivial',
      'finite',
      'free',
      'has_finite_index_subgroup',
      'finite_exponent',
      'lcs_2',
      'subgroups_idx2',
      'subgroups_idx3',
      'subgroups_idx4',
      'metabelian_quotient',
    ],
    relatedAlgorithmIds: ['nilpotent_quotient_c2', 'reidemeister_schreier', 'fox_calculus'],
  },
  {
    id: 'nilpotent_quotient_c2',
    aliases: ['nilpotent_quotient_c2'],
    name: 'Class-2 Nilpotent Quotient (Hall Normal Form + SNF)',
    shortName: 'Nilpotent Quotient (c=2)',
    category: 'Invariant Computation',
    implementedInAtlas: true,
    summary:
      'Computes the exact class-2 lower central series factor γ₂(G)/γ₃(G) by collecting relators into Hall commutator normal form.',
    howItWorks: [
      'Rewrite every relator word in the free class-2 nilpotent group F_r / γ₃(F_r) using the collector identity x_j · x_i = x_i · x_j · [x_j, x_i] (where commutators are central).',
      'Extract linear relations on the r generators and the r(r−1)/2 basic commutators [x_i, x_j] (i < j), plus induced commutator relations from pairs of generator relations.',
      'Reduce the commutator block via Smith Normal Form over ℤ to obtain the exact abelian group structure of γ₂(G)/γ₃(G).',
      'Compare against Witt’s formula γ₂(F_r)/γ₃(F_r) ≅ ℤ^{r(r-1)/2} to detect non-free groups even when G^ab is torsion-free.',
    ],
    complexityAndLimits:
      'Polynomial in rank r and total relator length; runs live client-side in sub-millisecond time for typical Atlas presentations.',
    propertyIds: ['lcs_2', 'abelian', 'finite', 'free', 'finite_exponent', 'nilpotent'],
    relatedAlgorithmIds: ['smith_normal_form', 'exponent_p_central_series', 'sims_nilpotency'],
  },
  {
    id: 'exponent_p_central_series',
    aliases: ['exponent_p_central_series'],
    name: 'Lower Exponent-p Central Series (p = 2, 3, 5)',
    shortName: 'Exponent-p Central Series',
    category: 'Invariant Computation',
    implementedInAtlas: true,
    summary:
      'Computes exact 𝔽_p-vector-space dimensions [dim(P₀/P₁), dim(P₁/P₂)] via modular Gaussian elimination.',
    howItWorks: [
      'For each prime p ∈ {2, 3, 5}, evaluate every relator in the free class-2 exponent-p group F_r / P₂(F_r), tracking generator exponents mod p, p-th powers, and basic commutators [x_i, x_j] mod p.',
      'Form the linear relation matrices over the finite field 𝔽_p for layer P₀/P₁ and layer P₁/P₂.',
      'Compute exact matrix ranks over 𝔽_p via Gaussian elimination to yield the canonical dimension signature.',
    ],
    complexityAndLimits:
      'Fast O(r⁴) finite-field elimination over 𝔽_p (no BigInt blowup); runs live client-side for small and moderate ranks.',
    propertyIds: ['p_central_series', 'nilpotent'],
    relatedAlgorithmIds: ['nilpotent_quotient_c2', 'smith_normal_form'],
  },
  {
    id: 'fox_calculus',
    aliases: ['fox_calculus'],
    name: 'Fox Free Differential Calculus (Alexander Polynomial)',
    shortName: 'Fox Calculus',
    category: 'Invariant Computation',
    implementedInAtlas: true,
    summary:
      'Computes canonical Alexander polynomials Δ(t) ∈ ℤ[t, t⁻¹] whenever β₁(G) = 1.',
    howItWorks: [
      'Compute the unique (up to sign) epimorphism α: G → ℤ = ⟨t⟩ from Smith Normal Form when β₁(G) = 1.',
      'Differentiate each relator r_i with respect to each generator x_j using Fox’s product rule ∂(uv)/∂x = ∂u/∂x + u · ∂v/∂x and map coefficients through α into ℤ[t, t⁻¹].',
      'Form the Alexander Jacobian matrix J(t) and compute the gcd of its (r−1)×(r−1) minors (first elementary ideal).',
      'Canonicalize the resulting Laurent polynomial up to units ±tⁿ and orientation reversal t ↔ t⁻¹.',
    ],
    complexityAndLimits:
      'Runs automatically client-side whenever β₁(G) = 1 and presentation rank is small enough for exact determinant expansion.',
    propertyIds: ['alexander_polynomial', 'free'],
    relatedAlgorithmIds: ['smith_normal_form', 'whitehead_primitivity_f2'],
  },
  {
    id: 'reidemeister_schreier',
    aliases: ['reidemeister_schreier', 'reidemeister_schreier_derived'],
    name: 'Reidemeister–Schreier Subgroup Presentation & Abelianization',
    shortName: 'Reidemeister–Schreier',
    category: 'Invariant Computation',
    implementedInAtlas: true,
    summary:
      'Constructs Schreier generators and exact abelianizations H/[H, H] for finite-index subgroups from their coset action.',
    howItWorks: [
      'Given a transitive right coset action of G on {0, …, n−1} (from G^ab/2 for index 2, Sₙ-orbits for index 3–4, or the regular action on finite G^ab for G′), build a BFS Schreier spanning tree rooted at coset 0.',
      'Assign one Schreier generator column to each non-tree directed edge (c, x_g) in the Schreier coset graph.',
      'Trace every relator r_i starting from every coset c ∈ {0, …, n−1}, accumulating net exponents on non-tree edges into the Schreier abelianization matrix.',
      'Compute the Smith Normal Form of the Schreier matrix to get the exact abelianization H/[H, H], detecting infinite quotients and Nielsen–Schreier obstructions to freeness.',
    ],
    complexityAndLimits:
      'Exact and polynomial in index × total relator length. Gated in the client by index ≤ 4 (rank ≤ 3–4) and |G^ab| ≤ 64 for the metabelian quotient G′/G″.',
    propertyIds: [
      'subgroups_idx2',
      'subgroups_idx3',
      'subgroups_idx4',
      'metabelian_quotient',
      'trivial',
      'finite',
      'free',
      'abelian',
      'has_finite_index_subgroup',
      'finite_exponent',
    ],
    relatedAlgorithmIds: ['smith_normal_form', 'aut_orbit_hom_search'],
  },
  {
    id: 'aut_orbit_hom_search',
    aliases: ['aut_orbit_hom_search', 'finite_quotient_epimorphism'],
    name: 'Aut(Q)-Orbit Homomorphism & Epimorphism Search',
    shortName: 'Aut(Q) Homomorphism Search',
    category: 'Invariant Computation',
    implementedInAtlas: true,
    summary:
      'Counts exact |Hom(G, Q)| and |Epi(G, Q)| into small finite reference groups using automorphism symmetry reduction.',
    howItWorks: [
      'Represent each small finite target group Q (such as S₃, A₄, D₄, Q₈, S₄, A₅, PSL(2, 7)) with precomputed multiplication tables and Aut(Q) orbits.',
      'Branch over generator images φ(x₁), …, φ(xᵣ) ∈ Q, fixing φ(x₁) to one representative per Aut(Q)-orbit (and using stabilizer orbits for subsequent generators) to avoid redundant symmetric tuples.',
      'Prune as soon as any relator depending only on assigned generators fails to evaluate to 1_Q; multiply surviving solutions by their orbit size.',
      'Check whether the assigned images generate all of Q to separate |Epi(G, Q)| from |Hom(G, Q)|.',
    ],
    complexityAndLimits:
      'Target groups are selected by rank so each presentation finishes in milliseconds client-side. Any epimorphism onto Q immediately transfers negative properties (non-trivial, non-abelian, non-nilpotent, non-solvable).',
    propertyIds: [
      'hom_counts',
      'trivial',
      'abelian',
      'nilpotent',
      'solvable',
      'has_finite_index_subgroup',
      'subgroups_idx3',
      'subgroups_idx4',
    ],
    relatedAlgorithmIds: ['reidemeister_schreier'],
  },
  {
    id: 'whitehead_primitivity_f2',
    aliases: ['whitehead_primitivity_f2'],
    name: 'Whitehead Primitivity Test in F₂',
    shortName: 'Whitehead Primitivity (F₂)',
    category: 'Invariant Computation',
    implementedInAtlas: true,
    summary:
      'Decides whether a single relator w ∈ F₂ is part of a free basis, completely classifying ⟨a, b | w⟩ with G^ab ≅ ℤ.',
    howItWorks: [
      'Applies to 2-generator, 1-relator presentations ⟨a, b | w⟩ whose abelianization is ℤ.',
      'By Whitehead’s Peak Reduction Theorem, w is primitive in F₂ if and only if cyclic reduction plus length-decreasing Nielsen/Whitehead automorphisms (e.g., a ↦ ab±¹, b ↦ ba±¹) shorten w to a single generator of length 1.',
      'By Magnus’s Normal-Closure Theorem, ⟨a, b | w⟩ ≅ ℤ (free of rank 1, abelian) if and only if w is primitive in F₂; otherwise the group is provably non-abelian and non-free.',
    ],
    complexityAndLimits:
      'Linear/quadratic in |w| for F₂; exact decision procedure with zero false positives.',
    propertyIds: ['free', 'abelian', 'nilpotent', 'solvable'],
    relatedAlgorithmIds: ['tietze_simplification', 'fox_calculus'],
  },
  {
    id: 'rank_1_classification',
    aliases: ['rank_1_classification', 'empty_presentation', 'relator_free_presentation'],
    name: 'Structural & Rank-1 (Cyclic / Free) Classification',
    shortName: 'Rank-1 & Structural Rules',
    category: 'Invariant Computation',
    implementedInAtlas: true,
    summary:
      'Immediate exact classification for the empty presentation, relator-free presentations F_r, and 1-generator cyclic presentations.',
    howItWorks: [
      'Empty presentation ⟨ | ⟩ (ID 0): uniquely the trivial group F₀ = {1}, which is finite (order 1), free (rank 0), abelian, nilpotent, solvable, and of exponent 1.',
      'Relator-free presentation ⟨x₁, …, xᵣ | ⟩: every free-product factor has zero relators, immediately certifying Free of rank r (F_r).',
      '1-generator presentation ⟨a | a^{k₁}, …, a^{kₘ}⟩: completely classified by d = gcd(k₁, …, kₘ) — infinite cyclic ℤ if d = 0, trivial if d = 1, or finite cyclic ℤ/dℤ of order d if d ≥ 2.',
    ],
    complexityAndLimits:
      'O(total relator length) exact classification.',
    propertyIds: ['trivial', 'finite', 'free', 'abelian', 'nilpotent', 'solvable', 'finite_exponent'],
    relatedAlgorithmIds: ['smith_normal_form', 'free_group_obstruction'],
  },
  {
    id: 'free_group_obstruction',
    aliases: ['free_group_obstruction'],
    name: 'Free-Group Structural Obstructions',
    shortName: 'Free-Group Obstructions',
    category: 'Invariant Computation',
    implementedInAtlas: true,
    summary:
      'Deduces non-freeness by combining exact invariants against theorems that every free group F_r must satisfy.',
    howItWorks: [
      'Abelianization obstruction: F_r^ab ≅ ℤ^r is torsion-free, so any torsion in G/[G, G] disproves freeness.',
      'Witt’s formula obstruction: γ₂(F_r)/γ₃(F_r) ≅ ℤ^{r(r-1)/2}, so any mismatch in torsion or rank disproves freeness.',
      'Nielsen–Schreier obstruction: every index-n subgroup H ≤ F_r is free of rank 1 + n(r − 1), so any torsion or rank mismatch in H/[H, H] disproves freeness.',
      'Cross-property obstructions: any non-trivial perfect group, any non-trivial finite group, or any non-abelian group with G^ab ∈ {0, ℤ} cannot be free.',
    ],
    complexityAndLimits:
      'Zero additional asymptotic cost beyond the underlying decidable invariants; mathematically 100% sound (one-sided obstruction test).',
    propertyIds: ['free'],
    relatedAlgorithmIds: ['smith_normal_form', 'nilpotent_quotient_c2', 'reidemeister_schreier', 'whitehead_primitivity_f2'],
  },
  {
    id: 'proof_knuth_bendix',
    aliases: ['proof-kb-v1', 'proof_kb', 'proof_knuth_bendix'],
    name: 'Proof-Carrying Knuth–Bendix Completion',
    shortName: 'Proof-Carrying Knuth–Bendix',
    category: 'Isomorphism & Simplification',
    implementedInAtlas: true,
    summary:
      'Synthesizes explicit conjugate-product triviality witnesses for isomorphism certificates inside a Web Worker.',
    howItWorks: [
      'Orient presentation relators into a shortlex string rewriting system while attaching a conjugate-product proof trace to every rewrite rule.',
      'Resolve critical pairs (overlaps between left-hand sides of rewrite rules) to derive new rules, composing their proof traces algebraically in the free group.',
      'Reduce each isomorphism obligation word (Φ(rᵢ), Ψ(sⱼ), Ψ(Φ(x))x⁻¹, Φ(Ψ(y))y⁻¹) to the empty word using the derived rules.',
      'Emit the resulting finite conjugate-product witness bundle, which is independently re-verified by the deterministic linear-time checker.',
    ],
    complexityAndLimits:
      'Semi-decision procedure bounded by configurable rule limits and wall-clock timeouts in the Web Worker. Even if completion does not become confluent, partial rule sets often reduce the target obligations cleanly.',
    propertyIds: ['trivial', 'free', 'abelian'],
    relatedAlgorithmIds: ['conjugate_witness_verification', 'tietze_simplification'],
  },
  {
    id: 'tietze_simplification',
    aliases: ['tietze-kb-v1', 'tietze_kb', 'tietze_simplification'],
    name: 'Havas / Nielsen Tietze Simplification',
    shortName: 'Tietze Simplification',
    category: 'Isomorphism & Simplification',
    implementedInAtlas: true,
    summary:
      'Simplifies presentations via generator eliminations, substring substitutions, and Nielsen automorphisms while tracking explicit isomorphisms.',
    howItWorks: [
      'Apply Tietze moves: eliminate generators occurring once in a relator, replace long subwords using shorter relators, and apply length-reducing Nielsen automorphisms (xᵢ ↦ xᵢ xⱼ±¹).',
      'Track the exact forward map Φ and inverse map Ψ at every elementary move so the final simplified presentation comes with a candidate isomorphism.',
      'Certify the composed (Φ, Ψ) with explicit conjugate-product witnesses (via proof-carrying Knuth–Bendix) so every discovered link is machine-verified.',
    ],
    complexityAndLimits:
      'Heuristic search; never guaranteed to reach a globally minimal presentation (undecidable by Adian–Rabin), but merges large families of redundant presentations in practice.',
    propertyIds: ['trivial', 'free'],
    relatedAlgorithmIds: ['proof_knuth_bendix', 'conjugate_witness_verification', 'hyperoctahedral_standardization'],
  },
  {
    id: 'conjugate_witness_verification',
    aliases: ['manual-conjugate-v1', 'manual_witness', 'conjugate_witness_verification'],
    name: 'Deterministic Conjugate-Product Certificate Verification',
    shortName: 'Certificate Verifier',
    category: 'Isomorphism & Simplification',
    implementedInAtlas: true,
    summary:
      'Linear-time algebraic verifier checking that (Φ, Ψ) and its van Kampen conjugate-product witnesses prove G(P) ≅ G(Q).',
    howItWorks: [
      'Form all |R| + |S| + |X| + |Y| obligation words: Φ(rᵢ) in G(Q), Ψ(sⱼ) in G(P), Ψ(Φ(x))x⁻¹ in G(P), and Φ(Ψ(y))y⁻¹ in G(Q).',
      'For each obligation word w and its supplied witness list [(u₁, j₁, ε₁), …, (u_k, j_k, ε_k)], evaluate the free-group product ∏ uᵢ · r_{jᵢ}^{εᵢ} · uᵢ⁻¹.',
      'Free-reduce both sides and assert exact word equality in the free group (zero search, zero heuristics, 100% deterministic).',
    ],
    complexityAndLimits:
      'Strictly linear in total witness length. Runs automatically on every static and user-submitted certificate before it can enter the Atlas graph.',
    propertyIds: ['trivial'],
    relatedAlgorithmIds: ['proof_knuth_bendix', 'tietze_simplification'],
  },
  {
    id: 'hyperoctahedral_standardization',
    aliases: ['standardization', 'hyperoctahedral_standardization'],
    name: 'Hyperoctahedral (Bᵣ) Presentation Standardization',
    shortName: 'Presentation Standardization',
    category: 'Enumeration & Standardization',
    implementedInAtlas: true,
    summary:
      'Canonicalizes any input presentation modulo relator rotation/inversion, reordering, and signed generator permutations.',
    howItWorks: [
      'Perform relabeling-invariant abbreviation elimination: any generator occurring once in a relator is solved and substituted out, breaking ties by resulting total relator length and standard key.',
      'Decompose relators into connected components sharing generators (free-product factors).',
      'For each component of rank r, run an exact branch-and-bound search over the hyperoctahedral symmetry group Bᵣ (signed generator permutations), cyclic relator shifts, relator inversions, and length-block permutations to find the lexicographically minimal standard form.',
      'Encode the result into a lossless, URL-safe Standard ID (such as 0, 1, 2_abAB, or 1_aa~1_aa).',
    ],
    complexityAndLimits:
      'Exact canonicalization under presentation-level symmetries (distinct from full group isomorphism, which is undecidable). Branch-and-bound pruning keeps small-to-moderate ranks interactive.',
    propertyIds: ['abelianization'],
    relatedAlgorithmIds: ['tietze_simplification'],
  },
  {
    id: 'todd_coxeter',
    aliases: ['todd_coxeter'],
    name: 'Todd–Coxeter Coset Enumeration',
    shortName: 'Todd–Coxeter',
    category: 'Classical / Reference',
    implementedInAtlas: false,
    summary:
      'Classical semi-decision procedure that enumerates cosets of a subgroup H ≤ G and halts with exact index [G : H] whenever finite.',
    howItWorks: [
      'Maintain a partial coset table recording the action of generators and inverses on numbered cosets starting from coset 1 = H.',
      'Scan every relator from every active coset, deducing new table entries and merging coincident cosets whenever two paths must land on the same coset.',
      'When no gaps remain and all relators close on all cosets, the number of active cosets equals the exact index [G : H] (taking H = {1} yields |G|).',
    ],
    complexityAndLimits:
      'Guaranteed to halt if [G : H] < ∞, though peak coset count can grow arbitrarily large (no computable upper bound exists). Not yet implemented live in the browser; finite orders in the Atlas can be seeded or imported as certificates.',
    propertyIds: ['finite', 'trivial'],
    relatedAlgorithmIds: ['reidemeister_schreier', 'proof_knuth_bendix', 'classical_seed'],
  },
  {
    id: 'sims_nilpotency',
    aliases: ['sims_nilpotency'],
    name: "Sims's Nilpotency Algorithm",
    shortName: "Sims's Algorithm",
    category: 'Classical / Reference',
    implementedInAtlas: false,
    summary:
      'Semi-decision algorithm (1987) for testing whether a finitely presented group is nilpotent of class c = 1, 2, 3, …',
    howItWorks: [
      'For increasing class c = 1, 2, 3, …, compute a polycyclic presentation of the maximal class-c nilpotent quotient G / γ_{c+1}(G).',
      'Lift the quotient’s polycyclic generators back to words in G and attempt to prove (via rewriting / coset methods) that all relations of G / γ_{c+1}(G) already hold in G.',
      'If verification succeeds, G ≅ G / γ_{c+1}(G) is certified nilpotent of class ≤ c.',
    ],
    complexityAndLimits:
      'Guaranteed to terminate if G is nilpotent, but runs indefinitely on non-nilpotent groups unless stopped by an external obstruction (such as a non-nilpotent finite quotient). Referenced here for decidability completeness.',
    propertyIds: ['nilpotent'],
    relatedAlgorithmIds: ['nilpotent_quotient_c2', 'exponent_p_central_series', 'aut_orbit_hom_search'],
  },
  {
    id: 'classical_seed',
    aliases: ['classical_seed'],
    name: 'Classical Mathematical Seed Certificates',
    shortName: 'Classical Seed',
    category: 'Classical / Reference',
    implementedInAtlas: true,
    summary:
      'Curated mathematical facts for well-known benchmark groups (e.g., S₃, D₄, Q₈, V₄, A₅) stored in connections.json and propagated across isomorphism classes.',
    howItWorks: [
      'Standard benchmark presentations carry curated invariant records (such as finite order |S₃| = 6, |D₄| = 8, |Q₈| = 8) in public/data/connections.json.',
      'Whenever another presentation is linked via a machine-verified isomorphism certificate, the Atlas automatically propagates these proven invariants to every member of the equivalence class.',
    ],
    complexityAndLimits:
      'Instant lookup; protected by the Atlas invariant conflict guard so contradictory certificates are flagged before merging.',
    propertyIds: ['finite', 'abelian'],
    relatedAlgorithmIds: ['todd_coxeter', 'conjugate_witness_verification'],
  },
];

const PROPERTY_MAP = new Map<string, PropertyDoc>(
  PROPERTY_DOCS.map((p) => [p.id, p])
);

const ALGORITHM_MAP = new Map<string, AlgorithmDoc>(
  ALGORITHM_DOCS.map((a) => [a.id, a])
);

const ALGORITHM_ALIAS_MAP = new Map<string, string>();
for (const algo of ALGORITHM_DOCS) {
  ALGORITHM_ALIAS_MAP.set(algo.id, algo.id);
  for (const alias of algo.aliases) {
    ALGORITHM_ALIAS_MAP.set(alias, algo.id);
  }
}

export function getPropertyDoc(id: string): PropertyDoc | undefined {
  return PROPERTY_MAP.get(id);
}

export function resolveAlgorithmId(idOrAlias: string): string | undefined {
  return ALGORITHM_ALIAS_MAP.get(idOrAlias);
}

export function getAlgorithmDoc(idOrAlias: string): AlgorithmDoc | undefined {
  const canonical = ALGORITHM_ALIAS_MAP.get(idOrAlias);
  return canonical ? ALGORITHM_MAP.get(canonical) : undefined;
}

export function formatProofMethodLabel(idOrAlias: string): string {
  const doc = getAlgorithmDoc(idOrAlias);
  return doc ? doc.shortName : idOrAlias;
}

export function getDecidabilityBadgeClass(decidability: DecidabilityClass): string {
  switch (decidability) {
    case 'Decidable':
      return 'badge-true';
    case 'Semi-decidable':
      return 'badge-warn';
    case 'Not semi-decidable':
    case 'Open':
      return 'badge-false';
  }
}
