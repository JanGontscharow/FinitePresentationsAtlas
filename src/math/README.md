# Math Engine & Logical Infrastructure (`src/math/`)

This directory contains the pure TypeScript mathematical core of the Atlas of Finitely Presented Groups: presentation representation, canonical standardization & orderly enumeration, machine-checkable isomorphism proving/verification, decidable group invariants, and equivalence-class/statistics logic.

Top-level facade:
- `engine.ts` — Pure `AtlasMathEngine` entry point exposing `standardize`, `enumerate`, `verifyIsomorphism`, and `computeInvariants`.

---

## Subfolder Map

### 1. `representation/` — Words, Presentations, Contracts & IDs
- `alphabet.ts` — Signed integer generator encoding (`±1, ±2, ...`), ASCII (`a`/`A`) and Unicode formatting, and `lenlex` word ordering.
- `freeGroup.ts` — Free reduction, cyclic reduction, word inversion, conjugation, substitution, and cyclic-conjugation / inversion representatives (`rep`).
- `parser.ts` — Parser for user-entered presentations (`a, b | a^2, b^2, (ab)^3`), words, and generator maps (`a -> xy, b -> x`).
- `contracts.ts` — Core mathematical data types (`RawPresentation`, `StandardPresentation`, `GeneratorMap`, `IsomorphismCertificate`, `ConjugateProductWitness`, `InvariantRecord`, `AtlasMathEngine`).
- `standardId.ts` — Lossless, URL-safe canonical ID encoder/decoder (`0`, `1`, `2_abAB`, `1_aa~1_aa`).

### 2. `enumeration/` — Standardization & Orderly Enumeration
- `simplify.ts` — Relabeling-invariant abbreviation elimination with exact morphism tracking (`toStandard`, `fromStandard`).
- `standardize.ts` — Connected-component decomposition and exact hyperoctahedral ($B_r$) canonicalization (brute force for $r \le 4$, exact branch-and-bound for $r \ge 5$).
- `representativeRelator.ts` — Lazy streaming generator of standard, cyclically reduced, abbreviation-free relators with `minDistinctGens` lookahead pruning.
- `enumerate.ts` — Resumable orderly enumeration of connected, abbreviation-free standard presentations by `(maxgen, partition)` and global `(totalLength, rank, partition)` order, with hypergraph-connectivity pruning and feasibility helpers.

### 3. `isomorphism/` — Certificates, Proof Algebra & Auto-Proving
- `witnessAlgebra.ts` — Algebraic manipulation and composition of conjugate-product witnesses (algebraic van Kampen diagrams).
- `verifyCertificate.ts` — Deterministic linear-time verifier of $(\Phi, \Psi)$ isomorphism certificates and transitive certificate composition across equivalence classes.
- `autoProver.ts` — Proof-carrying Knuth–Bendix completion auto-prover that synthesizes explicit conjugate-product witnesses for candidate maps $(\Phi, \Psi)$.
- `tietzeSimplify.ts` — Havas substring-search + Nielsen/Tietze simplification and subword-swap search tracking exact isomorphism maps.
- `formatWitness.ts` — Human-readable formatting of witness proofs and algebraic identities.

### 4. `invariants/` — Decidable Invariants & Deductions
- `invariants.ts` — Orchestrator computing decidable invariants, target property catalog (core structural vs. combinatorial distinguishing invariants), equivalence-class merging, and conflict detection.
- `structuralDeductions.ts` — Sound fixed-point structural implication closure (`Hyperbolic`, `CAT(0)`, `Residually finite`, `Amenable`, `Torsion-free`, `Hopfian`, `Simple`, `Linear`, etc.), exact SNF proper-power torsion witnesses, and free-product component closure.
- `snf.ts` — Exact `BigInt` Smith Normal Form for integer relation matrices (used for abelianization $G/[G,G]$ and integer linear systems).
- `nilpotentQuotient.ts` — Class-2 lower central series factor $\gamma_2(G)/\gamma_3(G)$, lower exponent-$p$ central series ($p = 2, 3, 5$), and Whitehead primitivity in $F_2$.
- `alexander.ts` — Fox free calculus and canonicalized Alexander polynomial $\Delta(t) \in \mathbb{Z}[t, t^{-1}]$ when $\beta_1(G) = 1$.
- `subgroups.ts` — Reidemeister–Schreier abelianizations of index-2/3/4 subgroups and metabelian quotient $G'/G''$.
- `finiteGroups.ts` — Exact homomorphism counts $|\operatorname{Hom}(G, Q)|$ into small finite target groups $Q$ (e.g., $S_3, A_4, S_4, A_5, D_4, Q_8, \mathrm{PSL}(2,7), \dots$).

### 5. `graph/` — Equivalence Classes & Statistical Bounds
- `unionFind.ts` — Disjoint-set (`StringUnionFind`) structure for merging proven isomorphic presentations into equivalence classes.
- `statistics.ts` — Rigorous upper/lower bounds on enumeration efficiency and infinite-group share up to isomorphism using proven invariants, conflict cliques, per-class invariant status summaries, and potentially isomorphic class pairs.
- `openTasks.ts` — Budgeted discovery of unknown-status presentation pairs (distinct known classes with zero conflicting invariants) ordered from simplest total relator length upward.

---

## Soundness & Verification Suites (`tests/`)

All mathematical guarantees are checked deterministically by Vitest:
- **Golden Parity (`enumerate.test.ts`, `representativeRelator.test.ts`):** Exact match against `scripts/julia-cross-check/` outputs from `FinitePresentations.jl`.
- **Standardization Invariance (`standardize.test.ts`):** Relabeling invariance, idempotence, and branch-and-bound vs. brute-force $B_r$ parity.
- **Proof Soundness (`verifyCertificate.test.ts`, `autoProver.test.ts`, `tietzeSimplify.test.ts`, `commutativeSquare.test.ts`):** Certificate verification, witness composition, and algebraic consistency.
- **Invariant & Data Validation (`invariants.test.ts`, `advancedInvariants.test.ts`, `graphStore.test.ts`, `statistics.test.ts`):** Verifies every edge in `public/data/connections.json` and enforces zero invariant conflicts across all stored isomorphism classes.

For historical algorithmic changes relative to `FinitePresentations.jl`, see `ALGORITHM_CHANGES.md`.
