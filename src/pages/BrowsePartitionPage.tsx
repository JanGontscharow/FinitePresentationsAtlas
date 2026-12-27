import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatCanonicalPresentation } from '../math/canonicalId';
import type { CanonicalPresentation } from '../math/contracts';
import {
  integerPartitions,
  isPartitionFeasible,
  parseMultiplicities,
} from '../math/enumerate';
import { CLASSIFICATION_NOTICES } from '../math/invariants';
import {
  buildBrowseHref,
  buildGroupHref,
  buildStatsHref,
  navigateTo,
} from '../state/router';
import { useWorkbench } from '../state/workbenchContext';
import {
  cancelActiveMathWorker,
  enumerateFilteredChunk,
  tryLoadPrecomputedBucket,
  type BrowseFilterMode,
} from '../workers/workerClient';

const CHUNK_SIZE = 50;
const RANKS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

interface BrowseRow {
  presentation: CanonicalPresentation;
  index: number;
  abelianization: string;
}

interface BrowsePartitionPageProps {
  maxgen: number;
  partition: number[];
  locateId?: string;
}

function getDropdownPartitions(rank: number, activePart: number[]): Array<{
  totalLength: number;
  partition: number[];
  key: string;
}> {
  const minLen = Math.max(2, 2 * rank);
  const activeTotal = activePart.reduce((s, x) => s + x, 0);
  const maxLen = Math.min(20, Math.max(minLen + 6, activeTotal + 2));
  const out: Array<{ totalLength: number; partition: number[]; key: string }> = [];
  const seen = new Set<string>();

  for (let len = minLen; len <= maxLen; len++) {
    for (const part of integerPartitions(len)) {
      if (isPartitionFeasible(rank, part)) {
        const key = part.join('-');
        seen.add(key);
        out.push({ totalLength: len, partition: part, key });
      }
    }
  }

  // Ensure current URL partition is selectable even if beyond default dropdown range
  if (activePart.length > 0) {
    const activeKey = activePart.join('-');
    if (!seen.has(activeKey)) {
      out.push({
        totalLength: activeTotal,
        partition: activePart,
        key: activeKey,
      });
    }
  }
  return out;
}

const FILTER_OPTIONS: Array<{ value: BrowseFilterMode; label: string; group: string }> = [
  { value: 'all', label: 'All presentations', group: 'General' },
  { value: 'perfect', label: 'Perfect (G/[G,G] = 0)', group: 'Decidable (SNF)' },
  { value: 'non_perfect', label: 'Non-perfect (G/[G,G] ≠ 0)', group: 'Decidable (SNF)' },
  { value: 'provably_infinite', label: 'Provably infinite (β₁ > 0)', group: 'Decidable (SNF)' },
  { value: 'finite_abelianization', label: 'Finite abelianization (β₁ = 0)', group: 'Decidable (SNF)' },
  { value: 'abelianization_match', label: 'Match abelianization G/[G,G]...', group: 'Decidable (SNF)' },
  { value: 'exclude_known_trivial', label: 'Exclude known trivial', group: 'Known Atlas Invariants' },
  { value: 'known_finite', label: 'Known finite', group: 'Known Atlas Invariants' },
  { value: 'known_abelian', label: 'Known abelian', group: 'Known Atlas Invariants' },
  { value: 'known_trivial', label: 'Known trivial', group: 'Known Atlas Invariants' },
];

export function BrowsePartitionPage({
  maxgen,
  partition,
  locateId,
}: BrowsePartitionPageProps) {
  const { store, wordStyle, graphVersion } = useWorkbench();

  const normalizedPart = useMemo(
    () =>
      parseMultiplicities(partition).flatMap(([len, count]) =>
        Array<number>(count).fill(len)
      ),
    [partition.join('-')]
  );
  const partKey = normalizedPart.join('-');

  const partitionOptions = useMemo(
    () => getDropdownPartitions(maxgen, normalizedPart),
    [maxgen, partKey]
  );

  const [filterMode, setFilterMode] = useState<BrowseFilterMode>('all');
  const [abQuery, setAbQuery] = useState('');

  const [rows, setRows] = useState<BrowseRow[]>([]);
  const [cursorIndex, setCursorIndex] = useState(0);
  const [totalScanned, setTotalScanned] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [isPrecomputed, setIsPrecomputed] = useState(false);
  const [lastChunkMs, setLastChunkMs] = useState<number | null>(null);
  const [guardrailError, setGuardrailError] = useState<string | null>(null);

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const requestSeqRef = useRef(0);

  const knownMatchIds = useMemo(() => {
    if (filterMode === 'exclude_known_trivial' || filterMode === 'known_trivial') {
      return store.listIdsWithProvenInvariant('trivial', 'ProvenTrue');
    }
    if (filterMode === 'known_abelian') {
      return store.listIdsWithProvenInvariant('abelian', 'ProvenTrue');
    }
    if (filterMode === 'known_finite') {
      return store.listIdsWithProvenInvariant('finite', 'ProvenTrue');
    }
    return undefined;
  }, [filterMode, store, graphVersion]);

  const activeSpec = useMemo(
    () => ({ maxgen, partition: normalizedPart }),
    [maxgen, partKey]
  );

  const activeFilter = useMemo(
    () => ({
      mode: filterMode,
      abelianizationQuery: abQuery,
      knownMatchIds,
    }),
    [filterMode, abQuery, knownMatchIds]
  );

  const fetchChunk = useCallback(
    async (startIdx: number, reset: boolean) => {
      const seq = ++requestSeqRef.current;
      setLoading(true);
      setGuardrailError(null);

      try {
        if (reset) {
          const pre = await tryLoadPrecomputedBucket(activeSpec);
          if (seq !== requestSeqRef.current) return;
          setIsPrecomputed(pre !== null);
        }

        const res = await enumerateFilteredChunk(
          activeSpec,
          startIdx,
          CHUNK_SIZE,
          activeFilter
        );
        if (seq !== requestSeqRef.current) return;

        if (res.blockedByGuardrail) {
          setGuardrailError(res.guardrailReason ?? 'Partition exceeds limits');
          setRows([]);
          setHasMore(false);
        } else {
          setRows((prev) => (reset ? res.items : [...prev, ...res.items]));
          setCursorIndex(res.nextCursorIndex);
          setTotalScanned((prev) => (reset ? res.scannedCount : prev + res.scannedCount));
          setHasMore(res.hasMore);
          setLastChunkMs(res.elapsedMs);
        }
      } catch {
        // Cancelled by user or route change
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [activeSpec, activeFilter]
  );

  // Reset & load first chunk whenever partition or filter changes
  useEffect(() => {
    setRows([]);
    setCursorIndex(0);
    setTotalScanned(0);
    void fetchChunk(0, true);
  }, [fetchChunk]);

  // Infinite scroll via IntersectionObserver (lazy loading next chunk on demand)
  useEffect(() => {
    if (!hasMore || loading) return;
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void fetchChunk(cursorIndex, false);
        }
      },
      { rootMargin: '220px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasMore, loading, cursorIndex, fetchChunk]);

  // Determine relevant mathematical classification notice (if any)
  const classificationNotice =
    filterMode === 'known_abelian'
      ? CLASSIFICATION_NOTICES.abelian
      : filterMode === 'known_trivial'
        ? CLASSIFICATION_NOTICES.trivial
        : maxgen === 1
          ? CLASSIFICATION_NOTICES.cyclic_rank1
          : null;

  const handleRankSelect = (nextRank: number) => {
    const nextOpts = getDropdownPartitions(nextRank, []);
    const nextPart = nextOpts[0]?.partition ?? [Math.max(2, 2 * nextRank)];
    navigateTo(buildBrowseHref(nextRank, nextPart));
  };

  const handlePartitionSelect = (key: string) => {
    const parts = key
      .split('-')
      .map((x) => Number.parseInt(x, 10))
      .filter((x) => Number.isFinite(x) && x > 0);
    navigateTo(buildBrowseHref(maxgen, parts));
  };

  return (
    <div>
      <div className="card">
        <div className="flex-between" style={{ marginBottom: '0.85rem' }}>
          <h1 style={{ margin: 0, fontSize: '1.35rem' }}>
            Browse: r = {maxgen}, λ = ({normalizedPart.join(', ') || '∅'})
          </h1>
          <div className="flex-row">
            {isPrecomputed ? (
              <span className="badge badge-true">Precomputed</span>
            ) : (
              <span className="badge badge-info">Lazy Stream</span>
            )}
            {lastChunkMs !== null && (
              <span className="badge" title="Last chunk compute latency">
                {lastChunkMs.toFixed(1)} ms
              </span>
            )}
            <a
              href={buildStatsHref({ maxgen, partition: normalizedPart })}
              className="btn btn-sm"
            >
              Statistics →
            </a>
          </div>
        </div>

        <div className="flex-row" style={{ gap: '0.75rem', marginBottom: '0.75rem' }}>
          <label className="muted">
            Rank:{' '}
            <select
              className="select"
              style={{ width: 92, display: 'inline-block' }}
              value={maxgen}
              onChange={(e) => handleRankSelect(Number(e.target.value))}
            >
              {RANKS.map((r) => (
                <option key={r} value={r}>
                  r = {r}
                </option>
              ))}
            </select>
          </label>

          <label className="muted">
            Partition:{' '}
            <select
              className="select"
              style={{ width: 210, display: 'inline-block' }}
              value={partKey}
              onChange={(e) => handlePartitionSelect(e.target.value)}
            >
              {partitionOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  L={opt.totalLength} · ({opt.partition.join(', ')})
                </option>
              ))}
            </select>
          </label>

          <label className="muted">
            Filter:{' '}
            <select
              className="select"
              style={{ width: 240, display: 'inline-block' }}
              value={filterMode}
              onChange={(e) => setFilterMode(e.target.value as BrowseFilterMode)}
            >
              {FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          {filterMode === 'abelianization_match' && (
            <input
              className="input"
              style={{ width: 170 }}
              value={abQuery}
              onChange={(e) => setAbQuery(e.target.value)}
              placeholder="e.g. Z/2Z or Z^2"
            />
          )}

          {loading && (
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => {
                cancelActiveMathWorker();
                setLoading(false);
              }}
            >
              Cancel
            </button>
          )}
        </div>
      </div>

      {classificationNotice && (
        <div className="alert alert-info">
          <strong>{classificationNotice.title}</strong>
          <p style={{ margin: '0.35rem 0' }}>{classificationNotice.explanation}</p>
          <div className="math-expr" style={{ display: 'inline-block', fontSize: '0.92rem' }}>
            {classificationNotice.classification}
          </div>
        </div>
      )}

      {guardrailError ? (
        <div className="alert alert-warning">
          <strong>Limit Exceeded</strong>
          <p style={{ margin: '0.35rem 0 0.65rem' }}>{guardrailError}</p>
          <a href="#/" className="btn btn-primary btn-sm">
            Open Normalizer →
          </a>
        </div>
      ) : (
        <div className="card">
          <div className="flex-between" style={{ marginBottom: '0.75rem' }}>
            <div className="muted">
              Showing <strong>{rows.length}</strong>
              {filterMode !== 'all' && ` matching (scanned ${totalScanned})`}
              {hasMore ? '+' : ' (end of partition)'}
            </div>
          </div>

          {!loading && rows.length === 0 ? (
            <div className="alert alert-info">
              No presentations matched{hasMore ? ' in the scanned window yet — click Load More to scan further.' : '.'}
            </div>
          ) : (
            <div className="grid-cards">
              {rows.map((row) => {
                const isTarget = locateId === row.presentation.id;
                return (
                  <a
                    key={row.presentation.id}
                    href={buildGroupHref(row.presentation.id)}
                    className={`browse-item ${isTarget ? 'highlighted' : ''}`}
                  >
                    <div className="flex-between">
                      <span className="math-id">#{row.index + 1}</span>
                      <span className="badge" style={{ fontSize: '0.72rem' }}>
                        Ab: {row.abelianization}
                      </span>
                    </div>
                    <div className="math-expr" style={{ fontSize: '0.96rem' }}>
                      {formatCanonicalPresentation(row.presentation, wordStyle)}
                    </div>
                    <span className="math-id">{row.presentation.id}</span>
                  </a>
                );
              })}
            </div>
          )}

          {loading && (
            <div className="muted" style={{ marginTop: '1rem', textAlign: 'center' }}>
              Streaming presentations...
            </div>
          )}

          {hasMore && !loading && (
            <div ref={sentinelRef} style={{ marginTop: '1rem', textAlign: 'center' }}>
              <button
                type="button"
                className="btn"
                onClick={() => void fetchChunk(cursorIndex, false)}
              >
                Load More
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
