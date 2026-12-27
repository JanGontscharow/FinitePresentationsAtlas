import { useEffect, useMemo, useState } from 'react';
import { IsomorphismForm } from '../components/IsomorphismForm';
import { PresentationDisplay } from '../components/PresentationDisplay';
import { letterToString, wordToDisplay } from '../math/alphabet';
import {
  decodeCanonicalId,
  formatCanonicalPresentation,
} from '../math/canonicalId';
import type {
  CanonicalPresentation,
  GeneratorMap,
  IsomorphismCertificate,
} from '../math/contracts';
import { formatCertificateProofs } from '../math/formatWitness';
import { buildFullInvariantRows } from '../math/invariants';
import type { ComponentView } from '../storage/graphStore';
import { serializeCertificate } from '../storage/staticJsonStore';
import {
  buildBrowseHref,
  buildConnectHref,
  buildGroupHref,
} from '../state/router';
import { useWorkbench } from '../state/workbenchContext';
import { locateInPartition } from '../workers/workerClient';

function formatMap(map: GeneratorMap, wordStyle: 'case' | 'inverse'): string {
  const keys = Object.keys(map)
    .map(Number)
    .sort((a, b) => a - b);
  if (keys.length === 0) return '(empty map)';
  return keys
    .map((g) => `${letterToString(g, true)} ↦ ${wordToDisplay(map[g], wordStyle)}`)
    .join(', ');
}

function WitnessMathInspector({
  cert,
  wordStyle,
}: {
  cert: IsomorphismCertificate;
  wordStyle: 'case' | 'inverse';
}) {
  const [expandedRelators, setExpandedRelators] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);

  const proofs = useMemo(
    () => formatCertificateProofs(cert, wordStyle),
    [cert, wordStyle]
  );

  return (
    <div style={{ marginTop: '0.6rem' }}>
      <div className="flex-between" style={{ marginBottom: '0.45rem' }}>
        <div className="flex-row">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setExpandedRelators((v) => !v)}
          >
            {expandedRelators ? 'Use Relator Labels (rᵢ, sⱼ)' : 'Expand Relator Words'}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(
                  JSON.stringify(serializeCertificate(cert), null, 2)
                );
                setCopiedJson(true);
                setTimeout(() => setCopiedJson(false), 1500);
              } catch {
                // ignore
              }
            }}
          >
            {copiedJson ? 'Copied JSON!' : 'Copy Raw JSON'}
          </button>
        </div>
      </div>

      <div className="witness-list">
        {proofs.map((row, idx) => (
          <div key={idx} className="witness-row">
            <div className="witness-meta">
              {row.kindLabel} · {row.factorCount} conjugate{' '}
              {row.factorCount === 1 ? 'factor' : 'factors'}
            </div>
            <div>
              <strong>{row.lhsExpr}</strong> = {row.targetWord} ={' '}
              {expandedRelators ? row.expandedWitnessExpr : row.witnessExpr}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function GroupEntryPage({ id }: { id: string }) {
  const { store, graphVersion, bumpGraphVersion, wordStyle, recordRecentId } =
    useWorkbench();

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

  return (
    <div>
      <section className="card">
        <div className="flex-between" style={{ alignItems: 'flex-start' }}>
          <div>
            <div className="muted" style={{ fontSize: '0.8rem', marginBottom: 4 }}>
              CANONICAL ATLAS ENTRY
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
                  : `Show ${invariantGroups.unknown.length} unknown invariants`}
              </button>
            )}
          </div>

          {invariantGroups ? (
            <table className="table">
              <thead>
                <tr>
                  <th>Property</th>
                  <th>Status</th>
                  <th>Value / Proof Hint</th>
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
                      <div>{record.value ?? '—'}</div>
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
            <p className="muted">Loading invariants...</p>
          )}
        </section>

        <section className="card">
          <h2 className="card-title">
            Isomorphism Class ({component ? component.memberIds.length : 1})
          </h2>

          {!component || component.memberIds.length <= 1 ? (
            <p className="muted">
              No other presentations linked yet. Use{' '}
              <strong>+ Link Isomorphism</strong> above to prove one.
            </p>
          ) : (
            <div>
              {component.memberIds
                .filter((m) => m !== presentation.id)
                .map((peerId) => {
                  const peer = decodeCanonicalId(peerId);
                  const composed = component.composedMaps.get(peerId);
                  return (
                    <div
                      key={peerId}
                      style={{
                        border: '1px solid var(--border)',
                        borderRadius: 8,
                        padding: '0.75rem',
                        marginBottom: '0.65rem',
                      }}
                    >
                      <div className="flex-between">
                        <a href={buildGroupHref(peerId)} className="math-expr">
                          {formatCanonicalPresentation(peer, wordStyle)}
                        </a>
                        <span className="math-id">{peerId}</span>
                      </div>
                      {composed && (
                        <div
                          style={{
                            marginTop: '0.45rem',
                            fontSize: '0.86rem',
                            fontFamily: 'var(--mono)',
                          }}
                        >
                          <div>Φ: {formatMap(composed.phi, wordStyle)}</div>
                          <div>Ψ: {formatMap(composed.psi, wordStyle)}</div>
                          <div className="muted" style={{ fontSize: '0.78rem', marginTop: 2 }}>
                            {composed.edgePath.length} step
                            {composed.edgePath.length === 1 ? '' : 's'} (
                            {composed.edgePath.map((s) => s.edgeId).join(' → ')})
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          )}
        </section>
      </div>

      {component && component.directEdges.length > 0 && (
        <section className="card">
          <h2 className="card-title">
            Direct Verified Certificates ({component.directEdges.length})
          </h2>
          {component.directEdges.map((edge) => {
            const isLocal = store.isLocalEdge(edge.id);
            const totalFactors =
              edge.witnesses.phiRelatorWitnesses.reduce((s, w) => s + w.length, 0) +
              edge.witnesses.psiRelatorWitnesses.reduce((s, w) => s + w.length, 0) +
              edge.witnesses.psiPhiIdentityWitnesses.reduce((s, w) => s + w.length, 0) +
              edge.witnesses.phiPsiIdentityWitnesses.reduce((s, w) => s + w.length, 0);

            return (
              <div
                key={edge.id}
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  padding: '0.75rem',
                  marginBottom: '0.65rem',
                }}
              >
                <div className="flex-between">
                  <div>
                    <strong>{edge.note ?? edge.id}</strong>{' '}
                    <span className="badge badge-true">{edge.verifiedBy}</span>{' '}
                    {isLocal && <span className="badge badge-info">Local Draft</span>}
                  </div>
                  {isLocal && (
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={async () => {
                        await store.removeLocalEdge(edge.id);
                        bumpGraphVersion();
                      }}
                    >
                      Remove Local Draft
                    </button>
                  )}
                </div>
                <div
                  style={{
                    fontFamily: 'var(--mono)',
                    fontSize: '0.86rem',
                    marginTop: '0.4rem',
                  }}
                >
                  <div>
                    {edge.sourceId} → {edge.targetId}
                  </div>
                  <div>Φ: {formatMap(edge.phi, wordStyle)}</div>
                  <div>Ψ: {formatMap(edge.psi, wordStyle)}</div>
                </div>
                <details style={{ marginTop: '0.5rem' }}>
                  <summary>
                    Show conjugate-product proof ({totalFactors} factors)
                  </summary>
                  <WitnessMathInspector cert={edge} wordStyle={wordStyle} />
                </details>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
