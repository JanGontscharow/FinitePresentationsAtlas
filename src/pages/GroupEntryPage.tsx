import { useEffect, useMemo, useState } from 'react';
import { InvariantsTable } from '../components/InvariantsTable';
import { IsomorphismForm } from '../components/IsomorphismForm';
import { PartitionPictogram } from '../components/PartitionPictogram';
import { PresentationDisplay } from '../components/PresentationDisplay';
import {
  decodeStandardId,
  formatStandardPresentation,
} from '../math/representation/standardId';
import type { StandardPresentation } from '../math/representation/contracts';
import type { ComponentView } from '../storage/graphStore';
import {
  buildBrowseHref,
  buildClassHref,
  buildConnectHref,
  buildGroupHref,
  buildIsoHref,
} from '../state/router';
import { useWorkbench } from '../state/workbenchContext';
import { locateInPartition } from '../workers/workerClient';

const CLASS_PREVIEW_LIMIT = 6;

function getSinglePartition(cp: StandardPresentation): number[] | null {
  if (!cp.isConnected || cp.isTrivial) return null;
  return cp.components[0].partition.flatMap(([len, count]) =>
    Array<number>(count).fill(len)
  );
}

export function GroupEntryPage({ id }: { id: string }) {
  const { store, graphVersion, wordStyle, recordRecentId } = useWorkbench();

  const [parseError, setParseError] = useState<string | null>(null);
  const [presentation, setPresentation] = useState<StandardPresentation | null>(
    null
  );
  const [component, setComponent] = useState<ComponentView | null>(null);
  const [browseIndex, setBrowseIndex] = useState<{
    index: number | null;
    source: string;
  } | null>(null);
  const [showInlineLinker, setShowInlineLinker] = useState(false);

  useEffect(() => {
    try {
      const cp = decodeStandardId(id);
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
        <strong>Invalid Standard Presentation ID:</strong> {parseError ?? id}
        <div style={{ marginTop: '0.5rem' }}>
          <a href="#/" className="btn btn-sm">
            Return to Home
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
  const previewPeers = peers.slice(0, CLASS_PREVIEW_LIMIT);
  const remainingPeers = Math.max(0, peers.length - previewPeers.length);
  const selfLoopCount = directEdgeCounts.get(presentation.id) ?? 0;
  const classRepId = component?.standardRepresentativeId ?? presentation.id;
  const totalClassEdges = component?.componentEdges.length ?? 0;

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
                title={`Browse Rank ${singleComp.rank} partition`}
              >
                <PartitionPictogram
                  partition={singlePartition}
                  cellSize={5.5}
                  gap={1.5}
                  tooltipPrefix={`Rank ${singleComp.rank}`}
                />
                {browseIndex?.index != null && (
                  <span>#{browseIndex.index + 1}</span>
                )}
              </a>
            )}
            <a href={buildClassHref(classRepId)} className="btn">
              Isomorphism Class ({(component?.memberIds.length ?? 1)}) →
            </a>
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
              Full Verify &amp; Link page ↗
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
        <InvariantsTable invariants={component ? component.invariants : null} />

        <section className="card">
          <div className="flex-between" style={{ marginBottom: '0.65rem' }}>
            <div>
              <h2 className="card-title" style={{ margin: 0 }}>
                Isomorphism Class Preview
              </h2>
              <div className="muted" style={{ fontSize: '0.8rem', marginTop: 2 }}>
                {peers.length + 1}{' '}
                {peers.length === 0 ? 'presentation' : 'presentations'} ·{' '}
                {totalClassEdges}{' '}
                {totalClassEdges === 1 ? 'certificate' : 'certificates'}
                {component && classRepId !== presentation.id && (
                  <>
                    {' · rep: '}
                    <span className="math-id">{classRepId}</span>
                  </>
                )}
              </div>
            </div>

            <div className="flex-row">
              {selfLoopCount > 0 && (
                <a
                  href={buildIsoHref(presentation.id, presentation.id)}
                  className="btn btn-sm"
                >
                  Aut ({selfLoopCount})
                </a>
              )}
              <a href={buildClassHref(classRepId)} className="btn btn-sm btn-primary">
                Open Class Page →
              </a>
            </div>
          </div>

          {peers.length === 0 ? (
            <div className="class-preview-empty">
              <p className="muted" style={{ margin: '0 0 0.5rem' }}>
                No other presentations are linked to this isomorphism class yet.
              </p>
              <a href={buildClassHref(classRepId)} className="btn btn-sm">
                View Isomorphism Class Page →
              </a>
            </div>
          ) : (
            <div>
              <div className="muted" style={{ fontSize: '0.82rem', marginBottom: '0.5rem' }}>
                Isomorphic to:
              </div>
              {previewPeers.map((peerId) => {
                const peer = decodeStandardId(peerId);
                const peerPart = getSinglePartition(peer);
                const directCount = directEdgeCounts.get(peerId) ?? 0;
                const composed = component?.composedMaps.get(peerId);
                const isoLabel =
                  directCount > 0
                    ? directCount === 1
                      ? 'Proof →'
                      : `${directCount} proofs →`
                    : composed
                      ? `${composed.edgePath.length}-step →`
                      : 'Proof →';

                return (
                  <div key={peerId} className="class-preview-row">
                    <div>
                      <div className="flex-row" style={{ gap: '0.45rem' }}>
                        <a href={buildGroupHref(peerId)} className="math-expr">
                          {formatStandardPresentation(peer, wordStyle)}
                        </a>
                        {peerId === classRepId && (
                          <span className="muted" style={{ fontSize: '0.78rem' }}>
                            (representative)
                          </span>
                        )}
                      </div>
                      <div
                        className="flex-row muted"
                        style={{ fontSize: '0.76rem', gap: '0.45rem', marginTop: 2 }}
                      >
                        <span className="math-id">{peerId}</span>
                        {peerPart && (
                          <PartitionPictogram
                            partition={peerPart}
                            cellSize={5}
                            gap={1.4}
                          />
                        )}
                      </div>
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

              {remainingPeers > 0 && (
                <a
                  href={buildClassHref(classRepId)}
                  className="class-preview-more"
                >
                  +{remainingPeers} more isomorphic{' '}
                  {remainingPeers === 1 ? 'presentation' : 'presentations'} — open full
                  Isomorphism Class &amp; graph →
                </a>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
