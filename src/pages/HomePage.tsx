import { useMemo, useState } from 'react';
import { PresentationDisplay } from '../components/PresentationDisplay';
import { PresentationInput } from '../components/PresentationInput';
import { decodeCanonicalId, formatCanonicalPresentation } from '../math/canonicalId';
import type { NormalizationResult } from '../math/contracts';
import {
  getSelectablePartitionsForLengthRank,
  getValidRanksForLength,
} from '../math/enumerate';
import { computeAbelianization } from '../math/invariants';
import {
  buildBrowseHref,
  buildConnectHref,
  buildGroupHref,
  buildIsoHref,
  buildStatsHref,
  navigateTo,
} from '../state/router';
import { useWorkbench } from '../state/workbenchContext';

const TOTAL_LENGTHS = Array.from({ length: 19 }, (_, i) => i + 2); // 2..20

export function HomePage() {
  const {
    store,
    stats,
    graphVersion,
    wordStyle,
    lastNormalized,
    setLastNormalized,
    recordRecentId,
    recentIds,
  } = useWorkbench();

  const [browseLength, setBrowseLength] = useState(4);
  const validRanks = useMemo(
    () => getValidRanksForLength(browseLength),
    [browseLength]
  );
  const [browseRank, setBrowseRank] = useState(2);

  const effectiveRank = validRanks.includes(browseRank)
    ? browseRank
    : validRanks[validRanks.length - 1] ?? 1;

  const selectablePartitions = useMemo(
    () => getSelectablePartitionsForLengthRank(browseLength, effectiveRank),
    [browseLength, effectiveRank]
  );
  const [selectedPartKey, setSelectedPartKey] = useState('4');

  const activePart =
    selectablePartitions.find((p) => p.join('-') === selectedPartKey) ??
    selectablePartitions[0];

  const handleLengthChange = (nextLen: number) => {
    setBrowseLength(nextLen);
    const nextRanks = getValidRanksForLength(nextLen);
    const nextRank = nextRanks.includes(effectiveRank)
      ? effectiveRank
      : nextRanks[nextRanks.length - 1] ?? 1;
    setBrowseRank(nextRank);
    const nextParts = getSelectablePartitionsForLengthRank(nextLen, nextRank);
    if (nextParts.length > 0) setSelectedPartKey(nextParts[0].join('-'));
  };

  const handleRankChange = (nextRank: number) => {
    setBrowseRank(nextRank);
    const nextParts = getSelectablePartitionsForLengthRank(browseLength, nextRank);
    if (nextParts.length > 0) setSelectedPartKey(nextParts[0].join('-'));
  };

  const handleNormalized = (result: NormalizationResult, rawInput: string) => {
    setLastNormalized({ rawInput, result });
    recordRecentId(result.canonical.id);
  };

  const featuredPairs = useMemo(() => {
    const seen = new Set<string>();
    const out: typeof store extends { listAllEdges: () => infer R } ? R : never = [];
    for (const edge of store.listAllEdges()) {
      const pairKey =
        edge.sourceId <= edge.targetId
          ? `${edge.sourceId}||${edge.targetId}`
          : `${edge.targetId}||${edge.sourceId}`;
      if (seen.has(pairKey)) continue;
      seen.add(pairKey);
      out.push(edge);
      if (out.length >= 8) break;
    }
    return out;
  }, [store, graphVersion]);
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
                  Entry →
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
          <h2 className="card-title">Browse</h2>
          <div className="selector-bar" style={{ marginBottom: '0.85rem' }}>
            <label className="selector-field muted">
              <span>Length</span>
              <select
                className="select"
                style={{ width: 76 }}
                value={browseLength}
                onChange={(e) => handleLengthChange(Number(e.target.value))}
              >
                {TOTAL_LENGTHS.map((len) => (
                  <option key={len} value={len}>
                    {len}
                  </option>
                ))}
              </select>
            </label>

            <label className="selector-field muted">
              <span>Rank</span>
              <select
                className="select"
                style={{ width: 72 }}
                value={effectiveRank}
                onChange={(e) => handleRankChange(Number(e.target.value))}
              >
                {validRanks.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>

            <label className="selector-field muted" style={{ flex: 1, minWidth: 130 }}>
              <span>Partition</span>
              <select
                className="select"
                style={{ width: 'auto', minWidth: 120 }}
                value={activePart?.join('-') ?? ''}
                onChange={(e) => setSelectedPartKey(e.target.value)}
              >
                {selectablePartitions.map((part) => {
                  const key = part.join('-');
                  return (
                    <option key={key} value={key}>
                      ({part.join(', ')})
                    </option>
                  );
                })}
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
                navigateTo(buildBrowseHref(effectiveRank, activePart))
              }
            >
              Browse →
            </button>
            <button
              type="button"
              className="btn"
              disabled={!activePart}
              onClick={() =>
                activePart &&
                navigateTo(
                  buildStatsHref({
                    maxgen: effectiveRank,
                    totalLength: browseLength,
                    partition: activePart,
                  })
                )
              }
            >
              Statistics
            </button>
          </div>
        </section>

        <section className="card">
          <h2 className="card-title">Atlas Graph</h2>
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
              Statistics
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
            Add →
          </a>
        </div>

        <div className="grid-cards">
          {featuredPairs.map((edge) => {
            const src = decodeCanonicalId(edge.sourceId);
            const tgt = decodeCanonicalId(edge.targetId);
            return (
              <a
                key={edge.id}
                href={buildIsoHref(edge.sourceId, edge.targetId)}
                className="browse-item iso-card"
              >
                <div className="iso-pair">
                  <span className="math-expr">
                    {formatCanonicalPresentation(src, wordStyle)}
                  </span>
                  <span className="iso-symbol">≅</span>
                  <span className="math-expr">
                    {formatCanonicalPresentation(tgt, wordStyle)}
                  </span>
                </div>
                {edge.note && (
                  <div className="iso-note-popover" role="tooltip">
                    {edge.note}
                  </div>
                )}
              </a>
            );
          })}
        </div>
      </section>
    </div>
  );
}
