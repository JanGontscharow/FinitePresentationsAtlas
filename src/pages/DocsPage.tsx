import {
  ALGORITHM_DOCS,
  getAlgorithmDoc,
  getDecidabilityBadgeClass,
  PROPERTY_DOCS,
} from '../data/knowledgeCatalog';
import { buildAlgorithmHref, buildPropertyHref } from '../state/router';

export function DocsPage() {
  return (
    <div>
      <section className="card">
        <h1 style={{ margin: '0 0 0.5rem', fontSize: '1.5rem' }}>
          Mathematical Design, Properties &amp; Algorithms
        </h1>
        <p className="muted" style={{ margin: 0 }}>
          Because the isomorphism problem for finitely presented groups is formally
          undecidable (Novikov–Boone Theorem), the Atlas separates{' '}
          <a href={buildAlgorithmHref('hyperoctahedral_standardization')}>
            procedural standard enumeration
          </a>{' '}
          from{' '}
          <a href={buildAlgorithmHref('conjugate_witness_verification')}>
            machine-verified isomorphism certificates
          </a>
          . Click any property or algorithm below for its dedicated reference page.
        </p>
      </section>

      <section className="card">
        <h2 className="card-title">1. Presentation Standardization &amp; Standard ID Grammar</h2>
        <p>
          Every user-supplied presentation <code>⟨X | R⟩</code> is standardized in four
          deterministic stages via{' '}
          <a href={buildAlgorithmHref('hyperoctahedral_standardization')}>
            Hyperoctahedral (Bᵣ) Standardization
          </a>{' '}
          (ported from <code>FinitePresentations.jl</code>):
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
          Kampen diagram).{' '}
          <a href={buildAlgorithmHref('conjugate_witness_verification')}>
            Certificate verification
          </a>{' '}
          is strictly deterministic and linear-time; the optional Auto-Verifier uses{' '}
          <a href={buildAlgorithmHref('proof_knuth_bendix')}>
            proof-carrying Knuth–Bendix completion
          </a>{' '}
          and{' '}
          <a href={buildAlgorithmHref('tietze_simplification')}>
            Havas/Nielsen Tietze simplification
          </a>{' '}
          to synthesize witnesses automatically.
        </p>
      </section>

      <section className="card">
        <h2 className="card-title">
          3. Group Properties &amp; Decidability Boundaries ({PROPERTY_DOCS.length})
        </h2>
        <p className="muted" style={{ marginTop: 0 }}>
          By the Adian–Rabin theorem, all Markov properties of finitely presented
          groups are undecidable in general. The Atlas models invariants with
          three-valued truth states (<code>ProvenTrue</code>,{' '}
          <code>ProvenFalse</code>, <code>Unknown</code>) and propagates proven
          facts across isomorphism classes. Click any property or algorithm to learn more.
        </p>
        <h3 style={{ fontSize: '0.98rem', margin: '0.85rem 0 0.45rem' }}>
          Core Structural Properties (
          {PROPERTY_DOCS.filter((p) => p.category === 'structural').length})
        </h3>
        <table className="table">
          <thead>
            <tr>
              <th>Property</th>
              <th>Decidability</th>
              <th>Relevant Algorithms</th>
            </tr>
          </thead>
          <tbody>
            {PROPERTY_DOCS.filter((p) => p.category === 'structural').map((prop) => (
              <tr key={prop.id}>
                <td style={{ fontWeight: 600 }}>
                  <a href={buildPropertyHref(prop.id)}>{prop.label}</a>
                  <div className="muted" style={{ fontSize: '0.78rem', fontWeight: 400 }}>
                    {prop.summary}
                  </div>
                </td>
                <td>
                  <span className={`badge ${getDecidabilityBadgeClass(prop.decidability)}`}>
                    {prop.decidability}
                  </span>
                </td>
                <td>
                  <div className="chips" style={{ marginTop: 0 }}>
                    {prop.algorithmIds.slice(0, 4).map((aid) => {
                      const algo = getAlgorithmDoc(aid);
                      if (!algo) return null;
                      return (
                        <a
                          key={aid}
                          href={buildAlgorithmHref(algo.id)}
                          className="chip"
                        >
                          {algo.shortName}
                        </a>
                      );
                    })}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <h3 style={{ fontSize: '0.98rem', margin: '1.25rem 0 0.45rem' }}>
          Combinatorial &amp; Distinguishing Invariants (
          {PROPERTY_DOCS.filter((p) => p.category === 'combinatorial').length})
        </h3>
        <table className="table">
          <thead>
            <tr>
              <th>Invariant</th>
              <th>Decidability</th>
              <th>Relevant Algorithms</th>
            </tr>
          </thead>
          <tbody>
            {PROPERTY_DOCS.filter((p) => p.category === 'combinatorial').map((prop) => (
              <tr key={prop.id}>
                <td style={{ fontWeight: 600 }}>
                  <a href={buildPropertyHref(prop.id)}>{prop.label}</a>
                  <div className="muted" style={{ fontSize: '0.78rem', fontWeight: 400 }}>
                    {prop.summary}
                  </div>
                </td>
                <td>
                  <span className={`badge ${getDecidabilityBadgeClass(prop.decidability)}`}>
                    {prop.decidability}
                  </span>
                </td>
                <td>
                  <div className="chips" style={{ marginTop: 0 }}>
                    {prop.algorithmIds.slice(0, 4).map((aid) => {
                      const algo = getAlgorithmDoc(aid);
                      if (!algo) return null;
                      return (
                        <a
                          key={aid}
                          href={buildAlgorithmHref(algo.id)}
                          className="chip"
                        >
                          {algo.shortName}
                        </a>
                      );
                    })}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2 className="card-title">4. Algorithms &amp; Proof Methods ({ALGORITHM_DOCS.length})</h2>
        <div className="grid-cards">
          {ALGORITHM_DOCS.map((algo) => (
            <a
              key={algo.id}
              href={buildAlgorithmHref(algo.id)}
              className="browse-item knowledge-card"
            >
              <div className="flex-between" style={{ width: '100%' }}>
                <strong>{algo.name}</strong>
                <span
                  className={`badge ${
                    algo.implementedInAtlas ? 'badge-true' : 'badge-info'
                  }`}
                >
                  {algo.implementedInAtlas ? 'In Atlas' : 'Reference'}
                </span>
              </div>
              <div className="muted" style={{ fontSize: '0.82rem' }}>
                {algo.summary}
              </div>
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
