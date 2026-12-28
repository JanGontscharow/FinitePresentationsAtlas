import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PartitionPicker,
  PartitionPictogram,
} from '../components/PartitionPictogram';
import { formatStandardPresentation } from '../math/representation/standardId';
import type { StandardPresentation } from '../math/representation/contracts';
import {
  getNextFeasibleBucket,
  getSelectablePartitionsForLengthRank,
  getValidRanksForLength,
  isPartitionFeasible,
  isPartitionKnownEmpty,
  parseMultiplicities,
} from '../math/enumeration/enumerate';
import { CLASSIFICATION_NOTICES } from '../math/invariants/invariants';
import {
  buildBrowseHref,
  buildGroupHref,
  buildStatsHref,
  navigateTo,
} from '../state/router';
import { useWorkbench } from '../state/workbenchContext';
import {
  cancelActiveMathWorker,
  computeGlobalBucketOffset,
  enumerateFilteredChunk,
  type BrowseFilterMode,
} from '../workers/workerClient';

const CHUNK_SIZE = 50;
const BASE_LENGTHS = Array.from({ length: 19 }, (_, i) => i + 2); // 2..20

interface BrowseRow {
  presentation: StandardPresentation;
  /** 1-based global enumeration index (or 1-based relative index when isRelativeNumber is true). */
  displayNumber: number;
  isRelativeNumber: boolean;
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
  /** Exact 0-based global offset of startBucket, or null when using relative numbering. */
  globalBaseOffset: number | null;
  /** Total presentations scanned from startBucket across all previous chunks & buckets. */
  relativeOffset: number;
  changeKind: ChangeKind;
  exhausted: boolean;
}

interface BrowseStreamProgress {
  rank: number;
  partition: number[];
  scanned: number;
  skipped: number;
  matched: number;
  elapsedMs: number;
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
  const { store, storeReady, wordStyle, graphVersion } = useWorkbench();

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
  const [streamProgress, setStreamProgress] = useState<BrowseStreamProgress | null>(null);
  const [relativeIndexNote, setRelativeIndexNote] = useState<string | null>(null);

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const requestSeqRef = useRef(0);
  const cursorRef = useRef<StreamCursor>({
    totalLength: startBucket.totalLength,
    rank: startBucket.rank,
    partition: startBucket.partition,
    offsetInBucket: 0,
    globalBaseOffset: 0,
    relativeOffset: 0,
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
  }, [filterMode, store, storeReady, graphVersion]);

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
      let cursor: StreamCursor;

      if (reset) {
        setStreamProgress({
          rank: startBucket.rank,
          partition: startBucket.partition,
          scanned: 0,
          skipped: 0,
          matched: 0,
          elapsedMs: 0,
        });
        const offsetInfo = await computeGlobalBucketOffset(startBucket);
        if (seq !== requestSeqRef.current) return;
        setRelativeIndexNote(
          offsetInfo.globalOffset === null
            ? offsetInfo.reason ??
                'Using relative numbering (+1, +2, …) from this jump point.'
            : null
        );
        cursor = {
          totalLength: startBucket.totalLength,
          rank: startBucket.rank,
          partition: startBucket.partition,
          offsetInBucket: 0,
          globalBaseOffset: offsetInfo.globalOffset,
          relativeOffset: 0,
          changeKind: 'start',
          exhausted: false,
        };
        cursorRef.current = cursor;
      } else {
        cursor = { ...cursorRef.current };
      }

      let collected = 0;
      let scannedInBatch = 0;

      const appendSectionUpdate = (
        c: StreamCursor,
        newRows: BrowseRow[],
        opts?: {
          isNonTrivialEmpty?: boolean;
          finished?: boolean;
          guardrailError?: string;
        }
      ) => {
        const key = makeBucketKey(c.totalLength, c.rank, c.partition);
        setSections((prev) => {
          const next = prev.slice();
          const idx = next.findIndex((s) => s.bucketKey === key);
          if (idx !== -1) {
            const existing = next[idx];
            next[idx] = {
              ...existing,
              rows: newRows.length > 0 ? [...existing.rows, ...newRows] : existing.rows,
              isNonTrivialEmpty:
                existing.isNonTrivialEmpty || Boolean(opts?.isNonTrivialEmpty),
              finished: existing.finished || Boolean(opts?.finished),
              guardrailError: opts?.guardrailError ?? existing.guardrailError,
            };
          } else {
            next.push({
              bucketKey: key,
              totalLength: c.totalLength,
              rank: c.rank,
              partition: c.partition,
              changeKind: c.changeKind,
              rows: newRows,
              isNonTrivialEmpty: Boolean(opts?.isNonTrivialEmpty),
              finished: Boolean(opts?.finished),
              guardrailError: opts?.guardrailError,
            });
          }
          return next;
        });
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
          globalBaseOffset: c.globalBaseOffset,
          relativeOffset: c.relativeOffset,
          changeKind: next.changedLength
            ? 'length'
            : next.changedRank
              ? 'rank'
              : 'partition',
          exhausted: false,
        };
      };

      try {
        while (!cursor.exhausted && collected < CHUNK_SIZE) {
          // Fast path: non-trivially feasible partition known to have 0 presentations
          if (
            cursor.offsetInBucket === 0 &&
            cursor.partition.length > 0 &&
            isPartitionKnownEmpty(cursor.rank, cursor.partition)
          ) {
            if (activeFilter.mode === 'all') {
              appendSectionUpdate(cursor, [], {
                isNonTrivialEmpty: true,
                finished: true,
              });
            }
            cursor = advanceToNextBucket(cursor);
            cursorRef.current = cursor;
            continue;
          }

          setStreamProgress({
            rank: cursor.rank,
            partition: cursor.partition,
            scanned: scannedInBatch,
            skipped: Math.max(0, scannedInBatch - collected),
            matched: collected,
            elapsedMs: performance.now() - t0,
          });

          const scannedBeforeChunk = scannedInBatch;
          const matchedBeforeChunk = collected;
          const activeRank = cursor.rank;
          const activePartition = cursor.partition;

          const res = await enumerateFilteredChunk(
            { maxgen: cursor.rank, partition: cursor.partition },
            cursor.offsetInBucket,
            CHUNK_SIZE - collected,
            activeFilter,
            4000,
            (ev) => {
              if (seq !== requestSeqRef.current) return;
              const liveScanned = scannedBeforeChunk + ev.scannedCount;
              const liveMatched = matchedBeforeChunk + ev.matchedCount;
              setStreamProgress({
                rank: activeRank,
                partition: activePartition,
                scanned: liveScanned,
                skipped: Math.max(0, liveScanned - liveMatched),
                matched: liveMatched,
                elapsedMs: performance.now() - t0,
              });
            }
          );
          if (seq !== requestSeqRef.current) return;

          if (res.blockedByGuardrail) {
            appendSectionUpdate(cursor, [], {
              guardrailError: res.guardrailReason ?? 'Interactive limit reached',
              finished: true,
            });
            cursor = { ...cursor, exhausted: true };
            cursorRef.current = cursor;
            break;
          }

          const isRelativeNumber = cursor.globalBaseOffset === null;
          const mappedRows: BrowseRow[] = res.items.map((item) => {
            const offsetFromStart =
              cursor.relativeOffset + (item.index - cursor.offsetInBucket);
            const displayNumber =
              cursor.globalBaseOffset !== null
                ? cursor.globalBaseOffset + offsetFromStart + 1
                : offsetFromStart + 1;
            return {
              presentation: item.presentation,
              displayNumber,
              isRelativeNumber,
            };
          });

          cursor = {
            ...cursor,
            relativeOffset: cursor.relativeOffset + res.scannedCount,
          };
          scannedInBatch += res.scannedCount;
          setTotalScanned((prev) => prev + res.scannedCount);

          const bucketTrulyEmpty =
            cursor.offsetInBucket === 0 &&
            !res.hasMore &&
            res.scannedCount === 0 &&
            mappedRows.length === 0;

          if (bucketTrulyEmpty) {
            if (activeFilter.mode === 'all') {
              appendSectionUpdate(cursor, [], {
                isNonTrivialEmpty: true,
                finished: true,
              });
            }
            cursor = advanceToNextBucket(cursor);
            cursorRef.current = cursor;
            continue;
          }

          if (mappedRows.length > 0) {
            appendSectionUpdate(cursor, mappedRows, { finished: !res.hasMore });
            collected += mappedRows.length;
            setTotalShown((prev) => prev + mappedRows.length);
          }

          setStreamProgress({
            rank: activeRank,
            partition: activePartition,
            scanned: scannedInBatch,
            skipped: Math.max(0, scannedInBatch - collected),
            matched: collected,
            elapsedMs: performance.now() - t0,
          });

          if (res.hasMore) {
            cursor = { ...cursor, offsetInBucket: res.nextCursorIndex };
            cursorRef.current = cursor;
          } else {
            cursor = advanceToNextBucket(cursor);
            cursorRef.current = cursor;
          }
        }

        if (seq !== requestSeqRef.current) return;

        cursorRef.current = cursor;
        setLastChunkMs(performance.now() - t0);
        setHasMore(!cursor.exhausted);
      } catch {
        // Cancelled by user or route change
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
          setStreamProgress(null);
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
    return () => {
      requestSeqRef.current++;
      cancelActiveMathWorker();
    };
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
    return (
      <>
        <span className="stream-divider-label">
          <span>Rank {sec.rank}</span>
          <span aria-hidden="true">·</span>
          <PartitionPictogram
            partition={sec.partition}
            cellSize={5.5}
            gap={1.5}
            tooltipPrefix={`Rank ${sec.rank}`}
          />
        </span>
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

          <div className="selector-field muted">
            <span>Partition</span>
            <PartitionPicker
              partitions={selectablePartitions}
              selectedKey={controlPartKey}
              onChange={handlePartitionJump}
            />
          </div>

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
                requestSeqRef.current++;
                cancelActiveMathWorker();
                setLoading(false);
                setStreamProgress(null);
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
            Showing <strong>{totalShown.toLocaleString()}</strong>
            {filterMode !== 'all' &&
              ` matching (${totalScanned.toLocaleString()} scanned, ${Math.max(
                0,
                totalScanned - totalShown
              ).toLocaleString()} skipped)`}
            {hasMore ? '+' : ''}
          </div>
          {relativeIndexNote && (
            <div className="muted" style={{ fontSize: '0.8rem' }}>
              {relativeIndexNote}
            </div>
          )}
        </div>

        {!loading && sections.length === 0 ? (
          <div className="alert alert-info">
            No matching presentations found
            {hasMore ? ' yet — scroll or click Load More to continue.' : '.'}
          </div>
        ) : (
          sections.map((sec) => (
            <div key={sec.bucketKey} className="stream-section">
              <div
                className={
                  sec.isNonTrivialEmpty
                    ? 'stream-divider stream-divider-empty'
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
                        <span className="math-id">
                          {row.isRelativeNumber
                            ? `+${row.displayNumber}`
                            : `#${row.displayNumber}`}
                        </span>
                        <div className="math-expr" style={{ fontSize: '0.96rem' }}>
                          {formatStandardPresentation(row.presentation, wordStyle)}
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
          <div className="stream-progress-bar">
            <div className="muted">
              {streamProgress ? (
                <>
                  Scanning{' '}
                  <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', verticalAlign: 'middle' }}>
                    <span>Rank {streamProgress.rank} ·</span>
                    <PartitionPictogram
                      partition={streamProgress.partition}
                      cellSize={5}
                      gap={1.4}
                    />
                  </strong>
                  {' — '}
                  {streamProgress.scanned.toLocaleString()} scanned
                  {filterMode !== 'all' && (
                    <>
                      {' · '}
                      {streamProgress.skipped.toLocaleString()} skipped
                      {' · '}
                      {streamProgress.matched.toLocaleString()} matched
                    </>
                  )}
                  {' · '}
                  {(streamProgress.elapsedMs / 1000).toFixed(1)}s
                </>
              ) : (
                'Streaming…'
              )}
            </div>
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => {
                requestSeqRef.current++;
                cancelActiveMathWorker();
                setLoading(false);
                setStreamProgress(null);
              }}
            >
              Cancel
            </button>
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
