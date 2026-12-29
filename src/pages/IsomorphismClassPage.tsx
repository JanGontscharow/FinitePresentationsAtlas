import { useEffect, useMemo, useState } from 'react';
import { InvariantsTable } from '../components/InvariantsTable';
import { PartitionPictogram } from '../components/PartitionPictogram';
import { PresentationDisplay } from '../components/PresentationDisplay';
import {
  formatProofMethodLabel,
  getAlgorithmDoc,
} from '../data/knowledgeCatalog';
import type {
  IsomorphismCertificate,
  StandardPresentation,
} from '../math/representation/contracts';
import {
  decodeStandardId,
  formatStandardPresentation,
} from '../math/representation/standardId';
import type { ComponentView } from '../storage/graphStore';
import {
  buildAlgorithmHref,
  buildConnectHref,
  buildGroupHref,
  buildIsoHref,
  navigateTo,
} from '../state/router';
import { useWorkbench } from '../state/workbenchContext';

function getPresentationPartition(cp: StandardPresentation): number[] {
  if (!cp.isConnected || cp.isTrivial) return [];
  return cp.components[0].partition.flatMap(([len, count]) =>
    Array<number>(count).fill(len)
  );
}

interface ClassGraphProps {
  memberIds: readonly string[];
  representativeId: string;
  edges: readonly IsomorphismCertificate[];
  wordStyle: 'case' | 'inverse';
}

function IsomorphismClassGraph({
  memberIds,
  representativeId,
  edges,
  wordStyle,
}: ClassGraphProps) {
  const [hoveredNode, setHoveredNode] = useState<string | null>(null);
  const [hoveredEdgeKey, setHoveredEdgeKey] = useState<string | null>(null);

  // Deduplicate undirected pairs for clean visual edges (keeping count & first note)
  const visualEdges = useMemo(() => {
    const byPair = new Map<
      string,
      {
        sourceId: string;
        targetId: string;
        count: number;
        sampleNote?: string;
        isSelfLoop: boolean;
      }
    >();
    for (const e of edges) {
      const a = e.sourceId <= e.targetId ? e.sourceId : e.targetId;
      const b = e.sourceId <= e.targetId ? e.targetId : e.sourceId;
      const key = `${a}||${b}`;
      const existing = byPair.get(key);
      if (existing) {
        existing.count++;
      } else {
        byPair.set(key, {
          sourceId: e.sourceId,
          targetId: e.targetId,
          count: 1,
          sampleNote: e.note,
          isSelfLoop: e.sourceId === e.targetId,
        });
      }
    }
    return Array.from(byPair.entries()).map(([key, val]) => ({ key, ...val }));
  }, [edges]);

  // Limit graph nodes to keep SVG crisp (always include representative first)
  const MAX_GRAPH_NODES = 28;
  const shownIds = useMemo(() => {
    if (memberIds.length <= MAX_GRAPH_NODES) return memberIds;
    const rest = memberIds.filter((id) => id !== representativeId);
    return [representativeId, ...rest.slice(0, MAX_GRAPH_NODES - 1)];
  }, [memberIds, representativeId]);

  const shownSet = useMemo(() => new Set(shownIds), [shownIds]);

  const width = 640;
  const height = shownIds.length > 10 ? 340 : 270;
  const cx = width / 2;
  const cy = height / 2;
  const rx = shownIds.length <= 2 ? 135 : Math.min(235, width * 0.37);
  const ry = shownIds.length <= 2 ? 0 : Math.min(120, height * 0.36);

  const positions = useMemo(() => {
    const map = new Map<string, { x: number; y: number; angle: number }>();
    const n = shownIds.length;
    if (n === 1) {
      map.set(shownIds[0], { x: cx, y: cy, angle: 0 });
      return map;
    }
    if (n === 2) {
      map.set(shownIds[0], { x: cx - rx, y: cy, angle: Math.PI });
      map.set(shownIds[1], { x: cx + rx, y: cy, angle: 0 });
      return map;
    }
    // Put representative at center if > 4 nodes, else distribute evenly on ellipse
    const hubMode = n >= 6;
    if (hubMode) {
      map.set(representativeId, { x: cx, y: cy, angle: 0 });
      const ring = shownIds.filter((id) => id !== representativeId);
      ring.forEach((id, idx) => {
        const angle = -Math.PI / 2 + (2 * Math.PI * idx) / ring.length;
        map.set(id, {
          x: cx + rx * Math.cos(angle),
          y: cy + ry * Math.sin(angle),
          angle,
        });
      });
    } else {
      shownIds.forEach((id, idx) => {
        const angle = -Math.PI / 2 + (2 * Math.PI * idx) / n;
        map.set(id, {
          x: cx + rx * Math.cos(angle),
          y: cy + ry * Math.sin(angle),
          angle,
        });
      });
    }
    return map;
  }, [shownIds, representativeId, cx, cy, rx, ry]);

  const decodedLabels = useMemo(() => {
    const map = new Map<string, string>();
    for (const id of shownIds) {
      try {
        map.set(id, formatStandardPresentation(decodeStandardId(id), wordStyle));
      } catch {
        map.set(id, id);
      }
    }
    return map;
  }, [shownIds, wordStyle]);

  const hoveredEdge = visualEdges.find((e) => e.key === hoveredEdgeKey) ?? null;

  return (
    <div className="class-graph-wrap">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="class-graph-svg"
        role="img"
        aria-label="Isomorphism certificate graph"
      >
        {/* Edges */}
        {visualEdges.map((edge) => {
          if (!shownSet.has(edge.sourceId) || !shownSet.has(edge.targetId)) {
            return null;
          }
          const p1 = positions.get(edge.sourceId)!;
          const p2 = positions.get(edge.targetId)!;
          const isHighlighted =
            hoveredEdgeKey === edge.key ||
            hoveredNode === edge.sourceId ||
            hoveredNode === edge.targetId;

          if (edge.isSelfLoop) {
            return (
              <g
                key={edge.key}
                className="class-graph-edge"
                onMouseEnter={() => setHoveredEdgeKey(edge.key)}
                onMouseLeave={() => setHoveredEdgeKey(null)}
                onClick={() => navigateTo(buildIsoHref(edge.sourceId, edge.targetId))}
              >
                <circle
                  cx={p1.x}
                  cy={p1.y - 24}
                  r={16}
                  fill="none"
                  stroke={isHighlighted ? 'var(--accent)' : '#94a3b8'}
                  strokeWidth={isHighlighted ? 2.6 : 1.7}
                  strokeDasharray="4 2"
                />
              </g>
            );
          }

          const mx = (p1.x + p2.x) / 2;
          const my = (p1.y + p2.y) / 2;
          return (
            <g
              key={edge.key}
              className="class-graph-edge"
              onMouseEnter={() => setHoveredEdgeKey(edge.key)}
              onMouseLeave={() => setHoveredEdgeKey(null)}
              onClick={() => navigateTo(buildIsoHref(edge.sourceId, edge.targetId))}
            >
              <line
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke="transparent"
                strokeWidth={12}
              />
              <line
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke={isHighlighted ? 'var(--accent)' : '#94a3b8'}
                strokeWidth={isHighlighted ? 2.6 : 1.6}
                strokeOpacity={isHighlighted ? 1 : 0.7}
              />
              {edge.count > 1 && (
                <g transform={`translate(${mx}, ${my})`}>
                  <circle r={9} fill="#fff" stroke="var(--accent)" strokeWidth={1.3} />
                  <text
                    textAnchor="middle"
                    dy="0.33em"
                    fontSize={9}
                    fontWeight={700}
                    fill="var(--accent)"
                  >
                    {edge.count}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* Nodes */}
        {shownIds.map((id) => {
          const pos = positions.get(id)!;
          const isRep = id === representativeId;
          const isHovered = hoveredNode === id;
          const radius = isRep ? 12 : 9;
          const shortId = id.length > 14 ? `${id.slice(0, 13)}…` : id;

          return (
            <g
              key={id}
              className="class-graph-node"
              transform={`translate(${pos.x}, ${pos.y})`}
              onMouseEnter={() => setHoveredNode(id)}
              onMouseLeave={() => setHoveredNode(null)}
              onClick={() => navigateTo(buildGroupHref(id))}
            >
              <circle
                r={isHovered ? radius + 2.5 : radius}
                fill={isRep ? 'var(--accent)' : '#ffffff'}
                stroke={isRep ? 'var(--accent-hover)' : 'var(--accent)'}
                strokeWidth={isRep ? 2.5 : 2}
              />
              <text
                y={radius + 13}
                textAnchor="middle"
                fontSize={10}
                fontFamily="var(--mono)"
                fontWeight={isRep || isHovered ? 700 : 500}
                fill="var(--text)"
              >
                {shortId}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="class-graph-caption muted">
        {hoveredNode ? (
          <span>
            Presentation <strong>{hoveredNode}</strong>:{' '}
            <span className="math-expr" style={{ fontSize: '0.84rem' }}>
              {decodedLabels.get(hoveredNode)}
            </span>{' '}
            (click node to open entry)
          </span>
        ) : hoveredEdge ? (
          <span>
            Isomorphism <strong>{hoveredEdge.sourceId} ≅ {hoveredEdge.targetId}</strong>
            {hoveredEdge.count > 1 ? ` (${hoveredEdge.count} certificates)` : ''}
            {hoveredEdge.sampleNote ? ` — ${hoveredEdge.sampleNote}` : ''} (click edge to inspect proof)
          </span>
        ) : (
          <span>
            Click any node to view its presentation entry, or click any edge to inspect the verified isomorphism proof.
            {memberIds.length > MAX_GRAPH_NODES &&
              ` Showing ${MAX_GRAPH_NODES} of ${memberIds.length} presentations.`}
          </span>
        )}
      </div>
    </div>
  );
}

export function IsomorphismClassPage({ id }: { id: string }) {
  const { store, graphVersion, wordStyle } = useWorkbench();

  const [parseError, setParseError] = useState<string | null>(null);
  const [requested, setRequested] = useState<StandardPresentation | null>(null);
  const [component, setComponent] = useState<ComponentView | null>(null);

  useEffect(() => {
    try {
      const cp = decodeStandardId(id);
      setRequested(cp);
      setParseError(null);
    } catch (err) {
      setRequested(null);
      setParseError(err instanceof Error ? err.message : String(err));
    }
  }, [id]);

  useEffect(() => {
    if (!requested) return;
    let active = true;
    store.getComponent(requested.id).then((view) => {
      if (active) setComponent(view);
    });
    return () => {
      active = false;
    };
  }, [requested?.id, store, graphVersion]);

  const representative = useMemo(() => {
    if (!component) return requested;
    try {
      return decodeStandardId(component.standardRepresentativeId);
    } catch {
      return requested;
    }
  }, [component, requested]);

  const members = useMemo(() => {
    if (!component) return [];
    return component.memberIds.map((mid) => ({
      id: mid,
      presentation: decodeStandardId(mid),
    }));
  }, [component]);

  const edgeCountsByMember = useMemo(() => {
    const map = new Map<string, number>();
    if (!component) return map;
    for (const e of component.componentEdges) {
      map.set(e.sourceId, (map.get(e.sourceId) ?? 0) + 1);
      if (e.targetId !== e.sourceId) {
        map.set(e.targetId, (map.get(e.targetId) ?? 0) + 1);
      }
    }
    return map;
  }, [component]);

  if (parseError || !requested) {
    return (
      <div className="alert alert-error">
        <strong>Invalid Isomorphism Class ID:</strong> {parseError ?? id}
        <div style={{ marginTop: '0.5rem' }}>
          <a href="#/" className="btn btn-sm">
            Return to Workbench
          </a>
        </div>
      </div>
    );
  }

  const rep = representative ?? requested;
  const edges = component?.componentEdges ?? [];

  return (
    <div>
      <section className="card">
        <div className="flex-between" style={{ alignItems: 'flex-start', gap: '1rem' }}>
          <div>
            <div className="muted" style={{ fontSize: '0.8rem', marginBottom: 4 }}>
              ISOMORPHISM CLASS · SIMPLEST REPRESENTATIVE
            </div>
            <PresentationDisplay presentation={rep} />
            <div className="muted" style={{ marginTop: '0.45rem', fontSize: '0.86rem' }}>
              {members.length || 1}{' '}
              {(members.length || 1) === 1 ? 'presentation' : 'presentations'} ·{' '}
              {edges.length}{' '}
              {edges.length === 1 ? 'verified certificate' : 'verified certificates'}
            </div>
          </div>

          <div className="flex-row">
            <a href={buildGroupHref(rep.id)} className="btn">
              Representative Entry →
            </a>
            <a href={buildConnectHref(rep.id)} className="btn btn-primary">
              + Link Presentation
            </a>
          </div>
        </div>
      </section>

      {component && (component.memberIds.length > 1 || edges.length > 0) && (
        <section className="card">
          <h2 className="card-title">Isomorphism Network</h2>
          <IsomorphismClassGraph
            memberIds={component.memberIds}
            representativeId={component.standardRepresentativeId}
            edges={edges}
            wordStyle={wordStyle}
          />
        </section>
      )}

      <div className="grid-2">
        <section className="card">
          <h2 className="card-title">
            Member Presentations ({members.length})
          </h2>
          <div className="member-list">
            {members.map(({ id: memberId, presentation }) => {
              const isRep = memberId === rep.id;
              const deg = edgeCountsByMember.get(memberId) ?? 0;
              const part = getPresentationPartition(presentation);
              return (
                <div key={memberId} className="member-row">
                  <div className="member-row-main">
                    <div className="flex-row" style={{ gap: '0.5rem' }}>
                      <a href={buildGroupHref(memberId)} className="math-expr">
                        {formatStandardPresentation(presentation, wordStyle)}
                      </a>
                      {isRep && (
                        <span className="muted" style={{ fontSize: '0.78rem' }}>
                          (representative)
                        </span>
                      )}
                    </div>
                    <div className="flex-row muted" style={{ fontSize: '0.78rem', gap: '0.55rem', marginTop: 3 }}>
                      <span className="math-id">{memberId}</span>
                      <span>Rank {presentation.rank}</span>
                      {presentation.isConnected && !presentation.isTrivial && (
                        <PartitionPictogram partition={part} cellSize={5} gap={1.5} />
                      )}
                      {deg > 0 && (
                        <span>
                          {deg} {deg === 1 ? 'edge' : 'edges'}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex-row">
                    {memberId !== rep.id && (
                      <a
                        href={buildIsoHref(rep.id, memberId)}
                        className="btn btn-sm"
                        title={`View isomorphism between ${rep.id} and ${memberId}`}
                      >
                        ≅ Proof
                      </a>
                    )}
                    <a href={buildGroupHref(memberId)} className="btn btn-sm">
                      Entry →
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <InvariantsTable
          invariants={component ? component.invariants : null}
          title="Shared Class Invariants"
        />
      </div>

      <section className="card">
        <div className="flex-between" style={{ marginBottom: '0.65rem' }}>
          <h2 className="card-title" style={{ margin: 0 }}>
            Verified Isomorphisms in Class ({edges.length})
          </h2>
          <a href={buildConnectHref(rep.id)} className="btn btn-sm">
            + Add Certificate
          </a>
        </div>

        {edges.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            This isomorphism class currently contains only a single presentation with no
            linked certificates yet.{' '}
            <a href={buildConnectHref(rep.id)}>Link an isomorphic presentation →</a>
          </p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Isomorphism</th>
                <th>Method</th>
                <th>Note</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {edges.map((edge) => {
                const algoDoc = getAlgorithmDoc(edge.verifiedBy);
                return (
                  <tr key={edge.id}>
                    <td>
                      <a href={buildGroupHref(edge.sourceId)} className="math-id">
                        {edge.sourceId}
                      </a>{' '}
                      ≅{' '}
                      <a href={buildGroupHref(edge.targetId)} className="math-id">
                        {edge.targetId}
                      </a>
                    </td>
                    <td>
                      {algoDoc ? (
                        <a
                          href={buildAlgorithmHref(algoDoc.id)}
                          className="algo-inline-link"
                          style={{ fontSize: '0.84rem' }}
                          title={algoDoc.name}
                        >
                          {formatProofMethodLabel(edge.verifiedBy)}
                        </a>
                      ) : (
                        <span className="muted" style={{ fontSize: '0.84rem' }}>
                          {edge.verifiedBy}
                        </span>
                      )}
                    </td>
                    <td className="muted" style={{ fontSize: '0.84rem' }}>
                      {edge.note ?? '—'}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <a
                        href={buildIsoHref(edge.sourceId, edge.targetId)}
                        className="btn btn-sm"
                      >
                        Proof →
                      </a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
