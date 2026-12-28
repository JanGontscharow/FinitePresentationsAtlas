const DECIDABILITY_ROWS = [
  {
    property: 'Abelianization G/[G, G]',
    status: 'Fully decidable',
    badge: 'badge-true',
    method: 'Smith Normal Form over ℤ on the integer relator exponent matrix (implemented live client-side).',
  },
  {
    property: 'Perfect (G = [G, G])',
    status: 'Fully decidable',
    badge: 'badge-true',
    method: 'Check whether the abelianization is trivial (implemented live client-side).',
  },
  {
    property: 'Subgroup of fixed finite index n',
    status: 'Fully decidable',
    badge: 'badge-true',
    method: 'Enumerate transitive homomorphisms φ: G → Sₙ; compute subgroup abelianizations via Reidemeister–Schreier.',
  },
  {
    property: 'Surjection onto fixed finite group Q',
    status: 'Fully decidable',
    badge: 'badge-true',
    method: 'Exhaustively test maps X → Q for relator preservation and surjectivity.',
  },
  {
    property: 'Abelian',
    status: 'Semi-decidable',
    badge: 'badge-warn',
    method: 'Prove [a, b] = 1 for all generator pairs a, b ∈ X via conjugate-product witnesses.',
  },
  {
    property: 'Finite (and exact order |G|)',
    status: 'Semi-decidable',
    badge: 'badge-warn',
    method: 'Todd–Coxeter coset enumeration on {1}; guaranteed to halt if finite.',
  },
  {
    property: 'Nilpotent',
    status: 'Semi-decidable',
    badge: 'badge-warn',
    method: "Test nilpotency class c = 1, 2, 3, ... via Sims's algorithm (1987).",
  },
  {
    property: 'Trivial (G = {1})',
    status: 'Semi-decidable',
    badge: 'badge-warn',
    method: 'Prove x = 1 for every generator x ∈ X via conjugate-product witnesses.',
  },
  {
    property: 'Isomorphic to fixed FP group H',
    status: 'Semi-decidable',
    badge: 'badge-warn',
    method: 'Search for morphism maps (Φ, Ψ) + conjugate-product witnesses (implemented via proof-carrying Knuth-Bendix).',
  },
  {
    property: 'Finite exponent',
    status: 'Not semi-decidable',
    badge: 'badge-false',
    method: 'Checking xⁿ = 1 on generators does not imply gⁿ = 1 for all g ∈ G.',
  },
  {
    property: 'Solvable / Metabelian',
    status: 'Open problem',
    badge: 'badge-false',
    method: 'Free solvable groups are not finitely presented.',
  },
];

export function DocsPage() {
  return (
    <div>
      <section className="card">
        <h1 style={{ margin: '0 0 0.5rem', fontSize: '1.5rem' }}>
          Mathematical Design &amp; Decidability Boundaries
        </h1>
        <p className="muted" style={{ margin: 0 }}>
          Because the isomorphism problem for finitely presented groups is formally
          undecidable (Novikov–Boone Theorem), the Atlas separates{' '}
          <strong>procedural standard enumeration</strong> from{' '}
          <strong>machine-verified isomorphism certificates</strong>.
        </p>
      </section>

      <section className="card">
        <h2 className="card-title">1. Presentation Standardization &amp; Standard ID Grammar</h2>
        <p>
          Every user-supplied presentation <code>⟨X | R⟩</code> is standardized in four
          deterministic stages (ported from <code>FinitePresentations.jl</code>):
        </p>
        <ol>
          <li>
            <strong>Relabeling-invariant abbreviation elimination</strong>: any
            generator occurring once in a relator is solved and substituted out;
            ties break by resulting total relator length and standard key so
            relabeling input generators never changes the standard output.
          </li>
          <li>
            <strong>Free-product decomposition</strong>: relators are partitioned
            into connected components sharing generators.
          </li>
          <li>
            <strong>Hyperoctahedral standardization (Bᵣ)</strong>: each connected
            component is minimized under cyclic rotation, relator inversion
            (<code>r ↔ r⁻¹</code>), relator reordering (descending length blocks),
            and signed generator permutations using an exact branch-and-bound search.
          </li>
          <li>
            <strong>Lossless URL-safe IDs</strong>: <code>0</code> for the trivial
            group, <code>1</code> for ℤ, <code>r_w1_w2</code> for a connected
            component (e.g. <code>2_abAB</code>), and <code>~</code>-joined IDs
            for free products (e.g. <code>1_aa~1_aa</code> for C₂ ∗ C₂).
          </li>
        </ol>
      </section>

      <section className="card">
        <h2 className="card-title">2. Conjugate-Product Isomorphism Certificates</h2>
        <p>
          A pair of generator maps <code>Φ: X → F(Y)</code> and{' '}
          <code>Ψ: Y → F(X)</code> induces mutually inverse isomorphisms{' '}
          <code>G(P) ≅ G(Q)</code> if and only if all{' '}
          <code>|R| + |S| + |X| + |Y|</code> obligation words represent the identity:
        </p>
        <ul>
          <li><code>Φ(r) = 1</code> in <code>G(Q)</code> for each <code>r ∈ R</code></li>
          <li><code>Ψ(s) = 1</code> in <code>G(P)</code> for each <code>s ∈ S</code></li>
          <li><code>Ψ(Φ(x))·x⁻¹ = 1</code> in <code>G(P)</code> for each <code>x ∈ X</code></li>
          <li><code>Φ(Ψ(y))·y⁻¹ = 1</code> in <code>G(Q)</code> for each <code>y ∈ Y</code></li>
        </ul>
        <p style={{ marginBottom: 0 }}>
          Each triviality proof is stored as a finite list of conjugate factors{' '}
          <code>(uᵢ, jᵢ, εᵢ)</code> satisfying{' '}
          <code>w = ∏ uᵢ · sⱼᵢ^εᵢ · uᵢ⁻¹</code> in the free group (an algebraic van
          Kampen diagram). Verification is strictly deterministic and linear-time; the
          optional Auto-Verifier uses proof-carrying Knuth-Bendix completion inside a
          Web Worker to synthesize witnesses automatically.
        </p>
      </section>

      <section className="card">
        <h2 className="card-title">3. Decidability Classification of Group Invariants</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          By the Adian–Rabin theorem, all Markov properties of finitely presented
          groups are undecidable in general. The Atlas models invariants with
          three-valued truth states (<code>ProvenTrue</code>,{' '}
          <code>ProvenFalse</code>, <code>Unknown</code>) and propagates proven
          facts across equivalence classes.
        </p>
        <table className="table">
          <thead>
            <tr>
              <th>Property</th>
              <th>Decidability</th>
              <th>Computation / Verification Method</th>
            </tr>
          </thead>
          <tbody>
            {DECIDABILITY_ROWS.map((row) => (
              <tr key={row.property}>
                <td style={{ fontWeight: 600 }}>{row.property}</td>
                <td>
                  <span className={`badge ${row.badge}`}>{row.status}</span>
                </td>
                <td>{row.method}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
