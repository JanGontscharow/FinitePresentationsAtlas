import { useEffect, useMemo, useState } from 'react';
import { PresentationDisplay } from '../components/PresentationDisplay';
import { lookupGroupCatalog } from '../data/groupCatalog';
import { getMathEngine } from '../math/engine';
import { letterToString, wordToDisplay } from '../math/representation/alphabet';
import type { StandardizationResult } from '../math/representation/contracts';
import { parsePresentation } from '../math/representation/parser';
import { buildClassHref, buildGroupHref } from '../state/router';
import { useWorkbench } from '../state/workbenchContext';

const EXAMPLES = [
  { label: 'ℤ²', value: 'a, b | [a, b]' },
  { label: 'S₃', value: 'r, s | r^3, s^2, srsr' },
  { label: 'B₃', value: 'a, b | aba = bab' },
  { label: 'Q₈', value: 'i, j | i^4, i^2J^2, jiJi' },
  { label: 'D∞', value: 'r, s | s^2, srsr' },
  { label: 'ℤ ∗ C₂ ∗ C₃', value: 'a, b, c | a^2, b^3' },
  { label: 'Abbreviation', value: 'a, b, c | abc, b^2c^3' },
];

type KnowlId = 'connected' | 'comb' | 'abbrev' | 'certs';

export function HomePage() {
  const {
    store,
    storeReady,
    graphVersion,
    wordStyle,
    lastStandardized,
    setLastStandardized,
    recordRecentId,
  } = useWorkbench();

  const [rawInput, setRawInput] = useState(lastStandardized?.rawInput ?? '');
  const [liveResult, setLiveResult] = useState<StandardizationResult | null>(
    lastStandardized?.result ?? null
  );
  const [liveError, setLiveError] = useState<string | null>(null);
  const [openKnowls, setOpenKnowls] = useState<Record<KnowlId, boolean>>({
    connected: false,
    comb: false,
    abbrev: false,
    certs: false,
  });

  const evaluatePresentation = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) {
      setLiveResult(null);
      setLiveError(null);
      setLastStandardized(null);
      return;
    }

    try {
      const parsed = parsePresentation(trimmed);
      const res = getMathEngine().standardize(parsed);
      setLiveResult(res);
      setLiveError(null);
      setLastStandardized({ rawInput: text, result: res });
      recordRecentId(res.standard.id);
    } catch (err) {
      setLiveResult(null);
      setLiveError(err instanceof Error ? err.message : String(err));
    }
  };

  // Live standardization as the user types (light debounce for smooth typing)
  useEffect(() => {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      setLiveResult(null);
      setLiveError(null);
      return;
    }

    const timer = window.setTimeout(() => {
      evaluatePresentation(rawInput);
    }, 60);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawInput]);

  const classInfo = useMemo(() => {
    if (!liveResult) return null;
    const stdId = liveResult.standard.id;
    const classIndex = store.getBrowseClassIndex();
    const repId = classIndex.repByMemberId.get(stdId) ?? stdId;
    const members = classIndex.membersByRepId.get(repId);
    const classSize = members ? members.length : 1;
    const catalog = lookupGroupCatalog(repId);
    return { stdId, repId, classSize, catalog };
  }, [liveResult, store, storeReady, graphVersion]);

  const toggleKnowl = (id: KnowlId) => {
    setOpenKnowls((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleSelectExample = (value: string) => {
    setRawInput(value);
    evaluatePresentation(value);
  };

  const handleClear = () => {
    setRawInput('');
    setLiveResult(null);
    setLiveError(null);
    setLastStandardized(null);
  };

  return (
    <div>
      {/* Prominent verification & status warning on the homepage */}
      <section
        className="home-disclaimer"
        role="note"
        aria-label="Verification status warning"
      >
        <span className="home-disclaimer-icon" aria-hidden="true">
          ⚠
        </span>
        <div className="home-disclaimer-body">
          <h2 className="home-disclaimer-title">
            Work in progress — provisional computational results
          </h2>
          <p className="home-disclaimer-text">
            Much of this website is AI-generated and under active development.
            The{' '}
            <strong>
              invariant calculations are AI-generated and not yet reviewed
            </strong>
            , so computed group properties, deductions, and bounds should be
            treated with particular care as provisional results. The enumeration
            algorithm is mostly human-developed and reviewed, though not yet
            formally verified; curated aliases and documentation are likewise in
            progress and not yet thoroughly reviewed.
          </p>
          <details className="home-disclaimer-details">
            <summary>Details</summary>
            <ul>
              <li>
                <strong>Group invariants (AI-generated, not yet reviewed):</strong>{' '}
                How properties, deductions, and distinguishing invariants are
                computed has not yet been reviewed; treat{' '}
                <code>ProvenTrue</code>/<code>ProvenFalse</code> labels and
                invariant-based bounds as provisional.
              </li>
              <li>
                <strong>
                  Enumeration algorithm (mostly human-developed &amp; reviewed,
                  not yet formally verified):
                </strong>{' '}
                Presentation standardization and orderly enumeration are mostly
                human-developed and have been reviewed, though not yet formally
                verified; ordering and empirical frequencies also depend on
                sorting by total relator length <code>L</code>.
              </li>
              <li>
                <strong>Curated aliases &amp; textbook forms (provisional):</strong>{' '}
                Named groups, aliases, and traditional presentations are
                partially curated, incomplete, and under review.
              </li>
              <li>
                <strong>Documentation (AI-generated, in progress):</strong> The
                Docs, property notes, and algorithm descriptions are
                AI-generated and have not yet been thoroughly reviewed.
              </li>
            </ul>
          </details>
        </div>
      </section>

      {/* Hero & Live Presentation Entry */}
      <section className="hero">
        <h1>Atlas of Finitely Presented Groups</h1>
        <p>
          An experimental reference atlas enumerating finitely presented groups
          under a canonical ordering and organizing known equivalences through
          machine-verified isomorphism certificates.
        </p>

        <div className="home-entry-block">
          <label htmlFor="home-presentation-input" className="home-entry-label">
            Enter a presentation
          </label>
          <input
            id="home-presentation-input"
            type="text"
            className="input"
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            placeholder="a, b | aba = bab"
            spellCheck={false}
            autoComplete="off"
          />

          <div className="home-examples-bar">
            <span>Examples:</span>
            {EXAMPLES.map((ex) => (
              <button
                key={ex.label}
                type="button"
                className="home-example-link"
                onClick={() => handleSelectExample(ex.value)}
              >
                {ex.label}
              </button>
            ))}
            {rawInput.trim().length > 0 && (
              <button
                type="button"
                className="home-example-clear"
                onClick={handleClear}
              >
                Clear
              </button>
            )}
          </div>

          <div className="home-live-result" aria-live="polite">
            {rawInput.trim().length === 0 ? (
              <div className="muted" style={{ fontSize: '0.84rem' }}>
                Type a presentation above (e.g.{' '}
                <code>a, b | aba = bab</code>) to see its standard form and jump
                directly to its entry or isomorphism class.
              </div>
            ) : liveError ? (
              <div className="home-live-error">{liveError}</div>
            ) : liveResult && classInfo ? (
              <div>
                <div className="flex-between" style={{ alignItems: 'center' }}>
                  <div style={{ minWidth: 0 }}>
                    <div
                      className="muted"
                      style={{ fontSize: '0.78rem', marginBottom: '0.25rem' }}
                    >
                      Standard presentation
                    </div>
                    <PresentationDisplay presentation={liveResult.standard} />
                    {(classInfo.catalog ||
                      classInfo.repId !== classInfo.stdId ||
                      classInfo.classSize > 1) && (
                      <div
                        className="muted"
                        style={{ fontSize: '0.82rem', marginTop: '0.3rem' }}
                      >
                        {classInfo.catalog && (
                          <span>
                            {classInfo.catalog.aliasSubscript ? (
                              <>
                                {classInfo.catalog.aliasSubscript.base}
                                <sub>{classInfo.catalog.aliasSubscript.sub}</sub>
                                {classInfo.catalog.aliasSubscript.suffix ?? ''}
                              </>
                            ) : (
                              classInfo.catalog.alias
                            )}
                          </span>
                        )}
                        {classInfo.catalog &&
                          (classInfo.repId !== classInfo.stdId ||
                            classInfo.classSize > 1) &&
                          ' · '}
                        {classInfo.repId !== classInfo.stdId ? (
                          <span>Class representative: {classInfo.repId}</span>
                        ) : classInfo.classSize > 1 ? (
                          <span>
                            Class of {classInfo.classSize} known presentations
                          </span>
                        ) : null}
                      </div>
                    )}
                  </div>

                  <div className="flex-row">
                    <a
                      href={buildGroupHref(classInfo.stdId)}
                      className="btn btn-primary"
                    >
                      Entry →
                    </a>
                    <a
                      href={buildClassHref(classInfo.repId)}
                      className="btn"
                    >
                      Class →
                    </a>
                  </div>
                </div>

                {liveResult.eliminatedAbbreviations.length > 0 && (
                  <div
                    className="muted"
                    style={{ fontSize: '0.82rem', marginTop: '0.5rem' }}
                  >
                    Eliminated abbreviation:{' '}
                    <code>
                      {liveResult.eliminatedAbbreviations
                        .map(
                          (ab) =>
                            `${letterToString(ab.generator, true)} = ${wordToDisplay(
                              ab.replacement,
                              wordStyle
                            )}`
                        )
                        .join(', ')}
                    </code>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {/* Introduction & Orientation */}
      <section className="card home-intro-card">
        <div className="flex-between home-intro-header">
          <h2 className="card-title" style={{ margin: 0 }}>
            Introduction
          </h2>
          <a href="#/docs" style={{ fontSize: '0.86rem' }}>
            Full documentation →
          </a>
        </div>

        <p className="home-intro-lead">
          Unlike finite groups—which can be listed cleanly by order{' '}
          <code>|G|</code>—finitely presented groups admit infinitely many
          presentations for the same group, and the isomorphism problem is
          undecidable in general. This atlas tackles that gap in three layers
          (click any underlined term for a short explanation):
        </p>

        <dl className="home-intro-list">
          <div className="home-intro-item">
            <dt>1. Canonical enumeration of presentations</dt>
            <dd>
              We list{' '}
              <button
                type="button"
                className="home-knowl-term"
                aria-expanded={openKnowls.connected}
                onClick={() => toggleKnowl('connected')}
              >
                connected presentations
              </button>{' '}
              in order of size while eliminating purely{' '}
              <button
                type="button"
                className="home-knowl-term"
                aria-expanded={openKnowls.comb}
                onClick={() => toggleKnowl('comb')}
              >
                combinatorial redundancies
              </button>{' '}
              (such as generator relabeling, relator rotation, and{' '}
              <button
                type="button"
                className="home-knowl-term"
                aria-expanded={openKnowls.abbrev}
                onClick={() => toggleKnowl('abbrev')}
              >
                trivial abbreviations
              </button>
              ), so each combinatorial symmetry class appears once.
            </dd>
            {openKnowls.connected && (
              <div className="home-knowl-box">
                <strong>Connected presentations:</strong> If a presentation
                splits into parts that share no generators, it defines a free
                product <code>G₁ ∗ G₂</code> of strictly smaller groups.
                Restricting the main enumeration to connected presentations
                avoids redundant free-product combinations while still
                supporting disconnected presentations by ID.
              </div>
            )}
            {openKnowls.comb && (
              <div className="home-knowl-box">
                <strong>Combinatorial redundancies:</strong> Generator
                relabeling and inversion, cyclic relator rotation, relator
                inversion, and relator reordering are normalized deterministically
                into a single standard form (e.g., <code>2_abAB</code>).
                Ordering by total relator length <code>L = ∑|rᵢ|</code>{' '}
                guarantees each size level has only finitely many presentations
                (with rank <code>r ≤ ⌊L/2⌋</code>).
              </div>
            )}
            {openKnowls.abbrev && (
              <div className="home-knowl-box">
                <strong>Trivial abbreviations:</strong> Whenever a generator
                appears only once in a relator, it can be solved in terms of the
                remaining letters and substituted out—preventing the enumeration
                from flooding with redundant presentations of smaller groups.
              </div>
            )}
          </div>

          <div className="home-intro-item">
            <dt>2. Verified isomorphism classes</dt>
            <dd>
              Different presentations that define the same group can be linked
              and merged into a shared isomorphism class using deterministic,
              machine-checked{' '}
              <button
                type="button"
                className="home-knowl-term"
                aria-expanded={openKnowls.certs}
                onClick={() => toggleKnowl('certs')}
              >
                isomorphism certificates
              </button>
              .
            </dd>
            {openKnowls.certs && (
              <div className="home-knowl-box">
                <strong>Isomorphism certificates:</strong> Explicit
                homomorphisms <code>Φ: X → F(Y)</code> and{' '}
                <code>Ψ: Y → F(X)</code> paired with conjugate-product witnesses
                proving every relator and round-trip obligation equals 1 in the
                free group. Verification runs deterministically in linear time.
              </div>
            )}
          </div>

          <div className="home-intro-item">
            <dt>3. Invariants &amp; undecidability</dt>
            <dd>
              Because many properties of finitely presented groups are
              undecidable, each property is recorded as proven true, proven
              false, or unknown—and proven facts propagate across every
              presentation in the same isomorphism class to produce rigorous
              bounds in <a href="#/stats">Statistics</a>.
            </dd>
          </div>
        </dl>

        <div className="home-directory">
          <h3 className="home-directory-heading">Using the Atlas</h3>
          <div className="home-directory-grid">
            <div>
              <a href="#/browse" className="home-directory-link">
                Browse →
              </a>{' '}
              <span className="muted">
                Stream enumerated presentations and filter by group properties.
              </span>
            </div>
            <div>
              <a href="#/stats" className="home-directory-link">
                Statistics →
              </a>{' '}
              <span className="muted">
                Inspect class collapse efficiency and property proportions over
                ranges.
              </span>
            </div>
            <div>
              <a href="#/connect" className="home-directory-link">
                Verify &amp; Link →
              </a>{' '}
              <span className="muted">
                Explore unknown-status pairs and verify isomorphism certificates
                locally in your browser.
              </span>
            </div>
            <div>
              <a href="#/docs" className="home-directory-link">
                Docs →
              </a>{' '}
              <span className="muted">
                Read the motivation, design caveats, decidability table, and
                algorithm reference.
              </span>
            </div>
          </div>
        </div>

        <details className="home-caveats">
          <summary>Design caveats &amp; scope at a glance</summary>
          <ul>
            <li>
              <strong>No unique &ldquo;first N groups&rdquo;:</strong> Empirical
              frequencies depend on ordering by total relator length{' '}
              <code>L</code> and syntactic normal form.
            </li>
            <li>
              <strong>Connected building blocks only:</strong> Disconnected
              presentations split into free products (<code>G₁ ∗ G₂</code>) and
              are excluded from the main stream, though supported by ID and
              standardization.
            </li>
            <li>
              <strong>Fast syntax vs. explicit proofs:</strong> Standardization
              handles only syntactic symmetries; deeper equivalences live
              explicitly in the verified isomorphism graph.
            </li>
          </ul>
        </details>
      </section>
    </div>
  );
}
