import { useEffect, useMemo, useState } from 'react';
import { formatCanonicalPresentation } from '../math/canonicalId';
import type { CanonicalPresentation } from '../math/contracts';
import { integerPartitions, isPartitionFeasible } from '../math/enumerate';
import {
  computeSampleStatistics,
  type SampleEfficiencyStats,
} from '../math/statistics';
import { buildBrowseHref, buildGroupHref } from '../state/router';
import { useWorkbench } from '../state/workbenchContext';
import {
  cancelActiveMathWorker,
  samplePresentationRange,
} from '../workers/workerClient';

const RANKS = [1, 2, 3, 4, 5, 6, 7, 8];

interface StatisticsPageProps {
  initialRank?: number;
  initialPartition?: number[];
  initialTotalLength?: number;
}

function getFeasiblePartitions(rank: number, maxLen = 16): Array<{
  totalLength: number;
  partition: number[];
  key: string;
}> {
  const minLen = Math.max(2, 2 * rank);
  const out: Array<{ totalLength: number; partition: number[]; key: string }> = [];
  for (let len = minLen; len <= Math.max(minLen + 6, maxLen); len++) {
    for (const part of integerPartitions(len)) {
      if (isPartitionFeasible(rank, part)) {
        out.push({ totalLength: len, partition: part, key: part.join('-') });
      }
    }
  }
  return out;
}

function formatPct(x: number): string {
  return `${(x * 100).toFixed(1)}%`;
}

export function StatisticsPage({
  initialRank,
  initialPartition,
  initialTotalLength,
}: StatisticsPageProps) {
  const { store, wordStyle, graphVersion } = useWorkbench();

  const [scopeMode, setScopeMode] = useState<'partition' | 'totalLength'>(
    initialPartition && initialPartition.length > 0 ? 'partition' : 'partition'
  );
  const [rank, setRank] = useState(initialRank ?? 2);
  const partitionOptions = useMemo(() => getFeasiblePartitions(rank, 14), [rank]);

  const [partKey, setPartKey] = useState(
    initialPartition && initialPartition.length > 0
      ? initialPartition.join('-')
      : '8'
  );
  const [totalLength, setTotalLength] = useState(initialTotalLength ?? 8);

  const [sampleMode, setSampleMode] = useState<'firstN' | 'range'>('firstN');
  const [firstN, setFirstN] = useState(100);
  const [rangeStart, setRangeStart] = useState(1);
  const [rangeEnd, setRangeEnd] = useState(100);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sampleItems, setSampleItems] = useState<CanonicalPresentation[]>([]);
  const [sampleHasMore, setSampleHasMore] = useState(false);
  const [stats, setStats] = useState<SampleEfficiencyStats | null>(null);

  const activePart =
    partitionOptions.find((p) => p.key === partKey) ?? partitionOptions[0];

  const handleRankChange = (nextRank: number) => {
    setRank(nextRank);
    const nextOpts = getFeasiblePartitions(nextRank, 14);
    if (nextOpts.length > 0) setPartKey(nextOpts[0].key);
    setTotalLength(Math.max(2 * nextRank, totalLength));
  };

  const runAnalysis = async () => {
    setBusy(true);
    setError(null);
    try {
      const startIndex = sampleMode === 'firstN' ? 0 : Math.max(0, rangeStart - 1);
      const count =
        sampleMode === 'firstN'
          ? Math.max(1, Math.min(5000, firstN))
          : Math.max(1, Math.min(5000, rangeEnd - rangeStart + 1));

      const res = await samplePresentationRange({
        maxgen: rank,
        partition:
          scopeMode === 'partition' && activePart ? activePart.partition : undefined,
        totalLength: scopeMode === 'totalLength' ? totalLength : undefined,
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

  return (
    <div>
      <section className="card">
        <div className="flex-between" style={{ marginBottom: '0.75rem' }}>
          <h1 style={{ margin: 0, fontSize: '1.4rem' }}>
            Enumeration Statistics &amp; Efficiency Bounds
          </h1>
          {scopeMode === 'partition' && activePart && (
            <a
              href={buildBrowseHref(rank, activePart.partition)}
              className="btn btn-sm"
            >
              Browse This Partition →
            </a>
          )}
        </div>

        <div className="flex-row" style={{ gap: '0.75rem', marginBottom: '0.75rem' }}>
          <label className="muted">
            Scope:{' '}
            <select
              className="select"
              style={{ width: 165, display: 'inline-block' }}
              value={scopeMode}
              onChange={(e) =>
                setScopeMode(e.target.value as 'partition' | 'totalLength')
              }
            >
              <option value="partition">Single Partition</option>
              <option value="totalLength">All Partitions of Length L</option>
            </select>
          </label>

          <label className="muted">
            Rank:{' '}
            <select
              className="select"
              style={{ width: 90, display: 'inline-block' }}
              value={rank}
              onChange={(e) => handleRankChange(Number(e.target.value))}
            >
              {RANKS.map((r) => (
                <option key={r} value={r}>
                  r = {r}
                </option>
              ))}
            </select>
          </label>

          {scopeMode === 'partition' ? (
            <label className="muted">
              Partition:{' '}
              <select
                className="select"
                style={{ width: 200, display: 'inline-block' }}
                value={activePart?.key ?? ''}
                onChange={(e) => setPartKey(e.target.value)}
              >
                {partitionOptions.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    L={opt.totalLength} · ({opt.partition.join(', ')})
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="muted">
              Total length L:{' '}
              <select
                className="select"
                style={{ width: 90, display: 'inline-block' }}
                value={totalLength}
                onChange={(e) => setTotalLength(Number(e.target.value))}
              >
                {Array.from({ length: 15 }, (_, i) => Math.max(2, 2 * rank) + i)
                  .filter((l) => l <= 20)
                  .map((l) => (
                    <option key={l} value={l}>
                      L = {l}
                    </option>
                  ))}
              </select>
            </label>
          )}
        </div>

        <div className="flex-row" style={{ gap: '0.75rem' }}>
          <label className="muted">
            Sample:{' '}
            <select
              className="select"
              style={{ width: 145, display: 'inline-block' }}
              value={sampleMode}
              onChange={(e) => setSampleMode(e.target.value as 'firstN' | 'range')}
            >
              <option value="firstN">First N entries</option>
              <option value="range">Index range [a, b]</option>
            </select>
          </label>

          {sampleMode === 'firstN' ? (
            <label className="muted">
              N:{' '}
              <input
                type="number"
                className="input"
                style={{ width: 95, display: 'inline-block' }}
                min={1}
                max={5000}
                value={firstN}
                onChange={(e) => setFirstN(Number(e.target.value) || 50)}
              />
            </label>
          ) : (
            <>
              <label className="muted">
                From #:{' '}
                <input
                  type="number"
                  className="input"
                  style={{ width: 85, display: 'inline-block' }}
                  min={1}
                  value={rangeStart}
                  onChange={(e) => setRangeStart(Number(e.target.value) || 1)}
                />
              </label>
              <label className="muted">
                To #:{' '}
                <input
                  type="number"
                  className="input"
                  style={{ width: 85, display: 'inline-block' }}
                  min={rangeStart}
                  value={rangeEnd}
                  onChange={(e) => setRangeEnd(Number(e.target.value) || rangeStart)}
                />
              </label>
            </>
          )}

          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => void runAnalysis()}
          >
            {busy ? 'Analyzing...' : 'Run Statistics'}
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
          No presentations exist in the selected scope/range.
        </div>
      )}

      {stats && stats.sampleSize > 0 && (
        <>
          <section className="card">
            <div className="flex-between" style={{ marginBottom: '0.5rem' }}>
              <h2 className="card-title" style={{ margin: 0 }}>
                Enumeration Efficiency η = G_true / N
              </h2>
              <span className={`badge ${stats.isExact ? 'badge-true' : 'badge-info'}`}>
                {stats.isExact
                  ? `Exact: ${formatPct(stats.efficiencyMin)}`
                  : `Bound: ${formatPct(stats.efficiencyMin)} – ${formatPct(stats.efficiencyMax)}`}
              </span>
            </div>

            <div className="efficiency-track" aria-label="Enumeration efficiency bounds">
              <div
                className="efficiency-lower"
                style={{ width: `${stats.efficiencyMin * 100}%` }}
                title={`Lower bound η_min = ${formatPct(stats.efficiencyMin)}`}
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

            <div className="flex-between muted" style={{ fontSize: '0.82rem', marginBottom: '1rem' }}>
              <span>
                <strong>Lower bound (green):</strong> {stats.provablyDistinctCount} /{' '}
                {stats.sampleSize} = {formatPct(stats.efficiencyMin)} (provably distinct by
                SNF abelianization + proven invariants)
              </span>
              <span>
                <strong>Upper bound (blue):</strong> {stats.knownClassCount} /{' '}
                {stats.sampleSize} = {formatPct(stats.efficiencyMax)} (distinct known
                isomorphism classes)
              </span>
            </div>

            <div className="stat-grid">
              <div className="stat-box">
                <div className="stat-label">Sampled (N)</div>
                <div className="stat-value">
                  {stats.sampleSize}
                  {sampleHasMore ? '+' : ''}
                </div>
              </div>
              <div className="stat-box">
                <div className="stat-label">Provably Distinct (I)</div>
                <div className="stat-value">{stats.provablyDistinctCount}</div>
              </div>
              <div className="stat-box">
                <div className="stat-label">Known Classes (C)</div>
                <div className="stat-value">{stats.knownClassCount}</div>
              </div>
              <div className="stat-box">
                <div className="stat-label">Perfect / Infinite</div>
                <div className="stat-value">
                  {stats.perfectCount} / {stats.provablyInfiniteCount}
                </div>
              </div>
              <div className="stat-box">
                <div className="stat-label">Speed (Enum + SNF)</div>
                <div className="stat-value">
                  {stats.timing.msPerPresentation.toFixed(2)} ms
                </div>
                <div className="muted" style={{ fontSize: '0.75rem' }}>
                  enum {stats.timing.enumerationMs.toFixed(1)}ms · SNF{' '}
                  {stats.timing.analysisMs.toFixed(1)}ms
                </div>
              </div>
            </div>
          </section>

          <div className="grid-2">
            <section className="card">
              <h2 className="card-title">
                Abelianization Distribution ({stats.abelianizationDistribution.length}{' '}
                distinct)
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
              <h2 className="card-title">Merged Classes in Sample</h2>
              {stats.mergedClassesInSample.length === 0 ? (
                <p className="muted">
                  No presentations within this sample are currently linked to each other in
                  the Atlas graph. As you prove isomorphisms, the upper bound{' '}
                  <code>C/N</code> tightens toward the true efficiency.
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
                      <strong>{cls.membersInSample.length} presentations merged</strong>
                      <span className="badge">Ab: {cls.abelianization}</span>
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
                Inspect sampled presentations ({sampleItems.length})
              </summary>
              <div className="grid-cards" style={{ marginTop: '0.75rem' }}>
                {sampleItems.slice(0, 120).map((cp, i) => (
                  <a
                    key={cp.id}
                    href={buildGroupHref(cp.id)}
                    className="browse-item"
                  >
                    <span className="math-id">
                      #{(sampleMode === 'range' ? rangeStart - 1 : 0) + i + 1} · {cp.id}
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
