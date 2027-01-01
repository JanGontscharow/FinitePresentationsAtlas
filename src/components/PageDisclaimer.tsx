import React, { useEffect, useState } from 'react';
import type { AtlasRoute } from '../state/router';

interface DisclaimerPoint {
  lead: string;
  body: React.ReactNode;
}

interface PageDisclaimerContent {
  label: string;
  summary: React.ReactNode;
  points: readonly DisclaimerPoint[];
}

function getPageDisclaimer(page: AtlasRoute['page']): PageDisclaimerContent | null {
  switch (page) {
    case 'home':
      return null;

    case 'browse':
      return {
        label: 'Provisional:',
        summary: (
          <>
            Property filters and invariant columns use{' '}
            <strong>AI-generated, not-yet-reviewed algorithms</strong>; the
            enumeration is mostly human-developed and reviewed (not yet formally
            verified), and aliases are provisional.
          </>
        ),
        points: [
          {
            lead: 'Invariant filters & columns (not yet reviewed):',
            body: (
              <>
                Property filtering and displayed <code>True</code>/
                <code>False</code>/<code>Unknown</code> verdicts rely on
                AI-generated invariant code that has not yet been reviewed and
                should be treated as provisional.
              </>
            ),
          },
          {
            lead: 'Enumeration order & completeness:',
            body: (
              <>
                The enumeration algorithm is mostly human-developed and
                reviewed, though not yet formally verified. Ordering depends on
                total relator length <code>L</code> and syntactic
                standardization, with connected presentations forming the main
                stream.
              </>
            ),
          },
          {
            lead: 'Incomplete class merging:',
            body: (
              <>
                <em>Representatives</em> mode only collapses presentations linked
                by certificates currently in the atlas—separate rows may still
                define isomorphic groups.
              </>
            ),
          },
          {
            lead: 'Provisional aliases & textbook forms:',
            body: (
              <>
                Curated group names, aliases, and textbook presentations are
                provisional and incomplete; a blank alias simply means a class
                has not been named yet.
              </>
            ),
          },
        ],
      };

    case 'stats':
      return {
        label: 'Provisional:',
        summary: (
          <>
            Efficiency lower bounds and property shares depend on{' '}
            <strong>AI-generated, not-yet-reviewed invariant algorithms</strong>
            ; counts also depend on the enumeration ordering.
          </>
        ),
        points: [
          {
            lead: 'Lower bounds & property shares (not yet reviewed):',
            body: (
              <>
                <em>Provably Distinct</em> counts (<code>η_min</code>) and
                property share intervals depend on AI-generated invariant
                calculations and deductions that have not yet been reviewed, so
                they should be treated as provisional.
              </>
            ),
          },
          {
            lead: 'Upper bounds reflect only recorded links:',
            body: (
              <>
                <em>Known Classes</em> (<code>η_max</code>) merges only
                presentations connected by certificates currently stored in the
                atlas, so the true number of distinct groups can be smaller.
              </>
            ),
          },
          {
            lead: 'Ordering dependence:',
            body: (
              <>
                Finitely presented groups have no single canonical ordering;
                empirical frequencies depend on the enumeration algorithm
                (mostly human-developed and reviewed, though not yet formally
                verified) and ordering by total relator length <code>L</code>.
              </>
            ),
          },
          {
            lead: 'Provisional aliases:',
            body: (
              <>
                Group names and labels shown in charts or summaries are
                provisional and incomplete.
              </>
            ),
          },
        ],
      };

    case 'group':
      return {
        label: 'Provisional:',
        summary: (
          <>
            Displayed invariants and deductions come from{' '}
            <strong>AI-generated, not-yet-reviewed algorithms</strong>; unlinked
            presentations elsewhere may still be isomorphic to this group.
          </>
        ),
        points: [
          {
            lead: 'Provisional invariant calculations:',
            body: (
              <>
                Even when labeled <code>ProvenTrue</code> or{' '}
                <code>ProvenFalse</code>, the AI-generated code computing
                invariants and structural deductions has not yet been reviewed,
                so results should be treated as provisional.
              </>
            ),
          },
          {
            lead: 'Incomplete class links:',
            body: (
              <>
                The isomorphism class preview only lists presentations linked by
                certificates currently in the atlas—having no listed peers does
                not rule out other presentations of the same group.
              </>
            ),
          },
          {
            lead: 'Standardization & enumeration index:',
            body: (
              <>
                Presentation standardization and enumeration positions are
                mostly human-developed and reviewed, though not yet formally
                verified.
              </>
            ),
          },
          {
            lead: 'Provisional aliases:',
            body: (
              <>
                Displayed group names, aliases, and textbook presentations are
                provisional and incomplete.
              </>
            ),
          },
        ],
      };

    case 'class':
      return {
        label: 'Provisional:',
        summary: (
          <>
            Shared class invariants come from{' '}
            <strong>AI-generated, not-yet-reviewed algorithms</strong>, and
            class membership reflects only certificates currently recorded in
            the atlas.
          </>
        ),
        points: [
          {
            lead: 'Provisional invariants & class propagation:',
            body: (
              <>
                Shared verdicts combine invariant calculations and structural
                deductions across member presentations using AI-generated code
                that has not yet been reviewed; treat <code>ProvenTrue</code>/
                <code>ProvenFalse</code> results as provisional.
              </>
            ),
          },
          {
            lead: 'Incomplete equivalence class:',
            body: (
              <>
                Only presentations linked by certificates currently in the atlas
                (plus any local browser drafts) appear here; other isomorphic
                presentations may remain unlinked.
              </>
            ),
          },
          {
            lead: 'Representative ordering & aliases:',
            body: (
              <>
                The simplest representative follows the mostly human-developed
                and reviewed (not yet formally verified) standard ordering, and
                any displayed group alias is provisional and incomplete.
              </>
            ),
          },
        ],
      };

    case 'iso':
      return {
        label: 'Provisional:',
        summary: (
          <>
            This atlas is under active development; linked group invariants are{' '}
            <strong>not yet reviewed</strong> and descriptive notes or aliases
            are provisional.
          </>
        ),
        points: [
          {
            lead: 'Provisional invariants on linked entries:',
            body: (
              <>
                Invariants shown on the linked presentation and class pages come
                from AI-generated code that has not yet been reviewed.
              </>
            ),
          },
          {
            lead: 'Provisional notes & aliases:',
            body: (
              <>
                Human-readable certificate notes and curated group aliases are
                provisional and not yet thoroughly reviewed.
              </>
            ),
          },
          {
            lead: 'Local browser drafts:',
            body: (
              <>
                Certificates marked as local drafts are stored only in your
                browser until exported and merged into the atlas data.
              </>
            ),
          },
        ],
      };

    case 'connect':
      return {
        label: 'Local sandbox:',
        summary: (
          <>
            <strong>Public contributions are not supported yet</strong>—saved
            links stay only in your browser, and open-task suggestions rely on{' '}
            <strong>AI-generated, not-yet-reviewed invariants</strong>.
          </>
        ),
        points: [
          {
            lead: 'Public contributions not supported yet:',
            body: (
              <>
                This page currently works only as a local browser sandbox for
                testing isomorphism maps and certificates; nothing saved here is
                submitted to the public atlas until a thorough verification and
                review pipeline is in place.
              </>
            ),
          },
          {
            lead: 'Local-only browser storage:',
            body: (
              <>
                Saving a certificate stores it only in your browser&apos;s{' '}
                <code>localStorage</code> and updates only your local views.
              </>
            ),
          },
          {
            lead: 'Open tasks depend on provisional invariants:',
            body: (
              <>
                Unknown-status pairs are selected where no computed invariant
                separates them yet; because invariant calculations are not yet
                reviewed, the candidate list should be treated as provisional.
              </>
            ),
          },
          {
            lead: 'Standardization status:',
            body: (
              <>
                Input standardization is mostly human-developed and reviewed,
                though not yet formally verified.
              </>
            ),
          },
        ],
      };

    case 'docs':
      return {
        label: 'Work in progress:',
        summary: (
          <>
            This documentation is{' '}
            <strong>AI-generated and not yet thoroughly reviewed</strong>;
            invariant algorithms described here are also not yet reviewed.
          </>
        ),
        points: [
          {
            lead: 'AI-generated documentation in progress:',
            body: (
              <>
                The explanations, decidability summaries, and algorithm notes on
                these pages were AI-generated and have not yet been thoroughly
                reviewed—details may be refined or lag behind the current
                implementation.
              </>
            ),
          },
          {
            lead: 'Implementation review status:',
            body: (
              <>
                The enumeration algorithm is mostly human-developed and reviewed
                (not yet formally verified), whereas the AI-generated invariant
                algorithms documented here are not yet reviewed.
              </>
            ),
          },
          {
            lead: 'Provisional catalog entries:',
            body: (
              <>
                Curated group aliases, textbook forms, and reference tables are
                incomplete and provisional.
              </>
            ),
          },
        ],
      };

    case 'property':
      return {
        label: 'Work in progress:',
        summary: (
          <>
            This property reference is{' '}
            <strong>AI-generated and not yet thoroughly reviewed</strong>, and
            the underlying <strong>invariant calculations are not yet reviewed</strong>.
          </>
        ),
        points: [
          {
            lead: 'Documentation under review:',
            body: (
              <>
                The mathematical definition, decidability notes, and &ldquo;In
                the Atlas&rdquo; summary on this page are AI-generated, in
                progress, and not yet thoroughly reviewed.
              </>
            ),
          },
          {
            lead: 'Provisional invariant calculations:',
            body: (
              <>
                The AI-generated code computing this property in the atlas has
                not yet been reviewed, so reported verdicts should be treated as
                provisional and may differ from the description here.
              </>
            ),
          },
        ],
      };

    case 'algorithm':
      return {
        label: 'Work in progress:',
        summary: (
          <>
            This algorithm reference is{' '}
            <strong>AI-generated and not yet thoroughly reviewed</strong>;
            invariant implementations are <strong>not yet reviewed</strong>,
            while enumeration is mostly human-developed and reviewed.
          </>
        ),
        points: [
          {
            lead: 'Documentation under review:',
            body: (
              <>
                The steps, scope, and complexity notes on this page are
                AI-generated, in progress, and not yet thoroughly reviewed
                against the source code.
              </>
            ),
          },
          {
            lead: 'Implementation review status:',
            body: (
              <>
                The enumeration algorithm is mostly human-developed and reviewed
                (not yet formally verified), whereas AI-generated algorithms
                computing group invariants have not yet been reviewed.
              </>
            ),
          },
        ],
      };
  }
}

export function PageDisclaimer({ page }: { page: AtlasRoute['page'] }) {
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setExpanded(false);
  }, [page]);

  const content = getPageDisclaimer(page);
  if (!content) return null;

  return (
    <div className="site-disclaimer" role="note" aria-label="Page disclaimer">
      <div className="site-disclaimer-inner">
        <div className="site-disclaimer-row">
          <div className="site-disclaimer-summary">
            <strong className="site-disclaimer-label">{content.label}</strong>{' '}
            {content.summary}
          </div>
          <button
            type="button"
            className="site-disclaimer-toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? 'Hide details ▴' : 'Details ▾'}
          </button>
        </div>

        {expanded && (
          <ul className="site-disclaimer-list">
            {content.points.map((pt, idx) => (
              <li key={idx}>
                <strong className="site-disclaimer-point-lead">{pt.lead}</strong>{' '}
                {pt.body}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
