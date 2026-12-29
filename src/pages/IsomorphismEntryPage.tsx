import { useEffect, useMemo, useState } from 'react';
import { letterToString, wordToDisplay } from '../math/representation/alphabet';
import {
  decodeStandardId,
  formatStandardPresentation,
} from '../math/representation/standardId';
import type {
  GeneratorMap,
  IsomorphismCertificate,
  StandardPresentation,
} from '../math/representation/contracts';
import {
  formatProofMethodLabel,
  getAlgorithmDoc,
} from '../data/knowledgeCatalog';
import { formatCertificateProofGroups } from '../math/isomorphism/formatWitness';
import type { ComponentView } from '../storage/graphStore';
import { serializeCertificate } from '../storage/staticJsonStore';
import {
  buildAlgorithmHref,
  buildClassHref,
  buildConnectHref,
  buildGroupHref,
  buildIsoHref,
} from '../state/router';
import { useWorkbench } from '../state/workbenchContext';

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

  const proofGroups = useMemo(
    () => formatCertificateProofGroups(cert, wordStyle),
    [cert, wordStyle]
  );

  return (
    <div style={{ marginTop: '0.6rem' }}>
      <div className="flex-between" style={{ marginBottom: '0.55rem' }}>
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

      <div className="witness-groups">
        {proofGroups.map((group) => {
          const countLabel = `${group.rows.length} ${group.itemUnit}${group.rows.length === 1 ? '' : 's'}`;
          return (
            <div key={group.kind} className="witness-group">
              <div className="witness-group-header">
                <div>
                  <strong>{group.title}</strong>
                  <div className="muted" style={{ fontSize: '0.78rem' }}>
                    {group.subtitle}
                  </div>
                </div>
                <span className="muted" style={{ fontSize: '0.82rem' }}>
                  {countLabel}
                </span>
              </div>

              {group.rows.length === 0 ? (
                <div className="muted" style={{ fontSize: '0.82rem', padding: '0.35rem 0.1rem' }}>
                  No {group.itemUnit}s to check — vacuously satisfied.
                </div>
              ) : (
                <div className="witness-list">
                  {group.rows.map((row, idx) => (
                    <div key={idx} className="witness-row">
                      <div className="witness-meta">
                        <strong>
                          {row.group === 'phi_relators' || row.group === 'psi_relators'
                            ? `${row.testedLabel} = ${row.testedExpr}`
                            : row.testedLabel}
                        </strong>
                        {' · '}
                        {row.factorCount} conjugate{' '}
                        {row.factorCount === 1 ? 'factor' : 'factors'}
                      </div>
                      <div>
                        <strong>{row.inlineLhsExpr}</strong> = {row.targetWord} ={' '}
                        {expandedRelators ? row.expandedWitnessExpr : row.witnessExpr}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface IsomorphismEntryPageProps {
  sourceId: string;
  targetId: string;
}

export function IsomorphismEntryPage({
  sourceId,
  targetId,
}: IsomorphismEntryPageProps) {
  const { store, storeReady, graphVersion, bumpGraphVersion, wordStyle } = useWorkbench();

  const [parseError, setParseError] = useState<string | null>(null);
  const [source, setSource] = useState<StandardPresentation | null>(null);
  const [target, setTarget] = useState<StandardPresentation | null>(null);
  const [sourceComponent, setSourceComponent] = useState<ComponentView | null>(
    null
  );

  useEffect(() => {
    try {
      const src = decodeStandardId(sourceId);
      const tgt = decodeStandardId(targetId);
      setSource(src);
      setTarget(tgt);
      setParseError(null);
    } catch (err) {
      setSource(null);
      setTarget(null);
      setParseError(err instanceof Error ? err.message : String(err));
    }
  }, [sourceId, targetId]);

  useEffect(() => {
    if (!source) return;
    let active = true;
    store.getComponent(source.id).then((view) => {
      if (active) setSourceComponent(view);
    });
    return () => {
      active = false;
    };
  }, [source?.id, store, graphVersion]);

  const directEdges = useMemo(() => {
    if (!source || !target) return [];
    const all = store.listAllEdges();
    if (source.id === target.id) {
      return all.filter(
        (e) => e.sourceId === source.id && e.targetId === target.id
      );
    }
    return all.filter(
      (e) =>
        (e.sourceId === source.id && e.targetId === target.id) ||
        (e.sourceId === target.id && e.targetId === source.id)
    );
  }, [source?.id, target?.id, store, storeReady, graphVersion]);

  const composedPath = useMemo(() => {
    if (!sourceComponent || !target || !source || source.id === target.id) {
      return null;
    }
    return sourceComponent.composedMaps.get(target.id) ?? null;
  }, [sourceComponent, source?.id, target?.id]);

  const hasAnyIsomorphism = directEdges.length > 0 || composedPath !== null;

  const notes = useMemo(() => {
    const unique = new Set<string>();
    for (const e of directEdges) {
      if (e.note && e.note.trim()) unique.add(e.note.trim());
    }
    return Array.from(unique);
  }, [directEdges]);

  if (parseError || !source || !target) {
    return (
      <div className="alert alert-error">
        <strong>Invalid Isomorphism Entry:</strong> {parseError ?? `${sourceId} ≅ ${targetId}`}
        <div style={{ marginTop: '0.5rem' }}>
          <a href="#/" className="btn btn-sm">
            Return to Workbench
          </a>
        </div>
      </div>
    );
  }

  return (
    <div>
      <section className="card">
        <div className="flex-between" style={{ alignItems: 'flex-start' }}>
          <div>
            <div className="muted" style={{ fontSize: '0.8rem', marginBottom: 6 }}>
              ISOMORPHISM ENTRY
            </div>
            <div className="iso-pair" style={{ fontSize: '1.15rem', gap: '0.5rem' }}>
              <a
                href={buildGroupHref(source.id)}
                className="math-expr"
                style={{ fontSize: '1.1rem' }}
              >
                {formatStandardPresentation(source, wordStyle)}
              </a>
              <span className="iso-symbol" style={{ fontSize: '1.2rem' }}>
                ≅
              </span>
              <a
                href={buildGroupHref(target.id)}
                className="math-expr"
                style={{ fontSize: '1.1rem' }}
              >
                {formatStandardPresentation(target, wordStyle)}
              </a>
            </div>
            <div className="muted" style={{ marginTop: '0.4rem', fontSize: '0.84rem' }}>
              <a href={buildGroupHref(source.id)} className="math-id">
                {source.id}
              </a>{' '}
              ≅{' '}
              <a href={buildGroupHref(target.id)} className="math-id">
                {target.id}
              </a>
            </div>
          </div>

          <div className="flex-row">
            {hasAnyIsomorphism && sourceComponent && (
              <a
                href={buildClassHref(sourceComponent.standardRepresentativeId)}
                className="btn btn-sm"
              >
                Isomorphism Class ({sourceComponent.memberIds.length}) →
              </a>
            )}
            {source.id !== target.id && (
              <a
                href={buildIsoHref(target.id, source.id)}
                className="btn btn-sm"
                title="Swap source and target direction"
              >
                Swap ⇄
              </a>
            )}
            <a
              href={buildConnectHref(source.id, target.id)}
              className="btn btn-primary btn-sm"
            >
              + Add Certificate
            </a>
          </div>
        </div>

        {notes.length > 0 && (
          <div style={{ marginTop: '0.85rem', paddingTop: '0.75rem', borderTop: '1px solid var(--border)' }}>
            {notes.map((note, idx) => (
              <div key={idx} style={{ fontWeight: 550 }}>
                {note}
              </div>
            ))}
          </div>
        )}
      </section>

      {!hasAnyIsomorphism && (
        <div className="alert alert-info">
          No verified isomorphism between{' '}
          <a href={buildGroupHref(source.id)} className="math-id">
            {source.id}
          </a>{' '}
          and{' '}
          <a href={buildGroupHref(target.id)} className="math-id">
            {target.id}
          </a>{' '}
          is recorded yet.{' '}
          <a href={buildConnectHref(source.id, target.id)}>
            Submit a certificate →
          </a>
        </div>
      )}

      {directEdges.length > 0 && (
        <section className="card">
          <h2 className="card-title">
            Verified Certificates ({directEdges.length})
          </h2>

          {directEdges.map((edge) => {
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
                  padding: '0.85rem',
                  marginBottom: '0.75rem',
                }}
              >
                <div className="flex-between">
                  <div className="flex-row" style={{ gap: '0.45rem' }}>
                    <strong>{edge.note ?? edge.id}</strong>
                    <span className="muted" style={{ fontSize: '0.84rem' }}>
                      ·{' '}
                      {(() => {
                        const algoDoc = getAlgorithmDoc(edge.verifiedBy);
                        return algoDoc ? (
                          <a
                            href={buildAlgorithmHref(algoDoc.id)}
                            className="algo-inline-link"
                            title={`Algorithm: ${algoDoc.name} (${edge.verifiedBy})`}
                          >
                            {formatProofMethodLabel(edge.verifiedBy)}
                          </a>
                        ) : (
                          edge.verifiedBy
                        );
                      })()}
                      {isLocal ? ' · local draft' : ''}
                    </span>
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
                      Remove Draft
                    </button>
                  )}
                </div>

                <div
                  style={{
                    fontFamily: 'var(--mono)',
                    fontSize: '0.88rem',
                    marginTop: '0.5rem',
                  }}
                >
                  <div className="muted" style={{ fontSize: '0.8rem', marginBottom: 4 }}>
                    <a href={buildGroupHref(edge.sourceId)}>{edge.sourceId}</a> →{' '}
                    <a href={buildGroupHref(edge.targetId)}>{edge.targetId}</a>
                  </div>
                  <div>Φ: {formatMap(edge.phi, wordStyle)}</div>
                  <div>Ψ: {formatMap(edge.psi, wordStyle)}</div>
                </div>

                <details open={directEdges.length === 1} style={{ marginTop: '0.6rem' }}>
                  <summary>
                    Conjugate-product proof ({totalFactors}{' '}
                    {totalFactors === 1 ? 'factor' : 'factors'})
                  </summary>
                  <WitnessMathInspector cert={edge} wordStyle={wordStyle} />
                </details>
              </div>
            );
          })}
        </section>
      )}

      {composedPath && (directEdges.length === 0 || composedPath.edgePath.length > 1) && (
        <section className="card">
          <div className="flex-between" style={{ marginBottom: '0.65rem' }}>
            <h2 className="card-title" style={{ margin: 0 }}>
              Composed Isomorphism ({composedPath.edgePath.length} steps)
            </h2>
            <span className="muted" style={{ fontSize: '0.82rem' }}>
              Transitive
            </span>
          </div>

          <div
            style={{
              fontFamily: 'var(--mono)',
              fontSize: '0.88rem',
              marginBottom: '0.75rem',
            }}
          >
            <div>
              Φ ({source.id} → {target.id}): {formatMap(composedPath.phi, wordStyle)}
            </div>
            <div>
              Ψ ({target.id} → {source.id}): {formatMap(composedPath.psi, wordStyle)}
            </div>
          </div>

          <div className="muted" style={{ fontSize: '0.84rem', marginBottom: '0.35rem' }}>
            Proof chain:
          </div>
          <div className="witness-list" style={{ marginTop: 0 }}>
            {composedPath.edgePath.map((step, idx) => (
              <div key={`${step.edgeId}-${idx}`} className="witness-row">
                <div className="flex-between">
                  <span>
                    Step {idx + 1}:{' '}
                    <a href={buildGroupHref(step.fromId)}>{step.fromId}</a> →{' '}
                    <a href={buildGroupHref(step.toId)}>{step.toId}</a>
                  </span>
                  <a
                    href={buildIsoHref(step.fromId, step.toId)}
                    className="btn btn-sm"
                  >
                    Certificate ({step.edgeId}) →
                  </a>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
