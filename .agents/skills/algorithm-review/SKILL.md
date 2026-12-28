---
name: algorithm-review
description: >-
  Use whenever adding, modifying, optimizing, or reviewing mathematical
  algorithms, decidable invariants, proof verifiers, auto-provers,
  standardization/enumeration logic, or statistical bounds under src/math/ or
  scripts/. Keeps the mathematical and logical infrastructure transparent,
  verified, and accurately indexed without adding UI documentation overhead.
---

# Algorithm Review & Math Infrastructure Workflow

The user prioritizes deep understanding and soundness of the **mathematical
algorithms and logical infrastructure** (`src/math/`, `scripts/`, and proof/
invariant tests in `tests/`). Follow this workflow whenever touching core math
or proof logic.

## 1. Explain Before Non-Trivial Edits

Before making substantial changes to an algorithm, invariant, or proof engine,
present a brief, concrete briefing covering:
- **Mathematical goal & invariant:** What property, normal form, bound, or
  certificate is being computed or preserved.
- **Exact files & subfolder placement:** Which modules in `src/math/` are
  touched (see `src/math/README.md` for the 5 domain subfolders:
  `representation/`, `enumeration/`, `isomorphism/`, `invariants/`, `graph/`).
- **Complexity, termination & soundness:** Worst-case behavior, explicit
  budgets/guardrails (per `AGENTS.md`), and why false positives or unsound
  deductions cannot occur.
- **Edge cases:** Trivial group (`0`), free groups (`1`, `2`, ...), empty
  relators, free products (`~`), torsion vs. infinite rank, and relabeling
  invariance.

## 2. Keep Math Modules Clean & Pure

- Place new modules in the matching subfolder under `src/math/` rather than
  dumping files into `src/math/` root (keep `src/math/engine.ts` as the sole
  root facade).
- Keep `src/math/` independent of React, DOM, and UI components.
- Avoid silently bloating a single math module past ~500 lines when a distinct
  mathematical sub-algorithm belongs in its own focused file.

## 3. Deterministic Soundness Verification

After every algorithmic change, verify soundness before finishing:
- Run the relevant Vitest suites (and full `npm test` for core changes).
- For enumeration/standardization changes: confirm **100% golden parity**
  against `scripts/julia-cross-check/` and relabeling/idempotence tests.
- For invariant or certificate changes: confirm **zero invariant conflicts**
  and **100% deterministic verification** across every edge in
  `public/data/connections.json` (`tests/graphStore.test.ts`,
  `tests/advancedInvariants.test.ts`).
- When introducing a new invariant or proof method, add focused unit/property
  tests covering both positive and negative cases.

## 4. Lightweight Math-Index Sync (Math Only)

Do **not** create boilerplate UI or website architecture docs. Only keep the
math/logic map accurate:
- If a file in `src/math/` is added, moved, split, or substantially repurposed,
  update `src/math/README.md` in the same change.
- If an enumeration, standardization, or core mathematical algorithm changes in
  behavior or complexity, log a short entry in `ALGORITHM_CHANGES.md`.
- Summarize what changed mathematically and which tests verify it in your final
  reply.
