# **Atlas of Finitely Presented Groups — Project Plan (**PLAN.md**)**

## **1\. Project Overview & Goals**

### **Problem Statement**

Geometric and combinatorial group theory relies heavily on concrete examples and counterexamples (such as Baumslag–Solitar groups) to test conjectures. While structured catalogs exist for finite groups (the SmallGroups Library in GAP/Magma), knots (KnotInfo / The Knot Atlas), and number-theoretic objects (LMFDB), there is no systematic, searchable encyclopedia of **finitely presented (FP) groups** ordered by presentation complexity.  
Because the isomorphism problem for finitely presented groups is formally undecidable (Novikov–Boone Theorem), no algorithm can deduplicate arbitrary presentations into unique groups. However, presentations *can* be canonically normalized up to elementary syntactic symmetries, enumerated systematically, and incrementally linked into isomorphism classes via machine-verifiable proofs.

### **Core Purpose**

Build a collaborative, browser-first web application (**Atlas of Finitely Presented Groups**) that:

1. **Enumerates** normalized finite presentations systematically by generator count (maxgen) and relator-length partition.  
2. **Normalizes** arbitrary user-supplied presentations on demand and links directly to their canonical entry pages.  
3. **Collects and verifies isomorphisms** between normalized presentations via explicit generator maps and machine-checkable witnesses, merging entries into growing equivalence classes over time.  
4. **Records and propagates invariants** (later priority) to distinguish isomorphism classes and prevent contradictory merges, with an eventual bridge to formal **Lean 4 / Mathlib** proofs.

### **Scope by Priority**

* **P1 (MVP Core):**  
  * Homepage workbench (normalize a presentation, jump to a partition browse page, or launch isomorphism submission).  
  * Partition browse/search pages with chunked loading (infinite scroll) and pagination fallback for large buckets.  
  * Group entry pages showing the canonical presentation, known isomorphic presentations (equivalence class), explicit generator maps, and an inline tool to link a new target presentation.  
  * Machine-checked isomorphism submission using explicit generator maps \$(\\Phi, \\Psi)\$ plus either explicit conjugate-product witnesses or an optional semi-decidable auto-verifier.  
  * Frictionless "smart state" UX (normalized presentations carry seamlessly across views without retyping; target presentations can be normalized inline).  
* **P2 (Architecture & Longevity):**  
  * Strict modular algorithm contracts so normalization, enumeration, verification, and invariant engines can be swapped or upgraded independently of the UI.  
* **P3 (Invariants & Formal Verification):**  
  * Three-valued invariant tracking (ProvenTrue, ProvenFalse, Unknown) with automatic propagation across equivalence classes and conflict warnings when users attempt to link presentations with contradicting proven invariants.  
  * Optional Lean 4 / Mathlib formal proof submission pipeline via GitHub Pull Requests and CI webhooks.  
* **P4 (Documentation):**  
  * Explainer pages describing the Atlas, the enumeration algorithm, and decidability boundaries.

### **Explicit Non-Goals**

* Solving the general word problem or isomorphism problem.  
* Persisting all enumerated presentations in a database (nodes are generated procedurally; only proven connections and invariant data are stored).  
* Running the Julia runtime directly inside the browser via WebAssembly.  
* Building a custom interactive theorem prover from scratch.

## **2\. Domain / Mathematical Definitions & Invariants**

### **Finite Presentations**

A finite presentation is a pair \$P \= \\langle X \\mid R \\rangle\$, where:

* \$X \= \\{x\_1, \\dots, x\_r\\}\$ is a finite ordered set of generators of rank \$r \= \\vert{}X\\vert{}\$ (referred to in the UI/API as maxgen).  
* \$F(X)\$ is the free group on \$X\$.  
* \$R \= (r\_1, \\dots, r\_k)\$ is a finite list of words in \$F(X)\$ (the relators).  
* The group presented by \$P\$ is \$G(P) \= F(X) / \\langle\\\!\\langle R \\rangle\\\!\\rangle\$, where \$\\langle\\\!\\langle R \\rangle\\\!\\rangle\$ is the normal closure of \$R\$ in \$F(X)\$.

### **Canonical Normalization & Ordering**

A **normalized presentation** is a canonical representative chosen to be unique up to:

1. Relabeling of the generators.  
2. Reordering of the relators.  
3. Cyclic permutation of each relator.  
4. Free equivalence of the relators (all relators are cyclically freely reduced).

Presentations are ordered hierarchically by:

1. **Max rank** \$r\$ (maxgen, the number of generators).  
2. **Total relator length** \$L \= \\sum\_{i=1}^{k} \|r\_i\|\$.  
3. **Relator-length partition** \$\\lambda \= (l\_1, l\_2, \\dots, l\_k)\$ with \$\\sum l\_i \= L\$, determining the number of relators \$k\$ and their exact lengths.  
4. Within a (maxgen, partition) bucket, relators are constructed from cyclically freely reduced unlabeled necklaces with canonical generator relabelings determined by the migrated normalization/enumeration algorithm.

### **Morphism & Conjugate-Product Isomorphism Certificates**

Let \$P \= \\langle X \\mid R \\rangle\$ and \$Q \= \\langle Y \\mid S \\rangle\$ be two presentations. A pair of generator maps \$\\Phi: X \\to F(Y)\$ and \$\\Psi: Y \\to F(X)\$ induces mutually inverse group isomorphisms \$G(P) \\cong G(Q)\$ if and only if the following \$\|R\| \+ \|S\| \+ \|X\| \+ \|Y\|\$ words represent the identity element \$1\$:

1. **\$\\Phi\$ is well-defined:** For every \$r \\in R\$, \$\\Phi(r) \= 1\$ in \$G(Q)\$.  
2. **\$\\Psi\$ is well-defined:** For every \$s \\in S\$, \$\\Psi(s) \= 1\$ in \$G(P)\$.  
3. **\$\\Psi \\circ \\Phi \= \\operatorname{id}\_{G(P)}\$:** For every \$x \\in X\$, \$\\Psi(\\Phi(x))\\, x^{-1} \= 1\$ in \$G(P)\$.  
4. **\$\\Phi \\circ \\Psi \= \\operatorname{id}\_{G(Q)}\$:** For every \$y \\in Y\$, \$\\Phi(\\Psi(y))\\, y^{-1} \= 1\$ in \$G(Q)\$.

A word \$w \\in F(Y)\$ equals \$1\$ in \$G(Q) \= \\langle Y \\mid S \\rangle\$ if and only if there exists a finite **conjugate-product witness** (the algebraic form of a van Kampen diagram) of pairs \$\\{(u\_i, s\_i, \\epsilon\_i)\\}\_{i=1}^{m}\$ with \$u\_i \\in F(Y)\$, \$s\_i \\in S\$, and \$\\epsilon\_i \\in \\{+1, \-1\\}\$ such that the following equality holds **in the free group \$F(Y)\$**:  
\$\$w \=\_{F(Y)} \\prod\_{i=1}^{m} u\_i \\, s\_i^{\\epsilon\_i} \\, u\_i^{-1}\$\$  
Verifying each witness is strictly decidable and deterministic: expand the product, freely reduce, and verify exact word equality with \$w\$.

### **Decidability Classification of Target Invariants (P3)**

Due to the Adian–Rabin theorem, most interesting properties are undecidable in general and must be modeled with three-valued truth states (ProvenTrue, ProvenFalse, Unknown).

| Property | Decidability Status | Verification / Computation Method |
| :---- | :---- | :---- |
| **Abelianization \$G/\[G,G\]\$** | Fully decidable | Smith Normal Form on the integer relator exponent matrix. |
| **Perfect (\$G \= \[G,G\]\$)** | Fully decidable | Check whether abelianization is trivial. |
| **Subgroup of fixed finite index \$n\$** | Fully decidable | Enumerate transitive homomorphisms \$\\phi: G \\to S\_n\$; compute subgroup abelianizations via Reidemeister–Schreier. |
| **Surjection onto fixed finite group \$Q\$** | Fully decidable | Exhaustively test maps \$X \\to Q\$ for relator preservation and surjectivity. |
| **Abelian** | Semi-decidable | Prove \$\[a, b\] \= 1\$ for all pairs \$a, b \\in X\$ via conjugate-product witnesses. |
| **Finite (and exact order \$\\vert{}G\\vert{}\$)** | Semi-decidable | Todd–Coxeter coset enumeration on \$\\{1\\}\$; guaranteed to halt if finite. |
| **Nilpotent** | Semi-decidable | Test nilpotency class \$c \= 1, 2, 3, \\dots\$ via Sims's algorithm (1987); free \$c\$-step nilpotent groups are finitely presented. |
| **Trivial (\$G \= \\{1\\}\$)** | Semi-decidable | Prove \$x \= 1\$ for every \$x \\in X\$. |
| **Isomorphic to fixed FP group \$H\$** | Semi-decidable | Search for morphism \+ conjugate-product certificates. |
| **Has some proper finite-index subgroup** | Semi-decidable | Run fixed-index \$S\_n\$ search iteratively for \$n \= 2, 3, 4, \\dots\$. |
| **\$k\$-generated (fixed \$k\$ less than \$\\vert{}X\\vert{}\$)** | Semi-decidable | Search \$k\$-tuples of words generating every \$x \\in X\$. |
| **Surjection onto fixed FP group \$Q\$** | Semi-decidable | Search maps \$X \\to Q\$ with triviality proofs for \$R\$ and preimage proofs for generators of \$Q\$. |
| **Finite exponent** | Not semi-decidable (in general) | Checking \$x^n \= 1\$ on generators does not imply \$g^n \= 1\$ for all \$g \\in G\$. |
| **Solvable / Metabelian** | Open problem | Free solvable groups are not finitely presented. |

### **System Correctness Invariants**

1. **Idempotence of Normalization:** For every valid presentation \$P\$, \$\\text{normalize}(\\text{normalize}(P)) \= \\text{normalize}(P)\$.  
2. **Canonical Equivalence:** Two presentations differing only by generator relabeling, relator reordering, cyclic permutation, or free reduction must map to the exact same canonical ID.  
3. **Soundness of Stored Edges:** No isomorphism edge may enter the persistent graph unless all \$\|R\| \+ \|S\| \+ \|X\| \+ \|Y\|\$ conjugate-product identities pass deterministic free-group verification.  
4. **Equivalence Relation Closure:** Isomorphism classes are closed under reflexivity, symmetry, and transitivity; merging two classes automatically propagates all confirmed invariants across the merged component.  
5. **Invariant Consistency Guard:** If two presentations have conflicting proven invariants (e.g., different abelianizations, or one is ProvenTrue finite and another is ProvenFalse finite), the UI/verifier must raise a hard warning before accepting or searching for an isomorphism.

## **3\. Architecture & Project Structure**

### **High-Level Architecture: Procedural Generation with a Sparse Overlay**

The application uses a **Thick-Client / Serverless** model:

* **Procedural Layer (In-Browser):** Normalization, small/medium partition enumeration, and certificate verification execute deterministically client-side in pure TypeScript. Presentation nodes are never stored in a database unless referenced by a proven edge or invariant record.  
* **Sparse Overlay (Persistent Graph):** Only human/machine discoveries—verified isomorphism edges, composed component IDs, and proven invariants—are persisted externally.  
* **Strict Modularity:** The React UI communicates exclusively with four abstract math-engine interfaces (normalize, enumerate, verifyIsomorphism, computeInvariants). Swapping an algorithm (e.g., a faster TypeScript normalizer, a Web Worker engine, or a remote Julia/GAP API) requires zero changes to UI components.

### **Data Flow**

1. **Normalize & Lookup:** User enters a raw presentation on the Homepage → MathEngine.normalize() returns a CanonicalPresentation with its unique canonical id → App navigates directly to \#/group/\<id\> (and optionally locates its index inside its partition bucket) without requiring full enumeration of that partition.  
2. **Browse Partition:** User selects (maxgen, partition) → Guardrail checks the combinatorial upper bound → If precomputed static JSON exists (small lengths \$\\le 8\$), load directly; otherwise invoke MathEngine.enumerate(maxgen, partition, offset, limit) in chunks (infinite scroll or subpages) → Render clickable items linking to \#/group/\<id\>.  
3. **View Entry Page:** \#/group/\<id\> parses the canonical presentation from the ID → Queries the persistent graph store for the presentation's component\_id → Fetches all isomorphic presentations in that component, computes/displays generator maps \$(\\Phi, \\Psi)\$ between the current entry and its peers, and displays propagated invariants.  
4. **Submit Isomorphism:** User starts from either the Homepage or an Entry Page (where the source presentation is pre-filled) → Enters target presentation and normalizes it inline → Supplies generator maps \$(\\Phi, \\Psi)\$ → Chooses either **Manual Witnesses** (conjugate-product lists) or **Auto-Verify** (bounded semi-decidable search) → Deterministic verifier checks all \$\|R\| \+ \|S\| \+ \|X\| \+ \|Y\|\$ identities → Checks invariant conflict guard → Persists the edge and updates Union-Find component\_ids.

### **Proposed Directory Layout**

```
fp-group-atlas/
├── public/
│   ├── data/
│   │   ├── connections.json          # Phase 1 static isomorphism graph
│   │   └── precomputed/              # Precomputed static JSON buckets (total length <= 8)
│   │       └── r2_p3-3.json
├── src/
│   ├── math/                         # Pure TypeScript math engine (zero React/DOM imports)
│   │   ├── contracts.ts              # The 4 modular interfaces & core domain types
│   │   ├── freeGroup.ts              # Word representation, free reduction, cyclic reduction, substitution
│   │   ├── normalize.ts              # Ported Julia normalization algorithm
│   │   ├── enumerate.ts              # Ported Julia enumerator + lazy chunking + combinatorial bound
│   │   ├── verifyCertificate.ts      # Deterministic conjugate-product verifier + map composer
│   │   ├── autoProver.ts             # Bounded semi-decidable witness searcher (runs in Web Worker)
│   │   ├── invariants.ts             # Client-side decidable invariants (e.g., Smith Normal Form)
│   │   └── engine.ts                 # Registry wiring active implementations to the 4 contracts
│   ├── workers/
│   │   └── math.worker.ts            # Web Worker wrapper so enumeration/auto-proving never blocks UI
│   ├── storage/
│   │   ├── graphStore.ts             # Abstract storage interface (getComponent, addEdge, etc.)
│   │   ├── staticJsonStore.ts        # Phase 1 read-only / PR-backed JSON adapter
│   │   └── sqlGraphStore.ts          # Phase 2 Turso/Supabase/D1 adapter with Union-Find
│   ├── state/
│   │   └── workbenchContext.tsx      # "Smart State" carrying presentations across pages without retyping
│   ├── pages/
│   │   ├── HomePage.tsx              # Normalizer, partition selector, quick isomorphism launcher
│   │   ├── BrowsePartitionPage.tsx   # Chunked infinite scroll + subpage pagination + guardrail UI
│   │   ├── GroupEntryPage.tsx        # Canonical view, invariants, isomorphism class, inline linker
│   │   ├── ConnectPage.tsx           # Standalone isomorphism editor/verifier
│   │   └── DocsPage.tsx              # Algorithm & decidability explainers (P4)
│   ├── components/
│   │   ├── PresentationInput.tsx     # Reusable input with inline "Normalize" button
│   │   ├── IsomorphismForm.tsx       # Generator map inputs + manual witness / auto-verify tabs
│   │   └── ConflictWarningBanner.tsx # Displays invariant mismatch warnings
│   ├── App.tsx                       # HashRouter setup & navigation shell
│   └── main.tsx
├── scripts/
│   └── julia-cross-check/            # Scripts comparing TS outputs against reference Julia engine
├── tests/                            # Vitest unit, property, and differential test suites
├── vite.config.ts                    # Includes base: '/fp-group-atlas/'
└── package.json
```

## **4\. Data Structures, Schemas & Interfaces**

### **Core TypeScript Types & Modular Engine Contracts (**src/math/contracts.ts**)**

```ts
/** A signed generator letter, e.g. { gen: "a", inv: false } or integer encoding (+/- 1..r). */
export type Letter = { gen: string; inv: boolean };
export type Word = Letter[];

export interface Presentation {
  generators: string[];        // Ordered generator names, e.g. ["a", "b"]
  relators: Word[];            // List of relator words
}

export interface PartitionSpec {
  maxgen: number;              // Rank r >= 1
  partition: number[];         // Sorted positive relator lengths, e.g. [4, 4]
}

export interface CanonicalPresentation extends Presentation {
  /** Deterministic canonical string ID derived directly from the normalized form, e.g. "2_abAB_aabb". */
  id: string;
  spec: PartitionSpec;
}

/** Maps each generator of source to a word in the target's generators. */
export type GeneratorMap = Record<string, Word>;

export interface ConjugateFactor {
  conjugator: Word;            // u_i in F(targetGenerators)
  relatorIndex: number;        // Index j into target presentation's relators
  sign: 1 | -1;                // epsilon_i
}

/** Proves a specific target word equals 1 in F(Y) modulo normal closure of S. */
export type ConjugateProductWitness = ConjugateFactor[];

export interface IsomorphismWitnessBundle {
  /** For each relator r_i in P: proves phi(r_i) = 1 in Q */
  phiRelatorWitnesses: ConjugateProductWitness[];
  /** For each relator s_j in Q: proves psi(s_j) = 1 in P */
  psiRelatorWitnesses: ConjugateProductWitness[];
  /** For each generator x_k in P: proves psi(phi(x_k)) * x_k^-1 = 1 in P */
  psiPhiIdentityWitnesses: ConjugateProductWitness[];
  /** For each generator y_l in Q: proves phi(psi(y_l)) * y_l^-1 = 1 in Q */
  phiPsiIdentityWitnesses: ConjugateProductWitness[];
}

export interface IsomorphismCertificate {
  sourceId: string;
  targetId: string;
  phi: GeneratorMap;           // P -> Q
  psi: GeneratorMap;           // Q -> P
  witnesses: IsomorphismWitnessBundle;
}

export interface VerificationResult {
  valid: boolean;
  error?: string;
  failedObligation?: {
    kind: "phi_relator" | "psi_relator" | "psi_phi_id" | "phi_psi_id";
    index: number;
    expectedWord: Word;
    actualWord: Word;
  };
  /** Populated when auto-prover synthesizes a witness bundle. */
  witnesses?: IsomorphismWitnessBundle;
}

export type InvariantTruth = "ProvenTrue" | "ProvenFalse" | "Unknown";

export interface InvariantRecord {
  property: string;            // e.g. "finite", "abelian", "trivial", "abelianization"
  status: InvariantTruth;
  value?: string;              // e.g. "Z x Z/2Z" or order "24"
  proofMethod?: string;        // e.g. "smith_normal_form", "todd_coxeter", "lean4"
  proofRef?: string;           // Link/hash to certificate or Lean PR
}

/** The 4 strict modular contracts separating UI from mathematical implementations. */
export interface AtlasMathEngine {
  normalize(presentation: Presentation): CanonicalPresentation;

  enumerate(
    spec: PartitionSpec,
    offset: number,
    limit: number
  ): {
    items: CanonicalPresentation[];
    hasMore: boolean;
    estimatedUpperBound: number;
  };

  verifyIsomorphism(
    source: CanonicalPresentation,
    target: CanonicalPresentation,
    phi: GeneratorMap,
    psi: GeneratorMap,
    witnesses?: IsomorphismWitnessBundle,
    options?: { maxSearchSteps?: number; timeoutMs?: number }
  ): Promise<VerificationResult>;

  computeInvariants(
    presentation: CanonicalPresentation
  ): Promise<InvariantRecord[]>;
}
```

### **Phase 1 Storage Format (**public/data/connections.json**)**

Suitable for 0 to \~10,000 connections (approximately 1–2 MB plain text, fast to download and parse in-browser):

```json
{
  "schemaVersion": 1,
  "edges": [
    {
      "id": "edge_0001",
      "sourceId": "2_abAB",
      "targetId": "3_abAB_cA",
      "phi": { "a": "a", "b": "b" },
      "psi": { "a": "a", "b": "b", "c": "a" },
      "witnesses": {
        "phiRelatorWitnesses": [[{ "conjugator": "", "relatorIndex": 0, "sign": 1 }]],
        "psiRelatorWitnesses": [
          [{ "conjugator": "", "relatorIndex": 0, "sign": 1 }],
          []
        ],
        "psiPhiIdentityWitnesses": [[], []],
        "phiPsiIdentityWitnesses": [[], [], [{ "conjugator": "", "relatorIndex": 1, "sign": -1 }]]
      },
      "verifiedBy": "conjugate-product-v1",
      "createdAt": "2026-12-27T18:00:00Z"
    }
  ]
}
```

*(Note: Words in serialized JSON may use compact ASCII case notation—e.g. lowercase* a, b, c *for generators and uppercase* A, B, C *for inverses—when* maxgen *is at most 26, or indexed notation* x1, x1^-1 *for arbitrary rank.)*

### **Phase 2 Relational SQL Schema with Union-Find (Turso SQLite / Supabase PostgreSQL / Cloudflare D1)**

Used once the graph outgrows a single JSON file or requires instant live user submissions. Connected components are maintained via Union-Find (component\_id) so retrieving an entire isomorphism class is a single indexed lookup (WHERE component\_id \= ?).

```sql
CREATE TABLE components (
  component_id TEXT PRIMARY KEY,
  canonical_representative_id TEXT NOT NULL, -- Smallest/simplest known presentation in class
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE presentations (
  presentation_id TEXT PRIMARY KEY,          -- Canonical ID, e.g. "2_abAB"
  maxgen INTEGER NOT NULL,
  total_length INTEGER NOT NULL,
  partition_json TEXT NOT NULL,              -- e.g. "[4]"
  component_id TEXT NOT NULL REFERENCES components(component_id)
);

CREATE INDEX idx_presentations_component ON presentations(component_id);

CREATE TABLE isomorphisms (
  edge_id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES presentations(presentation_id),
  target_id TEXT NOT NULL REFERENCES presentations(presentation_id),
  phi_json TEXT NOT NULL,
  psi_json TEXT NOT NULL,
  witnesses_json TEXT NOT NULL,
  verifier_version TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE component_invariants (
  component_id TEXT NOT NULL REFERENCES components(component_id),
  property TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ProvenTrue', 'ProvenFalse', 'Unknown')),
  value TEXT,
  proof_method TEXT,
  proof_ref TEXT,
  PRIMARY KEY (component_id, property)
);
```

### **URL Hash Routing Contract (GitHub Pages Safe)**

Because GitHub Pages serves only static files, standard browser history paths (/group/...) 404 on page refresh. All routes use URL hashes:

* \#/ — Homepage workbench (normalizer \+ partition selector \+ quick isomorphism launcher).  
* \#/browse/\<maxgen\>/\<partition\> — Partition browser (e.g., \#/browse/2/4-4, with optional ?page=3 for subpage fallback).  
* \#/group/\<canonicalId\> — Group entry page (e.g., \#/group/2\_abAB\_aabb).  
* \#/connect?source=\<id\>\&target=\<id\> — Isomorphism editor/verifier with optional pre-filled endpoints.  
* \#/docs — Explainer and algorithm documentation pages (P4).

## **5\. Algorithms & Implementation Details**

### **5.1 Free-Group Primitives (**src/math/freeGroup.ts**)**

* **Free Reduction:** Repeatedly cancel adjacent inverse pairs \$x x^{-1}\$ and \$x^{-1} x\$ using a stack in \$O(\\vert{}w\\vert{})\$ time.  
* **Cyclic Reduction:** Freely reduce \$w\$, then while the first and last letters are inverses of each other, strip both ends. Time: \$O(\\vert{}w\\vert{})\$.  
* **Word Inversion:** Reverse the letter array and flip inv on each letter.  
* **Substitution \$\\Phi(w)\$:** Replace each letter \$x\$ by \$\\Phi(x)\$ (or \$\\Phi(x)^{-1}\$ if inverted) and freely reduce.

### **5.2 Presentation Normalization (**src/math/normalize.ts**)**

* **Input:** Any finite presentation \$P \= \\langle X \\mid R \\rangle\$ (unrestricted in rank or relator length).  
* **Output:** CanonicalPresentation with deterministic canonical string id.  
* **Behavior:**  
  * Freely and cyclically reduces all relators (dropping empty/trivial relators if any, per the migrated Julia spec).  
  * Canonicalizes across generator relabelings, relator reorderings, and cyclic permutations of relators.  
  * Must be fast enough to execute interactively on every submit in the browser without restricting the input space.  
* **Decoupling Rule:** The canonical output string itself serves as the unique ID for routing and database indexing. Looking up a presentation's entry page must **never** require enumerating its partition bucket.

### **5.3 Partition Enumeration & Safety Guardrails (**src/math/enumerate.ts**)**

* **Input:** PartitionSpec (maxgen \$r\$, partition \$(l\_1, \\dots, l\_k)\$), offset, limit (e.g., 50 items per chunk).  
* **Generation Model:** Generates canonical presentations for the given partition using cyclically freely reduced unlabeled necklaces and canonical relabelings (ported from the Julia reference implementation).  
* **Combinatorial Guardrail:** Before invoking live enumeration on an uncached partition, compute the rough upper bound on cyclically reduced words before relabeling symmetry:  
* \$\$B(r, l\_1, \\dots, l\_k) \= \\prod\_{i=1}^{k} \\frac{2r(2r \- 1)^{l\_i \- 1}}{l\_i}\$\$  
  1. Cap interactive full-partition browsing at conservative limits (e.g., maxgen \$\\le 4\$ and total relator length \$\\le 12\$, or \$B \\le 10^5\$).  
  2. When a partition exceeds the threshold, disable exhaustive live browsing and display a notice directing the user to use the **Normalizer** to look up specific presentations in that partition directly.  
* **Tiered Loading Strategy:**  
  1. **Precomputed Buckets:** Offline script pre-generates small "hot" partitions (total relator length \$\\le 8\$) into static JSON files under public/data/precomputed/.  
  2. **Lazy Chunking (Infinite Scroll):** Larger allowed partitions run inside a Web Worker using a resumable generator/iterator yielding chunks of 50 items on scroll.  
  3. **Subpage Pagination Fallback:** When chunk count grows too large for smooth scrolling, expose discrete subpages (?page=N) using offset \= (N \- 1\) \* pageSize.

### **5.4 Deterministic Isomorphism Verifier (**src/math/verifyCertificate.ts**)**

* **Inputs:** Canonical presentations \$P \= \\langle X \\mid R \\rangle\$ and \$Q \= \\langle Y \\mid S \\rangle\$, maps \$\\Phi: X \\to F(Y)\$ and \$\\Psi: Y \\to F(X)\$, and IsomorphismWitnessBundle.  
* **Algorithm:**  
  1. Validate that \$\\Phi\$ defines an image in \$F(Y)\$ for every \$x \\in X\$ and \$\\Psi\$ defines an image in \$F(X)\$ for every \$y \\in Y\$.  
  2. Build the four lists of target words that must equal \$1\$:  
     * \$\\text{freeReduce}(\\Phi(r\_i))\$ in \$Q\$ for all \$r\_i \\in R\$.  
     * \$\\text{freeReduce}(\\Psi(s\_j))\$ in \$P\$ for all \$s\_j \\in S\$.  
     * \$\\text{freeReduce}(\\Psi(\\Phi(x\_k)) \\cdot x\_k^{-1})\$ in \$P\$ for all \$x\_k \\in X\$.  
     * \$\\text{freeReduce}(\\Phi(\\Psi(y\_l)) \\cdot y\_l^{-1})\$ in \$Q\$ for all \$y\_l \\in Y\$.  
  3. For each obligation \$(w, \\text{relators}, \\text{witness})\$:  
     * Compute \$v \= \\text{freeReduce}\\\!\\left(\\prod\_{m} u\_m \\cdot \\text{relators}\[j\_m\]^{\\epsilon\_m} \\cdot u\_m^{-1}\\right)\$.  
     * Check exact array equality \$v \== w\$ (or equivalently, \$\\text{freeReduce}(w \\cdot v^{-1}) \== \\varepsilon\$).  
     * If any obligation fails, return { valid: false, failedObligation }.  
  4. If all \$\|R\| \+ \|S\| \+ \|X\| \+ \|Y\|\$ checks pass, return { valid: true }.  
* **Complexity:** Linear in the total length of substituted words and witnesses; zero search; 100% deterministic.

### **5.5 Semi-Decidable Auto-Verifier (**src/math/autoProver.ts**)**

* **Purpose:** Optional UX convenience allowing users to supply *only* \$(\\Phi, \\Psi)\$ and let the browser attempt to synthesize the conjugate-product witness bundle automatically.  
* **Execution:** Must run inside a Web Worker with strict termination bounds (maxSearchSteps, timeoutMs) because word triviality is undecidable in general.  
* **Strategy:** For each of the \$\\vert{}R\\vert{} \+ \\vert{}S\\vert{} \+ \\vert{}X\\vert{} \+ \\vert{}Y\\vert{}\$ required words \$w\$, search for a proof that \$w \= 1\$ (e.g., greedy/BFS relator-conjugate cancellation, Dehn-like length-reducing rewrites, or small bounded normal-closure search) and emit a concrete ConjugateProductWitness upon success.  
* **Fallback:** If the time/step budget expires without finding a witness, report "Could not verify automatically within budget" and prompt the user to provide explicit conjugate-product witnesses manually.  
* **Soundness Rule:** Any witness synthesized by the auto-prover must still pass the deterministic verifier (verifyCertificate.ts) before acceptance.

### **5.6 Transitive Graph Merging & Map Composition**

* **Equivalence Classes (Union-Find):** Every verified edge \$(P, Q)\$ merges component(P) and component(Q). When merging in SQL, update all rows in the smaller component to adopt the larger component's component\_id (and retain the simplest canonical presentation as canonical\_representative\_id).  
* **Automatic Map Composition:** On an Entry Page for \$A\$, if \$A\$ is connected to \$C\$ via a path \$A \\xrightarrow{(\\Phi\_1, \\Psi\_1)} B \\xrightarrow{(\\Phi\_2, \\Psi\_2)} C\$ in the edge graph (found via BFS on the component's spanning tree), compute the composite maps:  
* \$\$\\Phi\_{A \\to C}(x) \= \\text{freeReduce}(\\Phi\_2(\\Phi\_1(x))), \\qquad \\Psi\_{C \\to A}(y) \= \\text{freeReduce}(\\Psi\_1(\\Psi\_2(y)))\$\$  
* Display both the exact composed generator maps and the underlying proof chain.

### **5.7 Invariant Propagation & Conflict Detection (P3)**

* Confirmed invariants are attached to the **component**, not just individual presentations, so proving a property for one presentation automatically populates all isomorphic presentations.  
* **Pre-Merge Conflict Check:** Before accepting a new edge connecting component \$C\_1\$ and component \$C\_2\$, compare all confirmed invariants on \$C\_1\$ and \$C\_2\$ (plus fast decidable invariants like abelianization computed on the fly). If any property conflicts (e.g., ProvenTrue vs ProvenFalse, or non-isomorphic abelianizations), display a prominent **Conflict Warning** explaining which invariant contradicts the proposed isomorphism.

## **6\. Existing Algorithms / Code to Migrate**

The project owner already has working **Julia** implementations of:

1. **Presentation normalization** (fast; unique up to generator relabeling, relator reordering, cyclic permutation, and free equivalence).  
2. **Partition-based presentation enumeration** (generates cyclically freely reduced unlabeled necklaces and canonical generator relabelings; execution time grows rapidly with partition size).

### **Migration Strategy**

* **Primary Path (Recommended for Static Hosting):** Port the pure combinatorial logic of both normalize and enumerate from Julia into pure TypeScript modules (src/math/normalize.ts and src/math/enumerate.ts) with zero UI dependencies.  
  * Adapt the enumerator's nested loops into a resumable generator (function\*) so callers can request arbitrary slices (offset, limit) without materializing full buckets in memory.  
  * Build a **differential test harness** (scripts/julia-cross-check/) that runs both the original Julia code and the TypeScript port on thousands of random and boundary presentations/partitions, asserting 100% identical canonical IDs and enumeration order.  
* **Secondary / Offline Role for Julia:** Retain the Julia codebase as an offline research engine for:  
  * Precomputing static JSON buckets for small partitions (total length \$\\le 8\$).  
  * Batch computation of harder invariants (e.g., calling GAP/SageMath or running Todd–Coxeter / Sims nilpotency checks) and bulk-uploading verified certificates.  
* **Optional Fallback (If Porting Is Deferred):** If any advanced Julia algorithm is too complex to port immediately, wrap it behind a minimal REST API using Oxygen.jl or HTTP.jl, packaged in Docker with PackageCompiler.jl (to eliminate first-request JIT lag) and hosted on Fly.io or Render, plugged into the exact same AtlasMathEngine interface.

## **7\. Tech Stack & Dependencies**

### **Frontend & Build Tooling (MVP)**

* **Runtime / Package Manager:** Node.js (LTS) \+ npm  
* **Build Tool:** Vite (vite with react-ts template)  
* **Framework & Language:** React \+ TypeScript (strict mode)  
* **Routing:** Hash-based routing (react-router-dom HashRouter or lightweight custom hash router)  
* **Background Execution:** Native Web Workers (via Vite worker imports)  
* **Testing:** Vitest (unit, property-based, and Julia differential tests)

### **Hosting & Deployment**

* **Frontend Hosting:** GitHub Pages deployed automatically via GitHub Actions on push to main.  
* **Vite Base Path:** Configure base: '/fp-group-atlas/' (matching the GitHub repository name) in vite.config.ts.

### **Persistent Storage (Phased)**

* **Phase 1 (MVP / 0–10k edges):** Static public/data/connections.json stored in Git (updated via PRs or serverless GitHub API commits).  
* **Phase 2 (Live Public Submissions / 10k+ edges):** Free-tier cloud SQL database accessed via lightweight serverless API / client SDK:  
  * **Turso (SQLite / libSQL)** — preferred for always-on free tier.  
  * **Cloudflare D1 (SQLite)** — alternative paired with Cloudflare Workers.  
  * **Supabase (PostgreSQL)** — viable alternative, *with caveat*: free-tier Supabase projects pause after 7 days of inactivity.

### **Offline Computation & Future Formal Verification (P3)**

* **Computation:** Julia (existing engine), plus **GAP** / **SageMath** for batch invariant calculation (abelianization, Todd–Coxeter, Reidemeister–Schreier).  
* **Formal Verification:** **Lean 4** \+ **Mathlib** verified via Lake in GitHub Actions CI; automated webhook updates the Atlas database when a PR containing a verified .lean proof merges.  
* **Reference Ecosystems:** LMFDB open-source codebase and MathBases (mathbases.org) as architectural references for mathematical database conventions.

## **8\. Key Design Decisions & Rejected Alternatives**

| Decision | Chosen Approach | Rejected / Deferred Alternative | Rationale |
| :---- | :---- | :---- | :---- |
| **Overall Architecture** | Procedural client-side generation \+ sparse persistent edge overlay | Storing all enumerated presentations in a database | The space of presentations is infinite/exponential; storing only human/machine discoveries keeps storage tiny and hosting free. |
| **Lookup vs. Enumeration** | Decouple normalization from enumeration; canonical form *is* the entry ID | Finding an entry by scanning/comparing all presentations in its (maxgen, partition) | Scanning a partition breaks on large lengths; using the canonical ID directly lets the normalizer handle arbitrary presentation sizes instantaneously. |
| **Isomorphism Certificate Storage Format** | **Morphism maps \$(\\Phi, \\Psi)\$ \+ conjugate-product witnesses** | Sequential **Tietze transformation (TT) certificates** as primary storage | Morphism certificates are stateless, trivially parallelizable, store the generator dictionary directly, avoid fragile intermediate relator re-indexing, and map 1-to-1 to Lean 4 (PresentedGroup.toGroup / MulEquiv.ofHomInv). *(Note: A step-by-step Tietze transformation UI with 5 atomic rules—*add\_gen*,* elim\_gen*,* splice *with conjugator \$w\$ and sign \$\\epsilon\$,* add\_trivial*,* permute\_rel*—remains a valid future authoring tool that compiles down to morphism certificates.)* |
| **In-Browser Math Language** | Port normalizer/enumerator to pure TypeScript | Compiling Julia to WebAssembly (WASM) | Julia's runtime and JIT footprint make WASM bundle sizes and startup latency impractical for interactive web apps. |
| **Graph Persistence** | Flat JSON (Phase 1\) → Relational SQL \+ Union-Find component\_id (Phase 2\) | Dedicated Graph Database (e.g., Neo4j) | Equivalence classes only require edge lists and connected-component queries; Union-Find in SQL gives \$O(1)\$ indexed class lookups on free serverless tiers. |
| **Routing on GitHub Pages** | Hash routing (\#/group/...) | Standard HTML5 History API paths (/group/...) | GitHub Pages serves static files only and returns 404 on direct loads/refreshes of nested History API paths. |
| **UI–Math Coupling** | Four strict engine interfaces (AtlasMathEngine) | Calling math logic directly inside React components | Guarantees long-term modularity so faster normalizers, enumerators, or remote solvers can be swapped in without touching the UI. |

## **9\. Implementation Roadmap & Testing Strategy**

### **Ordered Milestones**

1. **Milestone 0 — Project Scaffold & Math Core Port (P1/P2)**  
   * Initialize Vite \+ React \+ TypeScript repo with vite.config.ts (base) and Vitest.  
   * Implement src/math/contracts.ts and src/math/freeGroup.ts.  
   * Port Julia normalization and lazy partition enumeration into src/math/normalize.ts and src/math/enumerate.ts.  
   * Run differential tests against the original Julia codebase until 100% parity is confirmed.  
2. **Milestone 1 — Deterministic Verifier & Static MVP (P1)**  
   * Implement src/math/verifyCertificate.ts and transitive map composition.  
   * Build HomePage, BrowsePartitionPage (with precomputed JSON buckets \+ lazy chunking \+ combinatorial guardrail), GroupEntryPage, and ConnectPage.  
   * Seed public/data/connections.json with a starter set of known isomorphisms (e.g., trivial group presentations, \$\\mathbb{Z}^2\$, dihedral/Baumslag–Solitar examples).  
   * Deploy to GitHub Pages via GitHub Actions.  
3. **Milestone 2 — Smart UX & Web Worker Auto-Verifier (P1)**  
   * Implement WorkbenchContext so normalized presentations flow directly into Entry Pages and Isomorphism forms without retyping, and target presentations normalize inline.  
   * Implement src/math/autoProver.ts inside math.worker.ts with configurable step/time budgets and graceful fallback to manual witnesses.  
   * Add subpage pagination fallback for large browsable partitions.  
4. **Milestone 3 — Live Persistent Graph Backend (P2)**  
   * Provision Turso (or Cloudflare D1 / Supabase) with the Union-Find SQL schema.  
   * Add a lightweight serverless endpoint that re-runs the deterministic verifier server-side before committing new edges and merging component\_ids.  
5. **Milestone 4 — Invariants, Conflict Warnings & Docs (P3/P4)**  
   * Implement client-side abelianization (Smith Normal Form) and three-valued invariant storage/propagation across components.  
   * Add ConflictWarningBanner whenever a user attempts to connect presentations with contradicting proven invariants.  
   * Build DocsPage explaining the enumeration algorithm and decidability limits.  
6. **Milestone 5 — Lean 4 / Mathlib Integration (P3)**  
   * Set up a companion Lean 4 repository with GitHub Actions (Lake) CI and webhook sync to accept formally verified invariants and non-constructive isomorphism proofs.

### **Concrete Verification & Test Cases**

* **Free-Group Primitives:**  
  * Empty word reductions, nested cancellations (a b B A \-\> ""), cyclic reduction (a b c A \-\> b c), double inversion invariance.  
* **Normalization Invariants (Property-Based \+ Differential vs. Julia):**  
  * Idempotence: normalize(normalize(P)).id \=== normalize(P).id.  
  * Symmetry invariance: applying random generator permutations/inversions, relator shuffles, cyclic relator shifts, and unreduced insertions (a A) must yield identical canonical IDs.  
  * 100% agreement with Julia reference output across all partitions up to total length 8 and 1,000+ random higher-length presentations.  
* **Isomorphism Certificate Verifier:**  
  * **Valid trivial presentation:** \$\\langle a, b \\mid a, b \\rangle \\cong \\langle c \\mid c \\rangle\$.  
  * **Valid Tietze-style redundancy:** \$\\langle a, b \\mid aba^{-1}b^{-1} \\rangle \\cong \\langle a, b, c \\mid aba^{-1}b^{-1}, ca^{-1} \\rangle\$ with explicit \$(\\Phi, \\Psi)\$ and witnesses.  
  * **Valid non-trivial automorphism/change of basis:** \$\\langle a, b \\mid aba^{-1}b^{-1} \\rangle \\cong \\langle x, y \\mid xyx^{-1}y^{-1} \\rangle\$ via \$a \\mapsto xy,\\; b \\mapsto y\$.  
  * **Rejection tests:**  
    * Well-defined \$\\Phi, \\Psi\$ that are *not* inverses (fails psi\_phi\_id or phi\_psi\_id).  
    * Maps that fail to kill a relator (fails phi\_relator or psi\_relator).  
    * Tampered conjugate factor sign or conjugator (must fail deterministic check).  
* **Graph & Union-Find:**  
  * Merging \$A \\cong B\$ and \$B \\cong C\$ places \$A, B, C\$ in the same component and produces valid composed maps \$(\\Phi\_{A \\to C}, \\Psi\_{C \\to A})\$.  
  * Invariant propagation copies ProvenTrue / ProvenFalse across merged components; conflicting proven invariants trigger a conflict warning.  
* **Performance Benchmarks:**  
  * Normalization completes in under 10 ms for typical presentations (length \$\\le 30\$).  
  * Enumerator chunk fetch (50 items) does not block the main UI thread (runs in Web Worker).  
  * Combinatorial guardrail blocks uncached partitions exceeding the configured upper bound before allocating memory.

## **10\. Open Questions & Risks**

1. **Exact Canonical ID Grammar & Relator Inversion Policy (Needs Alignment with Existing Julia Code):**  
   * Confirm whether the existing Julia normalizer treats a relator \$r\$ and its inverse \$r^{-1}\$ as equivalent during canonicalization (in addition to cyclic permutation, reordering, relabeling, and free equivalence).  
   * Finalize the exact string encoding for canonical IDs when maxgen exceeds 26 (where a..z / A..Z ASCII shorthand runs out) and ensure URL-safety for hash routes.  
2. **Locating Enumeration Index from a Normalized Presentation:**  
   * The user wants the ability to jump from a normalized presentation to its position on the partition search pages. For small/precomputed buckets this is a fast lookup; for huge uncached partitions, computing an exact 0-based index requires either a dedicated *ranking* function (bijection from canonical form to integer rank) or restricting "locate in browse list" to browsable/cached partitions. Needs design decision during Milestone 0\.  
3. **Semi-Decidable Auto-Verifier Strength vs. Browser Limits:**  
   * Simple BFS/greedy conjugate cancellation handles short textbook isomorphisms well, but deeper isomorphisms will time out in-browser. Need to decide what default search budget (e.g., 2–5 seconds in a Web Worker) balances responsiveness and utility.  
4. **Non-Unique Isomorphisms & Automorphisms:**  
   * Because groups have non-trivial automorphisms, two different valid certificates between \$A\$ and \$B\$ can induce different generator maps \$(\\Phi, \\Psi)\$, and self-loops \$A \\to A\$ represent elements of \$\\operatorname{Aut}(A)\$. Decide whether the database stores parallel edges between the same pair \$(A, B)\$ (and self-loops) or deduplicates by (sourceId, targetId).  
5. **Public Write Integrity & Spam Prevention (Phase 2):**  
   * Server-side re-verification prevents mathematically *invalid* edges, but without rate limiting or lightweight authentication (e.g., GitHub OAuth), a user could spam huge valid witnesses or redundant edges. Auth/rate-limiting policy is not yet decided.  
6. **Lean 4 Serialization Specification (P3):**  
   * Exact mapping from Atlas canonical presentation IDs and conjugate-product witnesses to Lean 4 PresentedGroup definitions is deferred until after MVP launch.