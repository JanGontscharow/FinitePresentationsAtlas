# Atlas of Finitely Presented Groups

**Live site:** https://jangontscharow.github.io/FinitePresentationsAtlas/

A browser-first, serverless encyclopedia and verification workbench for **finitely presented (FP) groups**, ported from `FinitePresentations.jl` into a modular TypeScript math engine with React UI.

## Features

- **Presentation Standardizer**: Relabeling-invariant abbreviation elimination, free-product decomposition, and exact hyperoctahedral ($B_r$) standardization producing lossless URL-safe standard IDs (`0`, `1`, `2_abAB`, `1_aa~1_aa`).
- **Systematic Partition Browser**: Orderly enumeration of connected, abbreviation-free standard presentations by `(maxgen, partition)` with precomputed static JSON buckets (total length ≤ 8), Web Worker lazy streaming, pagination fallback, and combinatorial guardrails.
- **Machine-Checkable Isomorphism Certificates**: Deterministic linear-time verification of explicit generator maps $(\Phi, \Psi)$ backed by conjugate-product witnesses (algebraic van Kampen diagrams), plus a **proof-carrying Knuth-Bendix auto-prover** running in a Web Worker.
- **Equivalence Classes & Invariants**: Union-Find component merging, automatic transitive generator-map composition, Smith Normal Form abelianization ($G/[G,G]$), and invariant conflict warnings.

## Local Development

```bash
npm install
npm test          # Run Vitest unit, golden-parity, property, and auto-prover suites
npm run precompute # Regenerate public/data/precomputed/* and starter connections.json
npm run dev       # Start local dev server
npm run build     # Type-check and build static bundle into dist/
npm run preview   # Preview production build locally
```

## Deploying to GitHub Pages

1. Push this repository to GitHub (named `FinitePresentationsAtlas` so it matches `base: '/FinitePresentationsAtlas/'` in `vite.config.ts`).
2. In your GitHub repository settings, go to **Pages → Source** and choose **GitHub Actions**.
3. Every push to `main` automatically runs tests, builds the app, and publishes via `.github/workflows/deploy.yml`.

## License & Citation

- **Source code** (`src/`, `scripts/`, `tests/`, and build configuration): licensed under the **GNU General Public License v3.0 (`GPL-3.0-only`)** — see [`LICENSE`](LICENSE).
- **Atlas data & documentation** (`public/data/` and written documentation): licensed under **Creative Commons Attribution-ShareAlike 4.0 International (`CC-BY-SA-4.0`)** — see [`LICENSE-DATA`](LICENSE-DATA).
- **Contributions:** By submitting a pull request or contribution to this repository, you agree to license code contributions under `GPL-3.0-only` and data/documentation contributions under `CC-BY-SA-4.0`.
- **Citation:** See [`CITATION.cff`](CITATION.cff) (or use GitHub's **Cite this repository** button).
