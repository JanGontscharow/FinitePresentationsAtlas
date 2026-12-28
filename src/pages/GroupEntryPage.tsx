import { useEffect, useMemo, useState } from 'react';
import { IsomorphismForm } from '../components/IsomorphismForm';
import { PresentationDisplay } from '../components/PresentationDisplay';
import {
  decodeCanonicalId,
  formatCanonicalPresentation,
} from '../math/canonicalId';
import type { CanonicalPresentation } from '../math/contracts';
import { buildFullInvariantRows } from '../math/invariants';
import type { ComponentView } from '../storage/graphStore';
import {
  buildBrowseHref,
  buildConnectHref,
  buildGroupHref,
  buildIsoHref,
} from '../state/router';
import { useWorkbench } from '../state/workbenchContext';
import { locateInPartition } from '../workers/workerClient';

export function GroupEntryPage({ id }: { id: string }) {
  const { store, graphVersion, wordStyle, recordRecentId } = useWorkbench();

  const [parseError, setParseError] = useState<string | null>(null);
  const [presentation, setPresentation] = useState<CanonicalPresentation | null>(
    null
  );
  const [component, setComponent] = useState<ComponentView | null>(null);
  const [browseIndex, setBrowseIndex] = useState<{
    index: number | null;
    source: string;
  } | null>(null);
  const [showInlineLinker, setShowInlineLinker] = useState(false);
  const [showUnknownInvariants, setShowUnknownInvariants] = useState(false);

  useEffect(() => {
    try {
      const cp = decodeCanonicalId(id);
      setPresentation(cp);
      setParseError(null);
      recordRecentId(cp.id);
    } catch (err) {
      setPresentation(null);
      setParseError(err instanceof Error ? err.message : String(err));
    }
  }, [id, recordRecentId]);

  useEffect(() => {
    if (!presentation) return;
    let active = true;
    store.getComponent(presentation.id).then((view) => {
      if (active) setComponent(view);
    });
    return () => {
      active = false;
    };
  }, [presentation?.id, store, graphVersion]);

  useEffect(() => {
    if (!presentation || !presentation.isConnected || presentation.isTrivial) {
      setBrowseIndex(null);
      return;
    }
    const comp = presentation.components[0];
    const part = comp.partition.flatMap(([len, count]) =>
      Array<number>(count).fill(len)
    );
    let active = true;
    locateInPartition({ maxgen: comp.rank, partition: part }, presentation.id).then(
      (loc) => {
        if (active) setBrowseIndex(loc);
      }
    );
    return () => {
      active = false;
    };
  }, [presentation?.id]);

  const invariantGroups = useMemo(
    () => (component ? buildFullInvariantRows(component.invariants) : null),
    [component]
  );

  // Count direct verified certificates between this presentation and each peer (and self-loops)
  const directEdgeCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (!presentation || !component) return counts;
    for (const edge of component.directEdges) {
      const peer =
        edge.sourceId === presentation.id ? edge.targetId : edge.sourceId;
      counts.set(peer, (counts.get(peer) ?? 0) + 1);
    }
    return counts;
  }, [presentation?.id, component]);

  if (parseError || !presentation) {
    return (
      <div className="alert alert-error">
        <strong>Invalid Canonical Presentation ID:</strong> {parseError ?? id}
        <div style={{ marginTop: '0.5rem' }}>
          <a href="#/" className="btn btn-sm">
            Return to Workbench
          </a>
        </div>
      </div>
    );
  }

  const singleComp =
    presentation.isConnected && !presentation.isTrivial
      ? presentation.components[0]
      : null;
  const singlePartition = singleComp
    ? singleComp.partition.flatMap(([len, count]) => Array<number>(count).fill(len))
    : [];

  const peers = component
    ? component.memberIds.filter((m) => m !== presentation.id)
    : [];
  const selfLoopCount = directEdgeCounts.get(presentation.id) ?? 0;

  return (
    <div>
      <section className="card">
        <div className="flex-between" style={{ alignItems: 'flex-start' }}>
          <div>
            <div className="muted" style={{ fontSize: '0.8rem', marginBottom: 4 }}>
              PRESENTATION ENTRY
            </div>
            <PresentationDisplay presentation={presentation} />
          </div>

          <div className="flex-row">
            {singleComp && (
              <a
                href={buildBrowseHref(singleComp.rank, singlePartition, {
                  locate: presentation.id,
                })}
                className="btn"
              >
                {browseIndex?.index != null
                  ? `Partition (#${browseIndex.index + 1})`
                  : 'View Partition'}
              </a>
            )}
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setShowInlineLinker((v) => !v)}
            >
              {showInlineLinker ? 'Hide Linker' : '+ Link Isomorphism'}
            </button>
          </div>
        </div>
      </section>

      {showInlineLinker && (
        <section className="card" style={{ borderColor: 'var(--accent)' }}>
          <div className="flex-between" style={{ marginBottom: '0.75rem' }}>
            <h2 className="card-title" style={{ margin: 0 }}>
              Link to {presentation.id}
            </h2>
            <a href={buildConnectHref(presentation.id)} className="muted">
              Full Connect page ↗
            </a>
          </div>
          <IsomorphismForm
            initialSourceId={presentation.id}
            lockSource
            onSaved={() => {
              setShowInlineLinker(false);
            }}
          />
        </section>
      )}

      <div className="grid-2">
        <section className="card">
          <div className="flex-between" style={{ marginBottom: '0.65rem' }}>
            <h2 className="card-title" style={{ margin: 0 }}>
              Invariants
            </h2>
            {invariantGroups && invariantGroups.unknown.length > 0 && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setShowUnknownInvariants((v) => !v)}
              >
                {showUnknownInvariants
                  ? `Hide ${invariantGroups.unknown.length} unknown`
                  : `Show ${invariantGroups.unknown.length} unknown`}
              </button>
            )}
          </div>

          {invariantGroups ? (
            <table className="table">
              <thead>
                <tr>
                  <th>Property</th>
                  <th>Status</th>
                  <th>Value</th>
                </tr>
              </thead>
              <tbody>
                {invariantGroups.known.map(({ catalog, record }) => (
                  <tr key={record.property}>
                    <td style={{ fontWeight: 600 }}>{catalog.label}</td>
                    <td>
                      <span
                        className={`badge ${
                          record.status === 'ProvenTrue'
                            ? 'badge-true'
                            : 'badge-false'
                        }`}
                      >
                        {record.status}
                      </span>
                    </td>
                    <td>
                      {record.value && record.value.length > 140 ? (
                        <details className="invariant-details">
                          <summary>
                            <span className="invariant-value">
                              {record.value.slice(0, 96)}…
                            </span>
                          </summary>
                          <div className="invariant-value invariant-value-full">
                            {record.value}
                          </div>
                        </details>
                      ) : (
                        <div className="invariant-value">{record.value ?? '—'}</div>
                      )}
                      {record.proofMethod && (
                        <div className="muted" style={{ fontSize: '0.76rem' }}>
                          {record.proofMethod}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}

                {showUnknownInvariants &&
                  invariantGroups.unknown.map(({ catalog, record }) => (
                    <tr key={record.property} style={{ opacity: 0.88 }}>
                      <td style={{ fontWeight: 550 }}>{catalog.label}</td>
                      <td>
                        <span className="badge">Unknown</span>
                      </td>
                      <td>
                        <div className="muted" style={{ fontSize: '0.82rem' }}>
                          <span className="badge" style={{ marginRight: 6, fontSize: '0.7rem' }}>
                            {catalog.decidability}
                          </span>
                          {catalog.hint || 'Open for proof submission.'}
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          ) : (
            <p className="muted">Loading invariants…</p>
          )}
        </section>

        <section className="card">
          <div className="flex-between" style={{ marginBottom: '0.75rem' }}>
            <h2 className="card-title" style={{ margin: 0 }}>
              Isomorphic Presentations ({peers.length})
            </h2>
            {selfLoopCount > 0 && (
              <a
                href={buildIsoHref(presentation.id, presentation.id)}
                className="btn btn-sm"
              >
                Automorphisms ({selfLoopCount}) →
              </a>
            )}
          </div>

          {peers.length === 0 ? (
            <p className="muted">
              No other presentations linked yet.
            </p>
          ) : (
            <div>
              {peers.map((peerId) => {
                const peer = decodeCanonicalId(peerId);
                const directCount = directEdgeCounts.get(peerId) ?? 0;
                const composed = component?.composedMaps.get(peerId);
                const isoLabel =
                  directCount > 0
                    ? directCount === 1
                      ? 'Isomorphism →'
                      : `${directCount} certificates →`
                    : composed
                      ? `${composed.edgePath.length}-step proof →`
                      : 'Isomorphism →';

                return (
                  <div
                    key={peerId}
                    className="flex-between"
                    style={{
                      border: '1px solid var(--border)',
                      borderRadius: 8,
                      padding: '0.65rem 0.8rem',
                      marginBottom: '0.55rem',
                    }}
                  >
                    <div className="flex-row" style={{ gap: '0.5rem' }}>
                      <a href={buildGroupHref(peerId)} className="math-expr">
                        {formatCanonicalPresentation(peer, wordStyle)}
                      </a>
                      <span className="math-id">{peerId}</span>
                    </div>
                    <a
                      href={buildIsoHref(presentation.id, peerId)}
                      className="btn btn-sm"
                    >
                      {isoLabel}
                    </a>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
