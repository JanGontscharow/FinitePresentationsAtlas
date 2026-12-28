# Changes to Original `FinitePresentations.jl` Algorithms

This document records every algorithmic change, bug fix, and optimization introduced when porting and evolving the original `FinitePresentations.jl` enumeration, standardization, and related algorithms in this repository.

All enumeration changes preserve **100% golden parity** (exact same standard presentations and exact same order) with `scripts/julia-cross-check/presentations_orderly_output.txt` and `scripts/julia-cross-check/representative_relators_noabbr.txt`.

---

## 1. Representative Relator Generation (`src/math/enumeration/representativeRelator.ts`)

### 1.1 Lazy Streaming Generator (`streamRepresentativeRelatorsNoAbbr`)
* **Original:** Eagerly collected all standard, cyclically reduced, abbreviation-free relators of a given length into a `Vector` before presentation enumeration could start.
* **Change:** Converted into a lazy `function*` backtracking generator yielding words one at a time in exact `lenlex` order with $O(\ell)$ working memory and near-instant time-to-first-item. (An eager wrapper `generateRepresentativeRelatorsNoAbbr` remains for compatibility/tests.)

### 1.2 Minimum Distinct-Generator Pruning (`minDistinctGens`)
* **Original:** Only pruned branches using `singletonCount > remainingPositions` (the no-abbreviation lookahead).
* **Change:** Added a `minDistinctGens` parameter tracking `distinctUsed` alongside `singletonCount`.
  * **Internal lookahead prune:** Prunes any prefix where `singletonCount + 2 * max(0, minDistinctGens - distinctUsed) > remainingPositions`, since each missing generator must appear at least twice to avoid creating an abbreviation.
  * **Leaf check:** Rejects words with `distinctUsed < minDistinctGens`.
* **Effect:** Avoids generating relators that have too few distinct generators to ever connect the target rank in a given partition.

---

## 2. Orderly Presentation Enumeration (`src/math/enumeration/enumerate.ts`)

### 2.1 Resumable Generator + `LazyRelatorStream`
* **Original:** Materialized every relator block up front and collected all presentations of a partition before returning.
* **Change:** Converted `generatePresentationsOrderlyByPartition` into a resumable `function*` generator backed by `LazyRelatorStream` (prefix-memoizing lazy wrapper around `streamRepresentativeRelatorsNoAbbr`). Each `.next()` call computes only until the next standard presentation is found.

### 2.2 Exact Branch-and-Bound Standardization Check for Rank $r \ge 6$
* **Original:** Generated the entire hyperoctahedral group $B_r$ (size $2^r r!$) and refined stabilizers explicitly. This becomes memory- and time-prohibitive at $r \ge 6$ ($|B_6| = 46{,}080$, $|B_8| = 10{,}321{,}920$).
* **Change:**
  * For $r \le 5$: Retains exact hyperoctahedral stabilizer refinement over $B_r$.
  * For $r \ge 6$: Skips materializing $B_r$ and checks standard form of each partial candidate tuple via `standardizeComponentBranchAndBound(maxgen, candidateAll)`, checking whether the standardized tuple equals `candidateAll`.

### 2.3 Tighter Hypergraph-Connectivity Pruning (`minDistinct` and `checkTopology`)
* **Original / Early Port:**
  * Computed per-block minimum distinct generators as `max(0, r - otherCapacity)` (only setting `minDistinct = r` for single-relator partitions).
  * Checked `unusedGenCount() <= remainingCapacity` and `unionFind.count - 1 <= remainingCapacity` separately.
* **Change (Exact Hypergraph Merge-Power Bound):**
  Each remaining relator $j$ of length $\ell_j \ge 2$ uses at most $\lfloor \ell_j / 2 \rfloor$ distinct generators and can therefore reduce the number of connected components by **at most** $\lfloor \ell_j / 2 \rfloor - 1$.
  * **Per-block `minDistinct`:**
    $$\text{otherMergePower} = \text{otherCapacity} - (k - 1), \qquad \text{minDistinct} = \max(0,\, r - \text{otherMergePower}).$$
    For example, in `L = 18, r = 4, partition = (14, 4)`, the length-4 relator can merge at most $2 - 1 = 1$ component, so the length-14 relator must use at least $4 - 1 = 3$ distinct generators (instead of $2$), eliminating thousands of dead-end 2-generator prefixes (cutting time-to-first-item from ~130 ms to ~16 ms).
  * **Unified `checkTopology`:**
    $$\text{totalComponents} = \text{unionFind.count} + \text{unusedGenCount()}, \qquad \text{maxMerges} = \text{remainingCapacity} - \text{remainingRelators},$$
    pruning whenever $\text{totalComponents} - 1 > \text{maxMerges}$.

### 2.4 Partition Feasibility & Known-Empty Helpers
* **`isPartitionFeasible(r, partition)`:** Exact connectivity + no-abbreviation bound: all parts $\ell_i \ge 2$ and $\sum \lfloor \ell_i / 2 \rfloor \ge r + k - 1$ (which also implies $2r \le L$). Used to exclude trivially empty combinations.
* **`getValidRanksForLength(L)`:** Restricts ranks to $1 \le r \le \lfloor L / 2 \rfloor$.
* **`isPartitionKnownEmpty(r, partition)`:** Fast $O(k)$ sufficient check for partitions that pass `isPartitionFeasible` yet always produce 0 presentations:
  * Rank $r = 1$: any repeated part (only one standard relator $a^\ell$ exists per length $\ell$).
  * Rank $r \ge 2$: part length $2$ or $3$ with multiplicity $> r$ (only $r$ abbreviation-free relators $x^2$ or $x^3$ exist).
* **`getFeasiblePartitionsForLengthRank` vs. `getSelectablePartitionsForLengthRank`:** UI selectors hide known-empty partitions, while the continuous stream still visits non-trivially feasible buckets to emit italicized *empty* dividers.

### 2.5 Global Enumeration Ordering
* **Added:** `generatePresentationsByTotalLength`, `generateGlobalEnumeration`, and `getNextFeasibleBucket` define a single continuous order across all buckets:
  $$\text{totalLength } L \uparrow \;\longrightarrow\; \text{rank } r \uparrow \;(1 \dots \lfloor L/2 \rfloor) \;\longrightarrow\; \text{partition order}.$$

### 2.6 Web Worker Cursor, Precomputed Buckets & Guardrails (`src/workers/math.worker.ts`, `src/workers/workerClient.ts`)
* Keeps the active paused generator in `cachedCursor` inside a Web Worker so scrolled chunks and filters resume without recomputing earlier items.
* Uses precomputed static JSON buckets for $L \le 8$ (`public/data/precomputed/`).
* Applies latency guardrails (`maxRank = 10`, `maxTotalLength = 32`, `maxSingleRelatorLength = 20`) instead of strict combinatorial cardinality cutoffs.

---

## 3. Abbreviation Elimination / Simplification (`src/math/enumeration/simplify.ts`)

### 3.1 Relabeling-Invariant Tie-Breaking (Bug Fix vs. `FinitePresentations.jl`)
* **Original:** In `FinitePresentations.jl`'s `simplify_presentation`, when multiple minimum-length abbreviation eliminations existed, the first one found in loop order was eliminated. Because that order depended on generator numbering and relator order, relabeling input generators could lead to different standard outputs.
* **Change:** Evaluates **all** minimum-length abbreviation candidates at each step and breaks ties deterministically by:
  1. Minimum resulting total relator length (after cyclic reduction),
  2. Minimum resulting number of relators,
  3. Lexicographically smallest standard ID (`standardKeyWithoutSimplify`) of the resulting presentation.
* **Effect:** Guarantees true relabeling invariance and idempotence (`standardize(standardize(P)) == standardize(P)`).

### 3.2 Exact Morphism Tracking During Simplification
* **Change:** Tracks exact substitution maps (`origToActive`, `activeToOrig`, and `eliminated`) across all elimination steps so `standardizePresentation` can return exact `toStandard` and `fromStandard` generator maps.

---

## 4. Component Standardization (`src/math/enumeration/standardize.ts`)

### 4.1 Exact Branch-and-Bound $B_r$ Standardizer (`standardizeComponentBranchAndBound`)
* **Original:** `normalize_component` iterated over all $2^r r!$ signed permutations in $B_r$, which does not scale past $r \approx 5$.
* **Change:** Retained brute-force `standardizeComponentBruteForce` for $r \le 4$ (and differential verification) and introduced an exact branch-and-bound standardizer for $r \ge 5$:
  * Precomputes all $2\ell$ oriented rotations (rotations of $w$ and $w^{-1}$) for each relator in each descending-length block.
  * Picks relators sequentially within each block, greedily assigning newly encountered generators to `+(nextFree++)` along each candidate orientation.
  * Prunes against the incumbent `bestFullTuple`, verifies `isExactRep` (chosen orientation is the true `rep()` under the assignment), rejects assignments where another remaining relator in the same block is already fully assigned and strictly smaller, and deduplicates identical `(relIdx, newAssign)` branches.
* **Verification:** Differentially tested in `tests/standardize.test.ts` to agree 100% with brute-force $B_r$ across randomized presentations for $r = 2 \dots 5$.

### 4.2 Exact Standard Permutation & Free-Product Assembly
* Tracks the cumulative signed permutation for each connected component and composes it with simplification maps and standard component sorting (`compareStandardComponents`) to produce full `toStandard` / `fromStandard` isomorphism maps.

---

## 5. Related Algorithms Added Beyond `FinitePresentations.jl`

These were newly added for the Atlas web application rather than ported directly:

* **Lossless Standard ID Codec (`src/math/representation/standardId.ts`):** Compact URL-safe grammar (`0`, `1`, `r_w1_w2`, and `~`-joined free products) allowing direct lookup without enumerating buckets.
* **Decidable Invariants via BigInt Smith Normal Form (`src/math/invariants/invariants.ts`):** Exact client-side abelianization $G/[G,G]$, perfection check, rank-1 cyclic classification, and $\beta_1 > 0 \implies$ infinite proof.
* **Enumeration Statistics & Bounds (`src/math/graph/statistics.ts`):**
  * Enumeration efficiency bounds $\eta \in [I/N, C/N]$ using abelianization + greedy pairwise-conflict clique lower bounds over proven invariants.
  * Infinite group count and share bounds **up to isomorphism** ($G_{\infty,\min} \le G_{\infty,\text{true}} \le C_{\text{inf}} + C_{\text{unk}}$ and $\rho_\infty \in [\frac{G_{\infty,\min}}{G_{\infty,\min} + C_{\text{fin}} + C_{\text{unk}}},\, \frac{G_{\infty,\max}}{G_{\infty,\max} + G_{\text{fin},\min}}]$) combining SNF abelianization/conflict cliques, rank-1/trivial finiteness, and propagated `GraphStore` invariants.
* **Deterministic Conjugate-Product Verifier & Proof-Carrying Knuth–Bendix Auto-Prover (`src/math/isomorphism/verifyCertificate.ts`, `src/math/isomorphism/autoProver.ts`):** Linear-time algebraic van Kampen diagram verification and bounded Web Worker witness synthesis.
