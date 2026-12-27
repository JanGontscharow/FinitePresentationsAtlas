import { useMemo, useState } from 'react';
import { PresentationDisplay } from '../components/PresentationDisplay';
import { PresentationInput } from '../components/PresentationInput';
import { decodeCanonicalId, formatCanonicalPresentation } from '../math/canonicalId';
import type { NormalizationResult } from '../math/contracts';
import { integerPartitions, isPartitionFeasible } from '../math/enumerate';
import { computeAbelianization } from '../math/invariants';
import {
  buildBrowseHref,
  buildConnectHref,
  buildGroupHref,
  buildStatsHref,
  navigateTo,
} from '../state/router';
import { useWorkbench } from '../state/workbenchContext';

const RANKS = [1, 2, 3, 4, 5, 6, 7, 8];

function getFeasiblePartitionsForRank(rank: number, maxLen = 14): Array<{
  totalLength: number;
  partition: number[];
  key: string;
}> {
  const out: Array<{ totalLength: number; partition: number[]; key: string }> = [];
  const minLen = Math.max(2, 2 * rank);
  for (let len = minLen; len <= maxLen; len++) {
    for (const part of integerPartitions(len)) {
      if (isPartitionFeasible(rank, part)) {
        out.push({ totalLength: len, partition: part, key: part.join('-') });
      }
    }
  }
  return out;
}

export function HomePage() {
  const {
    store,
    stats,
    wordStyle,
    lastNormalized,
    setLastNormalized,
    recordRecentId,
    recentIds,
  } = useWorkbench();

  const [browseRank, setBrowseRank] = useState(2);
  const feasiblePartitions = useMemo(
    () => getFeasiblePartitionsForRank(browseRank, 14),
    [browseRank]
  );
  const [selectedPartKey, setSelectedPartKey] = useState('4');

  const activePart =
    feasiblePartitions.find((p) => p.key === selectedPartKey) ?? feasiblePartitions[0];

  const handleRankChange = (nextRank: number) => {
    setBrowseRank(nextRank);
    const nextList = getFeasiblePartitionsForRank(nextRank, 14);
    if (nextList.length > 0) setSelectedPartKey(nextList[0].key);
  };

  const handleNormalized = (result: NormalizationResult, rawInput: string) => {
    setLastNormalized({ rawInput, result });
    recordRecentId(result.canonical.id);
  };

  const featuredEdges = store.listAllEdges().slice(0, 8);
  const activeResult = lastNormalized?.result ?? null;
  const activeAbelianization = activeResult
    ? computeAbelianization(activeResult.canonical)
    : null;

  return (
    <div>
      <section className="hero">
        <h1>Atlas of Finitely Presented Groups</h1>

        <PresentationInput
          label="Normalize a presentation"
          initialValue={lastNormalized?.rawInput ?? ''}
          onNormalized={handleNormalized}
        />

        {activeResult && (
          <div
            className="card"
            style={{ marginTop: '1rem', marginBottom: 0, background: '#fff' }}
          >
            <div className="flex-between">
              <PresentationDisplay presentation={activeResult.canonical} />
              <div className="flex-row">
                <a
                  href={buildGroupHref(activeResult.canonical.id)}
                  className="btn btn-primary"
                >
                  Entry Page →
                </a>
                <a
                  href={buildConnectHref(activeResult.canonical.id)}
                  className="btn"
                >
                  Link Isomorphism
                </a>
              </div>
            </div>
            {activeAbelianization && (
              <div className="muted" style={{ marginTop: '0.55rem' }}>
                G/[G,G] ={' '}
                <strong style={{ color: 'var(--text)' }}>
                  {activeAbelianization.formatted}
                </strong>
                {activeAbelianization.isTrivial && (
                  <span className="badge badge-true" style={{ marginLeft: 8 }}>
                    Perfect
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      <div className="grid-2">
        <section className="card">
          <h2 className="card-title">Browse by Rank &amp; Partition</h2>
          <div className="flex-row" style={{ marginBottom: '0.85rem' }}>
            <label className="muted">
              Rank:{' '}
              <select
                className="select"
                style={{ width: 90, display: 'inline-block' }}
                value={browseRank}
                onChange={(e) => handleRankChange(Number(e.target.value))}
              >
                {RANKS.map((r) => (
                  <option key={r} value={r}>
                    r = {r}
                  </option>
                ))}
              </select>
            </label>

            <label className="muted" style={{ flex: 1, minWidth: 180 }}>
              Partition:{' '}
              <select
                className="select"
                style={{ width: 'auto', minWidth: 165, display: 'inline-block' }}
                value={activePart?.key ?? ''}
                onChange={(e) => setSelectedPartKey(e.target.value)}
              >
                {feasiblePartitions.map((p) => (
                  <option key={p.key} value={p.key}>
                    L={p.totalLength} · ({p.partition.join(', ')})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex-row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={!activePart}
              onClick={() =>
                activePart &&
                navigateTo(buildBrowseHref(browseRank, activePart.partition))
              }
            >
              Browse Partition →
            </button>
            <button
              type="button"
              className="btn"
              disabled={!activePart}
              onClick={() =>
                activePart &&
                navigateTo(
                  buildStatsHref({
                    maxgen: browseRank,
                    partition: activePart.partition,
                  })
                )
              }
            >
              Statistics
            </button>
          </div>
        </section>

        <section className="card">
          <h2 className="card-title">Graph &amp; Quick Actions</h2>
          <div className="flex-row" style={{ marginBottom: '0.85rem' }}>
            <span className="badge badge-info">{stats.totalEdges} Certificates</span>
            <span className="badge">{stats.nonTrivialClasses} Classes</span>
            <span className="badge">{stats.knownPresentations} Nodes</span>
          </div>
          <div className="flex-row">
            <a href="#/connect" className="btn btn-primary">
              Verify Isomorphism
            </a>
            <a href="#/stats" className="btn">
              Efficiency &amp; Stats
            </a>
            <a href="#/docs" className="btn">
              Docs
            </a>
          </div>

          {recentIds.length > 0 && (
            <div style={{ marginTop: '0.85rem' }}>
              <div className="chips" style={{ marginTop: 0 }}>
                <span className="muted" style={{ fontSize: '0.8rem', alignSelf: 'center' }}>
                  Recent:
                </span>
                {recentIds.map((id) => (
                  <a key={id} href={buildGroupHref(id)} className="chip">
                    {id}
                  </a>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      <section className="card">
        <div className="flex-between" style={{ marginBottom: '0.75rem' }}>
          <h2 className="card-title" style={{ margin: 0 }}>
            Verified Isomorphisms
          </h2>
          <a href="#/connect" className="muted">
            Add new →
          </a>
        </div>

        <div className="grid-cards">
          {featuredEdges.map((edge) => {
            const src = decodeCanonicalId(edge.sourceId);
            const tgt = decodeCanonicalId(edge.targetId);
            return (
              <div key={edge.id} className="browse-item">
                <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>
                  {edge.note ?? `${edge.sourceId} ≅ ${edge.targetId}`}
                </div>
                <div style={{ fontSize: '0.86rem' }}>
                  <a href={buildGroupHref(edge.sourceId)} className="math-expr">
                    {formatCanonicalPresentation(src, wordStyle)}
                  </a>
                  <span style={{ margin: '0 0.35rem' }}>≅</span>
                  <a href={buildGroupHref(edge.targetId)} className="math-expr">
                    {formatCanonicalPresentation(tgt, wordStyle)}
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
