import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatCanonicalPresentation } from '../math/canonicalId';
import type { CanonicalPresentation } from '../math/contracts';
import {
  getNextFeasibleBucket,
  getSelectablePartitionsForLengthRank,
  getValidRanksForLength,
  isPartitionFeasible,
  isPartitionKnownEmpty,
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
  type BrowseFilterMode,
} from '../workers/workerClient';

const CHUNK_SIZE = 50;
const MAX_BUCKETS_PER_LOAD = 20;
const BASE_LENGTHS = Array.from({ length: 19 }, (_, i) => i + 2); // 2..20

interface BrowseRow {
  presentation: CanonicalPresentation;
  index: number;
  abelianization: string;
}

type ChangeKind = 'start' | 'length' | 'rank' | 'partition';

interface StreamSection {
  bucketKey: string;
  totalLength: number;
  rank: number;
  partition: number[];
  changeKind: ChangeKind;
  rows: BrowseRow[];
  isNonTrivialEmpty: boolean;
  finished: boolean;
  guardrailError?: string;
}

interface StreamCursor {
  totalLength: number;
  rank: number;
  partition: number[];
  offsetInBucket: number;
  changeKind: ChangeKind;
  exhausted: boolean;
}

interface BrowsePartitionPageProps {
  maxgen: number;
  partition: number[];
  locateId?: string;
}

const FILTER_OPTIONS: Array<{ value: BrowseFilterMode; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'perfect', label: 'Perfect (G/[G,G] = 0)' },
  { value: 'non_perfect', label: 'Non-perfect (G/[G,G] ≠ 0)' },
  { value: 'provably_infinite', label: 'Provably infinite (β₁ > 0)' },
  { value: 'finite_abelianization', label: 'Finite abelianization (β₁ = 0)' },
  { value: 'abelianization_match', label: 'Match abelianization…' },
  { value: 'exclude_known_trivial', label: 'Exclude known trivial' },
  { value: 'known_finite', label: 'Known finite' },
  { value: 'known_abelian', label: 'Known abelian' },
  { value: 'known_trivial', label: 'Known trivial' },
];

function makeBucketKey(totalLength: number, rank: number, partition: readonly number[]): string {
  return `${totalLength}:${rank}:${partition.join('-') || '0'}`;
}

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

  // Resolve a valid non-trivially-feasible starting point for the stream
  const startBucket = useMemo(() => {
    const rawLen = normalizedPart.reduce((s, x) => s + x, 0);
    if (rawLen === 0 && maxgen === 1) {
      return { totalLength: 0, rank: 1, partition: [] as number[] };
    }
    if (rawLen >= 2 && isPartitionFeasible(maxgen, normalizedPart)) {
      return { totalLength: rawLen, rank: maxgen, partition: normalizedPart };
    }
    const safeLen = Math.max(2, rawLen, 2 * maxgen);
    const validRanks = getValidRanksForLength(safeLen);
    const safeRank = validRanks.includes(maxgen)
      ? maxgen
      : validRanks[validRanks.length - 1] ?? 1;
    const parts = getSelectablePartitionsForLengthRank(safeLen, safeRank);
    return {
      totalLength: safeLen,
      rank: safeRank,
      partition: parts[0] ?? [safeLen],
    };
  }, [maxgen, normalizedPart]);

  const controlLength = Math.max(2, startBucket.totalLength);
  const lengthOptions = useMemo(() => {
    if (BASE_LENGTHS.includes(controlLength)) return BASE_LENGTHS;
    return [...BASE_LENGTHS, controlLength].sort((a, b) => a - b);
  }, [controlLength]);

  const validRanks = useMemo(
    () => getValidRanksForLength(controlLength),
    [controlLength]
  );
  const controlRank = validRanks.includes(startBucket.rank)
    ? startBucket.rank
    : validRanks[validRanks.length - 1] ?? 1;

  const selectablePartitions = useMemo(() => {
    const base = getSelectablePartitionsForLengthRank(controlLength, controlRank);
    const curKey = startBucket.partition.join('-');
    if (
      startBucket.totalLength === controlLength &&
      startBucket.rank === controlRank &&
      startBucket.partition.length > 0 &&
      !base.some((p) => p.join('-') === curKey)
    ) {
      return [...base, startBucket.partition];
    }
    return base;
  }, [controlLength, controlRank, startBucket]);

  const controlPartKey =
    startBucket.partition.length > 0
      ? startBucket.partition.join('-')
      : selectablePartitions[0]?.join('-') ?? String(controlLength);

  const [filterMode, setFilterMode] = useState<BrowseFilterMode>('all');
  const [abQuery, setAbQuery] = useState('');

  const [sections, setSections] = useState<StreamSection[]>([]);
  const [totalShown, setTotalShown] = useState(0);
  const [totalScanned, setTotalScanned] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(true);
  const [lastChunkMs, setLastChunkMs] = useState<number | null>(null);

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const requestSeqRef = useRef(0);
  const cursorRef = useRef<StreamCursor>({
    totalLength: startBucket.totalLength,
    rank: startBucket.rank,
    partition: startBucket.partition,
    offsetInBucket: 0,
    changeKind: 'start',
    exhausted: false,
  });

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

  const activeFilter = useMemo(
    () => ({
      mode: filterMode,
      abelianizationQuery: abQuery,
      knownMatchIds,
    }),
    [filterMode, abQuery, knownMatchIds]
  );

  const loadNextBatch = useCallback(
    async (reset: boolean) => {
      const seq = ++requestSeqRef.current;
      setLoading(true);

      const t0 = performance.now();
      let cursor: StreamCursor = reset
        ? {
            totalLength: startBucket.totalLength,
            rank: startBucket.rank,
            partition: startBucket.partition,
            offsetInBucket: 0,
            changeKind: 'start',
            exhausted: false,
          }
        : { ...cursorRef.current };

      const batchUpdates = new Map<string, StreamSection>();
      const batchOrder: string[] = [];
      let collected = 0;
      let scannedInBatch = 0;
      let bucketsVisited = 0;

      const ensureBatchSection = (
        c: StreamCursor
      ): StreamSection => {
        const key = makeBucketKey(c.totalLength, c.rank, c.partition);
        let existing = batchUpdates.get(key);
        if (!existing) {
          existing = {
            bucketKey: key,
            totalLength: c.totalLength,
            rank: c.rank,
            partition: c.partition,
            changeKind: c.changeKind,
            rows: [],
            isNonTrivialEmpty: false,
            finished: false,
          };
          batchUpdates.set(key, existing);
          batchOrder.push(key);
        }
        return existing;
      };

      const advanceToNextBucket = (c: StreamCursor): StreamCursor => {
        const next = getNextFeasibleBucket({
          totalLength: c.totalLength,
          rank: c.rank,
          partition: c.partition,
        });
        if (!next) {
          return { ...c, exhausted: true };
        }
        return {
          totalLength: next.totalLength,
          rank: next.rank,
          partition: next.partition,
          offsetInBucket: 0,
          changeKind: next.changedLength
            ? 'length'
            : next.changedRank
              ? 'rank'
              : 'partition',
          exhausted: false,
        };
      };

      try {
        while (
          !cursor.exhausted &&
          collected < CHUNK_SIZE &&
          bucketsVisited < MAX_BUCKETS_PER_LOAD
        ) {
          bucketsVisited++;

          // Fast path: non-trivially feasible partition known to have 0 presentations
          if (
            cursor.offsetInBucket === 0 &&
            cursor.partition.length > 0 &&
            isPartitionKnownEmpty(cursor.rank, cursor.partition)
          ) {
            if (activeFilter.mode === 'all') {
              const sec = ensureBatchSection(cursor);
              sec.isNonTrivialEmpty = true;
              sec.finished = true;
            }
            cursor = advanceToNextBucket(cursor);
            continue;
          }

          const res = await enumerateFilteredChunk(
            { maxgen: cursor.rank, partition: cursor.partition },
            cursor.offsetInBucket,
            CHUNK_SIZE - collected,
            activeFilter
          );
          if (seq !== requestSeqRef.current) return;

          if (res.blockedByGuardrail) {
            const sec = ensureBatchSection(cursor);
            sec.guardrailError = res.guardrailReason ?? 'Interactive limit reached';
            sec.finished = true;
            cursor = { ...cursor, exhausted: true };
            break;
          }

          scannedInBatch += res.scannedCount;

          const bucketTrulyEmpty =
            cursor.offsetInBucket === 0 &&
            !res.hasMore &&
            res.scannedCount === 0 &&
            res.items.length === 0;

          if (bucketTrulyEmpty) {
            if (activeFilter.mode === 'all') {
              const sec = ensureBatchSection(cursor);
              sec.isNonTrivialEmpty = true;
              sec.finished = true;
            }
            cursor = advanceToNextBucket(cursor);
            continue;
          }

          if (res.items.length > 0) {
            const sec = ensureBatchSection(cursor);
            sec.rows.push(...res.items);
            collected += res.items.length;
          }

          if (res.hasMore) {
            cursor = { ...cursor, offsetInBucket: res.nextCursorIndex };
            // Stop this batch if we filled our chunk or scanned a large filter window
            if (collected >= CHUNK_SIZE || scannedInBatch >= 4000) {
              break;
            }
          } else {
            const key = makeBucketKey(cursor.totalLength, cursor.rank, cursor.partition);
            const sec = batchUpdates.get(key);
            if (sec) sec.finished = true;
            cursor = advanceToNextBucket(cursor);
          }
        }

        if (seq !== requestSeqRef.current) return;

        cursorRef.current = cursor;
        setLastChunkMs(performance.now() - t0);
        setHasMore(!cursor.exhausted);
        setTotalShown((prev) => (reset ? collected : prev + collected));
        setTotalScanned((prev) => (reset ? scannedInBatch : prev + scannedInBatch));

        setSections((prev) => {
          const base = reset ? [] : prev.map((s) => ({ ...s, rows: s.rows.slice() }));
          const byKey = new Map<string, number>();
          base.forEach((s, i) => byKey.set(s.bucketKey, i));

          for (const key of batchOrder) {
            const incoming = batchUpdates.get(key)!;
            const existingIdx = byKey.get(key);
            if (existingIdx !== undefined) {
              base[existingIdx].rows.push(...incoming.rows);
              base[existingIdx].finished =
                base[existingIdx].finished || incoming.finished;
              if (incoming.guardrailError) {
                base[existingIdx].guardrailError = incoming.guardrailError;
              }
            } else {
              byKey.set(key, base.length);
              base.push(incoming);
            }
          }
          return base;
        });
      } catch {
        // Cancelled by user or route change
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [startBucket, activeFilter]
  );

  // Reset & load initial window whenever jump target or filter changes
  useEffect(() => {
    setSections([]);
    setTotalShown(0);
    setTotalScanned(0);
    setHasMore(true);
    void loadNextBatch(true);
  }, [loadNextBatch]);

  // Endless scroll via IntersectionObserver
  useEffect(() => {
    if (!hasMore || loading) return;
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void loadNextBatch(false);
        }
      },
      { rootMargin: '260px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasMore, loading, loadNextBatch]);

  const classificationNotice =
    filterMode === 'known_abelian'
      ? CLASSIFICATION_NOTICES.abelian
      : filterMode === 'known_trivial'
        ? CLASSIFICATION_NOTICES.trivial
        : null;

  const handleLengthJump = (nextLen: number) => {
    const nextRanks = getValidRanksForLength(nextLen);
    const nextRank = nextRanks.includes(controlRank)
      ? controlRank
      : nextRanks[0] ?? 1;
    const nextParts = getSelectablePartitionsForLengthRank(nextLen, nextRank);
    navigateTo(buildBrowseHref(nextRank, nextParts[0] ?? [nextLen]));
  };

  const handleRankJump = (nextRank: number) => {
    const nextParts = getSelectablePartitionsForLengthRank(controlLength, nextRank);
    navigateTo(buildBrowseHref(nextRank, nextParts[0] ?? [controlLength]));
  };

  const handlePartitionJump = (key: string) => {
    const parts = key
      .split('-')
      .map((x) => Number.parseInt(x, 10))
      .filter((x) => Number.isFinite(x) && x > 0);
    navigateTo(buildBrowseHref(controlRank, parts));
  };

  const renderSectionTitle = (sec: StreamSection) => {
    const partText = sec.partition.length > 0 ? `(${sec.partition.join(', ')})` : '(∅)';
    return (
      <>
        <span>
          Length {sec.totalLength} · Rank {sec.rank} · {partText}
        </span>
        {sec.changeKind === 'length' && (
          <span className="badge badge-info">Length ↑</span>
        )}
        {sec.changeKind === 'rank' && (
          <span className="badge badge-info">Rank ↑</span>
        )}
        {sec.isNonTrivialEmpty && (
          <span className="stream-empty-label">empty</span>
        )}
      </>
    );
  };

  return (
    <div>
      <div className="card">
        <div className="flex-between" style={{ marginBottom: '0.75rem' }}>
          <h1 style={{ margin: 0, fontSize: '1.3rem' }}>Browse</h1>
          <div className="flex-row">
            {lastChunkMs !== null && (
              <span className="badge" title="Last batch latency">
                {lastChunkMs.toFixed(0)} ms
              </span>
            )}
            <a
              href={buildStatsHref({
                maxgen: controlRank,
                totalLength: controlLength,
                partition: startBucket.partition,
              })}
              className="btn btn-sm"
            >
              Statistics →
            </a>
          </div>
        </div>

        <div className="selector-bar">
          <label className="selector-field muted">
            <span>Length</span>
            <select
              className="select"
              style={{ width: 76 }}
              value={controlLength}
              onChange={(e) => handleLengthJump(Number(e.target.value))}
            >
              {lengthOptions.map((len) => (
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
              value={controlRank}
              onChange={(e) => handleRankJump(Number(e.target.value))}
            >
              {validRanks.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>

          <label className="selector-field muted">
            <span>Partition</span>
            <select
              className="select"
              style={{ width: 155 }}
              value={controlPartKey}
              onChange={(e) => handlePartitionJump(e.target.value)}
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

          <label className="selector-field muted">
            <span>Filter</span>
            <select
              className="select"
              style={{ width: 215 }}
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
              style={{ width: 165 }}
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

      <div className="card">
        <div className="flex-between" style={{ marginBottom: '0.75rem' }}>
          <div className="muted">
            Showing <strong>{totalShown}</strong>
            {filterMode !== 'all' && ` matching (scanned ${totalScanned})`}
            {hasMore ? '+' : ''}
          </div>
        </div>

        {!loading && sections.length === 0 ? (
          <div className="alert alert-info">
            No matching presentations in the scanned window
            {hasMore ? ' yet — scroll or click Load More to continue.' : '.'}
          </div>
        ) : (
          sections.map((sec) => (
            <div key={sec.bucketKey} className="stream-section">
              <div
                className={
                  sec.isNonTrivialEmpty
                    ? 'stream-divider stream-divider-empty'
                    : sec.changeKind === 'length' || sec.changeKind === 'rank'
                      ? 'stream-divider stream-divider-major'
                      : 'stream-divider'
                }
              >
                {renderSectionTitle(sec)}
              </div>

              {sec.guardrailError ? (
                <div className="alert alert-warning" style={{ marginTop: 0 }}>
                  <strong>Limit Reached:</strong> {sec.guardrailError}
                </div>
              ) : !sec.isNonTrivialEmpty && sec.rows.length > 0 ? (
                <div className="grid-cards">
                  {sec.rows.map((row) => {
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
                            {row.abelianization}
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
              ) : null}
            </div>
          ))
        )}

        {loading && (
          <div className="muted" style={{ marginTop: '1rem', textAlign: 'center' }}>
            Streaming…
          </div>
        )}

        {hasMore && !loading && (
          <div ref={sentinelRef} style={{ marginTop: '1rem', textAlign: 'center' }}>
            <button
              type="button"
              className="btn"
              onClick={() => void loadNextBatch(false)}
            >
              Load More
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
