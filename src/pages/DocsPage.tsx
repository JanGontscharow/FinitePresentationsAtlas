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
        <h1 style={{ margin: '0 0 0.65rem', fontSize: '1.5rem' }}>
          Motivation: Why an Atlas of Finitely Presented Groups?
        </h1>
        <p style={{ marginTop: 0 }}>
          This project began with a simple question: <em>what are the first N finitely
          presented groups?</em> For finite groups, this question has a familiar
          answer—you increase the order <code>|G|</code> step by step and classify
          every group of each order. Because finite presentations are countable, one
          can in principle enumerate all finitely presented groups as well, yet no
          straightforward atlas of this kind seemed to exist.
        </p>
        <p>
          The central obstacle is redundancy. Enumerating presentations naively
          produces huge numbers of different presentations for the same group, and
          because the group isomorphism problem is undecidable (Novikov–Boone), no
          computable enumeration can ever be completely duplicate-free. Among many
          possible approaches, this atlas factors out the purely combinatorial
          symmetries of a presentation—generator relabeling, relator ordering, cyclic
          rotation, inversion, and trivial abbreviations—via{' '}
          <a href={buildAlgorithmHref('hyperoctahedral_standardization')}>
            procedural standard enumeration
          </a>
          , and pairs it with{' '}
          <a href={buildAlgorithmHref('conjugate_witness_verification')}>
            machine-verified isomorphism certificates
          </a>{' '}
          to collapse deeper equivalences over time.
        </p>
        <p style={{ marginBottom: '0.45rem' }}>
          A structured enumeration of finitely presented groups opens up several
          possibilities:
        </p>
        <ul style={{ marginTop: 0, marginBottom: 0 }}>
          <li>
            <strong>Empirical statistics:</strong> Measuring how often properties
            such as finiteness, abelianness, or freeness appear across the first{' '}
            <em>N</em> groups.
          </li>
          <li>
            <strong>Searching for examples:</strong> Finding groups with specific
            combinations of properties is notoriously difficult—and wasteful when
            different presentations secretly define the same group. A reduced
            enumeration enables systematic brute-force search for examples,
            counterexamples, and unexpectedly interesting groups.
          </li>
          <li>
            <strong>Data-driven conjectures:</strong> Inspired by{' '}
            <a
              href="https://doi.org/10.1038/s41586-021-04086-x"
              target="_blank"
              rel="noreferrer"
            >
              Davies et al. (<em>Nature</em>, 2021)
            </a>
            , who applied machine learning to large tables of knots and their
            invariants to uncover new mathematical hypotheses, this project aims to
            build structured invariant data that can surface statistical evidence
            for relationships between group properties.
          </li>
          <li>
            <strong>Hands-on exploration:</strong> Above all, the atlas is meant to
            make finitely presented group theory more tangible, interactive, and
            genuinely fun to explore.
          </li>
        </ul>
      </section>

      <section className="card">
        <h2 className="card-title" style={{ marginBottom: '0.6rem' }}>
          Design Choices &amp; Caveats
        </h2>
        <ul style={{ marginTop: 0, marginBottom: 0 }}>
          <li>
            <strong>Caveat — there is no single "first <em>N</em> groups":</strong>{' '}
            Unlike finite groups ordered naturally by their order <code>|G|</code>,
            finitely presented groups have no single canonical ordering. Which groups
            appear in the "first <em>N</em>"—and therefore any empirical proportions
            such as the share of finite or abelian groups—depend directly on the
            chosen enumeration and complexity measure.
          </li>
          <li>
            <strong>Ordering by total relator length <code>L</code> first (and the bound <code>r ≤ ⌊L/2⌋</code>):</strong>{' '}
            Fixing the generator rank <code>r</code> first leaves infinitely many
            relator lengths, so you cannot exhaust one rank before moving to the next.
            Ordering by total relator length <code>L = ∑ |rᵢ|</code> first solves
            this: because every generator must appear at least twice (no
            abbreviations and no isolated generators), the rank is automatically
            bounded by <code>r ≤ ⌊L/2⌋</code> (equivalently <code>2r ≤ L</code>),
            guaranteeing that every total length <code>L</code> contains only finitely
            many presentations. Relator-free groups (<code>L = 0</code>: the trivial
            group <code>0</code> and free groups <code>Fᵣ</code>) sit outside the{' '}
            <code>L ≥ 2</code> connected stream and appear via their canonical IDs
            when simplifying or linking.
          </li>
          <li>
            <strong>Eliminating trivial abbreviations:</strong> If a generator occurs
            only once in a relator, it can be solved in terms of the remaining letters
            and eliminated immediately along with that relator (length-1 relators like{' '}
            <code>a = 1</code> are a special case, so every surviving relator has
            length <code>≥ 2</code>). Allowing abbreviations would flood the
            enumeration with easily removable duplicates—for example, in one-relator
            presentations, every abbreviation relator simply drops a generator and
            collapses to a free group, generating vast numbers of redundant free-group
            presentations.
          </li>
          <li>
            <strong>Connected presentations only (free-product splitting):</strong>{' '}
            If the generators and relators split into disconnected components{' '}
            <code>⟨X₁ ⊔ X₂ | R₁ ⊔ R₂⟩</code>, the group is the free product{' '}
            <code>G₁ * G₂</code> of strictly smaller presentations. Requiring
            connected presentations breaks the enumeration into independent
            building blocks (mirroring free-product decomposition / Grushko's theorem)
            and eliminates trivial free-factor padding (such as <code>G * ℤ</code>)
            and duplicate combinations of smaller groups.{' '}
            <span className="muted">
              (Caveat: connectivity is purely syntactic—a connected presentation can
              still happen to define a free product, free group, or trivial group in
              disguise.)
            </span>
          </li>
          <li>
            <strong>Syntactic symmetries rather than Tietze/Nielsen moves or substring matching:</strong>{' '}
            The enumeration removes only purely syntactic redundancies—free and cyclic
            reduction, duplicate relators, relator rotation/inversion/reordering, and
            signed generator permutations (<code>Bᵣ</code>). Deeper equivalence
            operations such as Tietze or Nielsen moves—or substring-matching relator
            simplification (used separately in the optional{' '}
            <a href={buildAlgorithmHref('tietze_simplification')}>
              Tietze/Havas simplifier
            </a>
            )—could collapse additional duplicates, but baking them into the
            enumeration itself would make the normal form slower, harder to
            characterize, and much less transparent. Keeping the enumeration rule
            simple and fast, while handling deeper equivalences separately via
            verified isomorphism certificates and three-valued invariants (yielding
            provable bounds on statistics), keeps the boundary between enumerated
            presentations and proven group isomorphisms completely clear.
          </li>
        </ul>
      </section>

      <section className="card">
        <h2 className="card-title" style={{ marginBottom: '0.5rem' }}>
          Mathematical Design, Properties &amp; Algorithms
        </h2>
        <p className="muted" style={{ margin: 0 }}>
          Below is the technical architecture behind the atlas. Click any property
          or algorithm for its dedicated reference page.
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
