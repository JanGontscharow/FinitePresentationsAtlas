import { useEffect, useMemo, useState } from 'react';
import { formatCanonicalPresentation } from '../math/canonicalId';
import type { CanonicalPresentation } from '../math/contracts';
import {
  getSelectablePartitionsForLengthRank,
  getValidRanksForLength,
} from '../math/enumerate';
import {
  computeSampleStatistics,
  type SampleEfficiencyStats,
} from '../math/statistics';
import { buildBrowseHref, buildGroupHref } from '../state/router';
import { useWorkbench } from '../state/workbenchContext';
import {
  cancelActiveMathWorker,
  samplePresentationRange,
  type SampleRangeScope,
} from '../workers/workerClient';

const TOTAL_LENGTHS = Array.from({ length: 19 }, (_, i) => i + 2); // 2..20
const MAX_SAMPLE_COUNT = 5000;

interface StatisticsPageProps {
  initialRank?: number;
  initialPartition?: number[];
  initialTotalLength?: number;
}

function formatPct(x: number): string {
  return `${(x * 100).toFixed(1)}%`;
}

function resolveInitialScope(props: StatisticsPageProps): SampleRangeScope {
  if (props.initialPartition && props.initialPartition.length > 0) {
    return 'partition';
  }
  if (props.initialTotalLength && props.initialRank) {
    return 'rankAndLength';
  }
  if (props.initialTotalLength) {
    return 'totalLength';
  }
  return 'global';
}

export function StatisticsPage({
  initialRank,
  initialPartition,
  initialTotalLength,
}: StatisticsPageProps) {
  const { store, wordStyle, graphVersion } = useWorkbench();

  const initialSum =
    initialPartition && initialPartition.length > 0
      ? initialPartition.reduce((s, x) => s + x, 0)
      : undefined;
  const resolvedInitLen = Math.max(2, initialSum ?? initialTotalLength ?? 6);
  const resolvedInitRanks = getValidRanksForLength(resolvedInitLen);
  const resolvedInitRank =
    initialRank && resolvedInitRanks.includes(initialRank)
      ? initialRank
      : resolvedInitRanks[resolvedInitRanks.length - 1] ?? 1;
  const resolvedInitParts = getSelectablePartitionsForLengthRank(
    resolvedInitLen,
    resolvedInitRank
  );
  const resolvedInitPartKey =
    initialPartition && initialPartition.length > 0
      ? initialPartition.join('-')
      : resolvedInitParts[0]?.join('-') ?? String(resolvedInitLen);

  const [scopeMode, setScopeMode] = useState<SampleRangeScope>(() =>
    resolveInitialScope({ initialRank, initialPartition, initialTotalLength })
  );
  const [totalLength, setTotalLength] = useState(resolvedInitLen);
  const [rank, setRank] = useState(resolvedInitRank);
  const [partKey, setPartKey] = useState(resolvedInitPartKey);

  const [rangeStart, setRangeStart] = useState(1);
  const [rangeEnd, setRangeEnd] = useState(100);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sampleItems, setSampleItems] = useState<CanonicalPresentation[]>([]);
  const [sampleHasMore, setSampleHasMore] = useState(false);
  const [stats, setStats] = useState<SampleEfficiencyStats | null>(null);
  const [appliedStartOffset, setAppliedStartOffset] = useState(0);

  const validRanks = useMemo(
    () => getValidRanksForLength(totalLength),
    [totalLength]
  );
  const effectiveRank = validRanks.includes(rank)
    ? rank
    : validRanks[validRanks.length - 1] ?? 1;

  const selectablePartitions = useMemo(
    () => getSelectablePartitionsForLengthRank(totalLength, effectiveRank),
    [totalLength, effectiveRank]
  );
  const activePart =
    selectablePartitions.find((p) => p.join('-') === partKey) ??
    selectablePartitions[0];

  const handleLengthChange = (nextLen: number) => {
    setTotalLength(nextLen);
    const nextRanks = getValidRanksForLength(nextLen);
    const nextRank = nextRanks.includes(effectiveRank)
      ? effectiveRank
      : nextRanks[nextRanks.length - 1] ?? 1;
    setRank(nextRank);
    const nextParts = getSelectablePartitionsForLengthRank(nextLen, nextRank);
    if (nextParts.length > 0) setPartKey(nextParts[0].join('-'));
  };

  const handleRankChange = (nextRank: number) => {
    setRank(nextRank);
    const nextParts = getSelectablePartitionsForLengthRank(totalLength, nextRank);
    if (nextParts.length > 0) setPartKey(nextParts[0].join('-'));
  };

  const runAnalysis = async () => {
    setBusy(true);
    setError(null);
    try {
      const startIndex =
        scopeMode === 'global' ? Math.max(0, rangeStart - 1) : 0;
      const count =
        scopeMode === 'global'
          ? Math.max(1, Math.min(MAX_SAMPLE_COUNT, rangeEnd - rangeStart + 1))
          : MAX_SAMPLE_COUNT;

      const res = await samplePresentationRange({
        scope: scopeMode,
        totalLength: scopeMode !== 'global' ? totalLength : undefined,
        maxgen:
          scopeMode === 'rankAndLength' || scopeMode === 'partition'
            ? effectiveRank
            : undefined,
        partition:
          scopeMode === 'partition' && activePart ? activePart : undefined,
        startIndex,
        count,
      });

      if (res.blockedByGuardrail) {
        setError(res.guardrailReason ?? 'Scope exceeds limits');
        setStats(null);
        setSampleItems([]);
        return;
      }

      const computed = await computeSampleStatistics(res.items, store, res.elapsedMs);
      setSampleItems(res.items);
      setSampleHasMore(res.hasMore);
      setAppliedStartOffset(startIndex);
      setStats(computed);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  // Run automatically on initial mount or graph updates
  useEffect(() => {
    void runAnalysis();
  }, [graphVersion]);

  const browseJumpHref = useMemo(() => {
    if (scopeMode === 'global') return buildBrowseHref(1, [2]);
    if (scopeMode === 'totalLength') return buildBrowseHref(1, [totalLength]);
    if (scopeMode === 'rankAndLength') {
      const firstPart =
        getSelectablePartitionsForLengthRank(totalLength, effectiveRank)[0] ?? [
          totalLength,
        ];
      return buildBrowseHref(effectiveRank, firstPart);
    }
    return buildBrowseHref(effectiveRank, activePart ?? [totalLength]);
  }, [scopeMode, totalLength, effectiveRank, activePart]);

  return (
    <div>
      <section className="card">
        <div className="flex-between" style={{ marginBottom: '0.75rem' }}>
          <h1 style={{ margin: 0, fontSize: '1.35rem' }}>Statistics</h1>
          <a href={browseJumpHref} className="btn btn-sm">
            Browse →
          </a>
        </div>

        <div className="selector-bar">
          <label className="selector-field muted">
            <span>Range</span>
            <select
              className="select"
              style={{ width: 225 }}
              value={scopeMode}
              onChange={(e) => setScopeMode(e.target.value as SampleRangeScope)}
            >
              <option value="global">Whole enumeration (interval)</option>
              <option value="totalLength">Total length</option>
              <option value="rankAndLength">Length + Rank</option>
              <option value="partition">Length + Rank + Partition</option>
            </select>
          </label>

          {scopeMode === 'global' ? (
            <>
              <label className="selector-field muted">
                <span>From</span>
                <input
                  type="number"
                  className="input"
                  style={{ width: 88 }}
                  min={1}
                  value={rangeStart}
                  onChange={(e) => {
                    const nextStart = Math.max(1, Number(e.target.value) || 1);
                    setRangeStart(nextStart);
                    if (rangeEnd < nextStart) setRangeEnd(nextStart);
                  }}
                />
              </label>
              <label className="selector-field muted">
                <span>To</span>
                <input
                  type="number"
                  className="input"
                  style={{ width: 88 }}
                  min={rangeStart}
                  value={rangeEnd}
                  onChange={(e) =>
                    setRangeEnd(Math.max(rangeStart, Number(e.target.value) || rangeStart))
                  }
                />
              </label>
            </>
          ) : (
            <>
              <label className="selector-field muted">
                <span>Length</span>
                <select
                  className="select"
                  style={{ width: 76 }}
                  value={totalLength}
                  onChange={(e) => handleLengthChange(Number(e.target.value))}
                >
                  {TOTAL_LENGTHS.map((len) => (
                    <option key={len} value={len}>
                      {len}
                    </option>
                  ))}
                </select>
              </label>

              {(scopeMode === 'rankAndLength' || scopeMode === 'partition') && (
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
              )}

              {scopeMode === 'partition' && (
                <label className="selector-field muted">
                  <span>Partition</span>
                  <select
                    className="select"
                    style={{ width: 155 }}
                    value={activePart?.join('-') ?? ''}
                    onChange={(e) => setPartKey(e.target.value)}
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
              )}
            </>
          )}

          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => void runAnalysis()}
          >
            {busy ? 'Analyzing…' : 'Analyze'}
          </button>

          {busy && (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => {
                cancelActiveMathWorker();
                setBusy(false);
              }}
            >
              Cancel
            </button>
          )}
        </div>
      </section>

      {error && <div className="alert alert-error">{error}</div>}

      {stats && stats.sampleSize === 0 && !busy && (
        <div className="alert alert-info">
          No presentations in the selected range.
        </div>
      )}

      {stats && stats.sampleSize > 0 && (
        <>
          <section className="card">
            <div className="efficiency-bar-block">
              <div className="flex-between" style={{ marginBottom: '0.4rem' }}>
                <h2 className="card-title" style={{ margin: 0 }}>
                  Efficiency (η = G_true / N)
                </h2>
                <span className={`badge ${stats.isExact ? 'badge-true' : 'badge-info'}`}>
                  {stats.isExact
                    ? `Exact: ${formatPct(stats.efficiencyMin)}`
                    : `${formatPct(stats.efficiencyMin)} – ${formatPct(stats.efficiencyMax)}`}
                </span>
              </div>

              <div className="efficiency-track" aria-label="Enumeration efficiency bounds">
                <div
                  className="efficiency-lower"
                  style={{ width: `${stats.efficiencyMin * 100}%` }}
                  title={`Lower bound: ${stats.provablyDistinctCount} / ${stats.sampleSize} (${formatPct(stats.efficiencyMin)})`}
                />
                <div
                  className="efficiency-interval"
                  style={{
                    left: `${stats.efficiencyMin * 100}%`,
                    width: `${Math.max(0, stats.efficiencyMax - stats.efficiencyMin) * 100}%`,
                  }}
                  title={`Uncertainty interval [${formatPct(stats.efficiencyMin)}, ${formatPct(stats.efficiencyMax)}]`}
                />
              </div>

              <div className="flex-between muted" style={{ fontSize: '0.82rem' }}>
                <span>
                  Lower: {stats.provablyDistinctCount} / {stats.sampleSize} (
                  {formatPct(stats.efficiencyMin)})
                </span>
                <span>
                  Upper: {stats.knownClassCount} / {stats.sampleSize} (
                  {formatPct(stats.efficiencyMax)})
                </span>
              </div>
            </div>

            <div className="efficiency-bar-block">
              <div className="flex-between" style={{ marginBottom: '0.4rem' }}>
                <h2 className="card-title" style={{ margin: 0 }}>
                  Infinite Groups (up to ≅)
                </h2>
                <span
                  className={`badge ${stats.infiniteShareIsExact ? 'badge-true' : 'badge-info'}`}
                >
                  {stats.infiniteCountIsExact && stats.infiniteShareIsExact
                    ? `Exact: ${stats.infiniteGroupCountMin} (${formatPct(stats.infiniteShareMin)})`
                    : stats.infiniteShareIsExact
                      ? `${stats.infiniteGroupCountMin}–${stats.infiniteGroupCountMax} · ${formatPct(stats.infiniteShareMin)}`
                      : `${stats.infiniteGroupCountMin}–${stats.infiniteGroupCountMax} (${formatPct(stats.infiniteShareMin)} – ${formatPct(stats.infiniteShareMax)})`}
                </span>
              </div>

              <div
                className="efficiency-track"
                aria-label="Infinite groups up to isomorphism bounds"
              >
                <div
                  className="efficiency-lower"
                  style={{ width: `${stats.infiniteShareMin * 100}%` }}
                  title={`Lower bound: ≥ ${stats.infiniteGroupCountMin} distinct infinite groups (${formatPct(stats.infiniteShareMin)})`}
                />
                <div
                  className="efficiency-interval"
                  style={{
                    left: `${stats.infiniteShareMin * 100}%`,
                    width: `${Math.max(0, stats.infiniteShareMax - stats.infiniteShareMin) * 100}%`,
                  }}
                  title={`Uncertainty interval [${formatPct(stats.infiniteShareMin)}, ${formatPct(stats.infiniteShareMax)}]`}
                />
              </div>

              <div className="flex-between muted" style={{ fontSize: '0.82rem' }}>
                <span>
                  Lower: ≥ {stats.infiniteGroupCountMin} distinct infinite (
                  {formatPct(stats.infiniteShareMin)})
                </span>
                <span>
                  Upper: ≤ {stats.infiniteGroupCountMax} infinite (
                  {formatPct(stats.infiniteShareMax)}) · Finite classes:{' '}
                  {stats.finiteGroupCountMin === stats.knownFiniteClassCount
                    ? stats.knownFiniteClassCount
                    : `${stats.finiteGroupCountMin}–${stats.knownFiniteClassCount}`}
                </span>
              </div>
            </div>

            <div className="stat-grid" style={{ marginTop: '1rem', marginBottom: 0 }}>
              <div className="stat-box">
                <div className="stat-label">Sampled (N)</div>
                <div className="stat-value">
                  {stats.sampleSize}
                  {sampleHasMore ? '+' : ''}
                </div>
              </div>
              <div className="stat-box">
                <div className="stat-label">Provably Distinct</div>
                <div className="stat-value">{stats.provablyDistinctCount}</div>
              </div>
              <div className="stat-box">
                <div className="stat-label">Known Classes</div>
                <div className="stat-value">{stats.knownClassCount}</div>
              </div>
              <div className="stat-box">
                <div className="stat-label">Infinite (≅)</div>
                <div className="stat-value">
                  {stats.infiniteCountIsExact
                    ? stats.infiniteGroupCountMin
                    : `${stats.infiniteGroupCountMin}–${stats.infiniteGroupCountMax}`}
                </div>
              </div>
              <div className="stat-box">
                <div className="stat-label">Perfect</div>
                <div className="stat-value">{stats.perfectCount}</div>
              </div>
              <div className="stat-box">
                <div className="stat-label">Speed</div>
                <div className="stat-value">
                  {stats.timing.msPerPresentation.toFixed(2)} ms
                </div>
              </div>
            </div>
          </section>

          <div className="grid-2">
            <section className="card">
              <h2 className="card-title">
                Abelianizations ({stats.abelianizationDistribution.length} distinct)
              </h2>
              <table className="table">
                <thead>
                  <tr>
                    <th>G/[G, G]</th>
                    <th>Count</th>
                    <th>Share</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.abelianizationDistribution.slice(0, 20).map((row) => (
                    <tr key={row.label}>
                      <td style={{ fontFamily: 'var(--mono)', fontWeight: 600 }}>
                        {row.label}
                      </td>
                      <td>{row.count}</td>
                      <td>{formatPct(row.count / stats.sampleSize)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section className="card">
              <h2 className="card-title">Merged Classes</h2>
              {stats.mergedClassesInSample.length === 0 ? (
                <p className="muted">
                  No presentations in this sample are linked yet.
                </p>
              ) : (
                stats.mergedClassesInSample.map((cls) => (
                  <div
                    key={cls.componentId}
                    style={{
                      border: '1px solid var(--border)',
                      borderRadius: 8,
                      padding: '0.65rem',
                      marginBottom: '0.55rem',
                    }}
                  >
                    <div className="flex-between">
                      <strong>{cls.membersInSample.length} merged</strong>
                      <span className="badge">{cls.abelianization}</span>
                    </div>
                    <div className="chips">
                      {cls.membersInSample.map((id) => (
                        <a key={id} href={buildGroupHref(id)} className="chip">
                          {id}
                        </a>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </section>
          </div>

          <section className="card">
            <details>
              <summary>
                Sampled presentations ({sampleItems.length})
              </summary>
              <div className="grid-cards" style={{ marginTop: '0.75rem' }}>
                {sampleItems.slice(0, 120).map((cp, i) => (
                  <a
                    key={cp.id}
                    href={buildGroupHref(cp.id)}
                    className="browse-item"
                  >
                    <span className="math-id">
                      #{appliedStartOffset + i + 1} · {cp.id}
                    </span>
                    <div className="math-expr" style={{ fontSize: '0.9rem' }}>
                      {formatCanonicalPresentation(cp, wordStyle)}
                    </div>
                  </a>
                ))}
              </div>
              {sampleItems.length > 120 && (
                <p className="muted" style={{ marginTop: '0.5rem' }}>
                  Showing first 120 of {sampleItems.length} sampled items.
                </p>
              )}
            </details>
          </section>
        </>
      )}
    </div>
  );
}
