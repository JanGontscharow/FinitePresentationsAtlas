import { useEffect, useRef, useState } from 'react';
import { IsomorphismForm } from '../components/IsomorphismForm';
import {
  findOpenIsomorphismTasks,
  type OpenIsomorphismTask,
} from '../math/graph/openTasks';
import {
  buildConnectHref,
  buildGroupHref,
  buildIsoHref,
  navigateTo,
} from '../state/router';
import { useWorkbench } from '../state/workbenchContext';

interface ConnectPageProps {
  sourceId?: string;
  targetId?: string;
}

type OpenTaskLengthScope = 'auto' | '8' | '9' | '10' | '11';

interface CachedTaskPool {
  tasks: OpenIsomorphismTask[];
  scannedPresentations: number;
  scannedClasses: number;
}

export function ConnectPage({ sourceId, targetId }: ConnectPageProps) {
  const { store, storeReady, graphVersion, bumpGraphVersion } = useWorkbench();
  const [copiedAll, setCopiedAll] = useState(false);

  const [lengthScope, setLengthScope] = useState<OpenTaskLengthScope>('auto');
  const [taskBusy, setTaskBusy] = useState(false);
  const [taskStatus, setTaskStatus] = useState<string | null>(null);
  const [taskError, setTaskError] = useState<string | null>(null);
  const [activePoolCount, setActivePoolCount] = useState<number>(0);
  const [activeTaskIndex, setActiveTaskIndex] = useState<number | null>(null);
  const [activeTask, setActiveTask] = useState<OpenIsomorphismTask | null>(null);

  const poolCacheRef = useRef<Map<string, CachedTaskPool>>(new Map());
  const scanSeqRef = useRef(0);

  // Clear cached pools when the Atlas graph changes (e.g. after saving a new certificate)
  useEffect(() => {
    poolCacheRef.current.clear();
  }, [graphVersion]);

  const localEdges = storeReady || graphVersion >= 0 ? store.listLocalEdges() : [];

  const loadPoolForScope = async (
    scope: OpenTaskLengthScope
  ): Promise<CachedTaskPool | null> => {
    const cacheKey = `${graphVersion}:${scope}`;
    const cached = poolCacheRef.current.get(cacheKey);
    if (cached) return cached;

    const seq = ++scanSeqRef.current;
    setTaskBusy(true);
    setTaskError(null);
    setTaskStatus('Scanning presentations for unknown-status pairs…');
    try {
      const totalLength = scope === 'auto' ? undefined : Number(scope);
      const res = await findOpenIsomorphismTasks(store, {
        totalLength,
        maxPresentations: scope === 'auto' ? 2200 : 1500,
        maxPairs: 120,
        maxPairsPerClass: 6,
        timeoutMs: 4500,
        shouldAbort: () => seq !== scanSeqRef.current,
        onProgress: (scanned, found) => {
          if (seq === scanSeqRef.current) {
            setTaskStatus(
              `Scanning presentations: ${scanned.toLocaleString()} checked, ${found} open ${
                found === 1 ? 'pair' : 'pairs'
              } found…`
            );
          }
        },
      });
      if (seq !== scanSeqRef.current) return null;

      const entry: CachedTaskPool = {
        tasks: res.tasks,
        scannedPresentations: res.scannedPresentations,
        scannedClasses: res.scannedClasses,
      };
      poolCacheRef.current.set(cacheKey, entry);
      return entry;
    } catch (err) {
      if (seq !== scanSeqRef.current) return null;
      const msg = err instanceof Error ? err.message : String(err);
      if (msg !== 'Cancelled by user') {
        setTaskError(msg);
      }
      return null;
    } finally {
      if (seq === scanSeqRef.current) {
        setTaskBusy(false);
        setTaskStatus(null);
      }
    }
  };

  const handleLoadOpenTask = async (mode: 'next' | 'shuffle') => {
    const pool = await loadPoolForScope(lengthScope);
    if (!pool) return;

    setActivePoolCount(pool.tasks.length);
    if (pool.tasks.length === 0) {
      setActiveTask(null);
      setActiveTaskIndex(null);
      setTaskError(
        lengthScope === 'auto'
          ? 'No unknown-status pairs found within the default scan window.'
          : `No unknown-status pairs found in length ${lengthScope} (${pool.scannedClasses} classes checked — all separated or linked). Try "Auto (smallest first)" or Length 9.`
      );
      return;
    }

    setTaskError(null);
    let nextIdx: number;
    if (mode === 'shuffle') {
      if (pool.tasks.length === 1) {
        nextIdx = 0;
      } else {
        let candidate = Math.floor(Math.random() * pool.tasks.length);
        if (candidate === activeTaskIndex) {
          candidate = (candidate + 1) % pool.tasks.length;
        }
        nextIdx = candidate;
      }
    } else {
      nextIdx =
        activeTaskIndex === null ? 0 : (activeTaskIndex + 1) % pool.tasks.length;
    }

    const chosen = pool.tasks[nextIdx];
    setActiveTaskIndex(nextIdx);
    setActiveTask(chosen);
    navigateTo(buildConnectHref(chosen.sourceId, chosen.targetId));
  };

  const handleScopeChange = (nextScope: OpenTaskLengthScope) => {
    scanSeqRef.current++;
    setTaskBusy(false);
    setTaskStatus(null);
    setTaskError(null);
    setLengthScope(nextScope);
    setActiveTaskIndex(null);
    setActiveTask(null);
    setActivePoolCount(0);
  };

  const handleCopyAll = async () => {
    try {
      await navigator.clipboard.writeText(store.exportLocalEdgesJson());
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div>
      <div style={{ marginBottom: '1rem' }}>
        <h1 style={{ margin: '0 0 0.3rem', fontSize: '1.45rem' }}>
          Verify &amp; Link
        </h1>
        <p className="muted" style={{ margin: 0 }}>
          Pick up an open pair or enter two presentations to define generator
          maps and verify isomorphism certificates locally in your browser.
          Public contributions are not supported yet—saved links stay in your
          browser&apos;s local storage.
        </p>
      </div>

      <section className="card">
        <div className="flex-between" style={{ gap: '0.75rem' }}>
          <div>
            <strong style={{ fontSize: '0.96rem' }}>Open Isomorphism Task</strong>
            <div className="muted" style={{ marginTop: '0.15rem', fontSize: '0.84rem' }}>
              Load a pair of presentations whose isomorphism status is unknown.
            </div>
          </div>

          <div className="flex-row" style={{ gap: '0.5rem' }}>
            <label className="selector-field muted" style={{ fontSize: '0.82rem' }}>
              <span>Length</span>
              <select
                className="select"
                style={{ width: 175, padding: '0.35rem 0.55rem', fontSize: '0.84rem' }}
                value={lengthScope}
                disabled={taskBusy}
                onChange={(e) =>
                  handleScopeChange(e.target.value as OpenTaskLengthScope)
                }
                aria-label="Open task total length filter"
              >
                <option value="auto">Auto (smallest first)</option>
                <option value="8">Total length 8</option>
                <option value="9">Total length 9</option>
                <option value="10">Total length 10</option>
                <option value="11">Total length 11</option>
              </select>
            </label>

            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={taskBusy}
              onClick={() => void handleLoadOpenTask('next')}
            >
              {taskBusy
                ? 'Searching…'
                : activeTask
                  ? 'Next Open Task →'
                  : 'Give Me an Open Task'}
            </button>

            <button
              type="button"
              className="btn btn-sm"
              disabled={taskBusy}
              onClick={() => void handleLoadOpenTask('shuffle')}
              title="Pick a random unknown-status pair from this length scope"
            >
              Shuffle
            </button>
          </div>
        </div>

        {taskBusy && taskStatus && (
          <div className="muted" style={{ marginTop: '0.55rem', fontSize: '0.82rem' }}>
            {taskStatus}
          </div>
        )}

        {taskError && (
          <div className="alert alert-info" style={{ marginTop: '0.6rem', marginBottom: 0 }}>
            {taskError}
          </div>
        )}

        {activeTask && activeTaskIndex !== null && !taskBusy && (
          <div className="open-task-meta muted">
            <span>
              Task #{activeTaskIndex + 1} of {activePoolCount} · G/[G,G] ={' '}
              <code>{activeTask.abelianization}</code> · Lengths{' '}
              {activeTask.sourceLength} &amp; {activeTask.targetLength} ·{' '}
              <a href={buildGroupHref(activeTask.sourceId)}>{activeTask.sourceId}</a> vs{' '}
              <a href={buildGroupHref(activeTask.targetId)}>{activeTask.targetId}</a>
            </span>
          </div>
        )}
      </section>

      <IsomorphismForm initialSourceId={sourceId} initialTargetId={targetId} />

      <section className="card">
        <div className="flex-between" style={{ marginBottom: '0.75rem' }}>
          <h2 className="card-title" style={{ margin: 0 }}>
            Local Browser Drafts ({localEdges.length})
          </h2>
          {localEdges.length > 0 && (
            <button type="button" className="btn btn-sm" onClick={handleCopyAll}>
              {copiedAll ? 'Copied JSON!' : 'Export All Local Drafts (JSON)'}
            </button>
          )}
        </div>

        {localEdges.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Verified isomorphisms you save in this session are stored only in your
            browser&apos;s local storage and merged into your local Atlas views.
            Public contributions are not supported yet; you can still export your
            local drafts as JSON for your own records.
          </p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Isomorphism</th>
                <th>Note</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {localEdges.map((edge) => (
                <tr key={edge.id}>
                  <td className="math-id">
                    <a href={buildIsoHref(edge.sourceId, edge.targetId)}>{edge.id}</a>
                  </td>
                  <td>
                    <a href={buildGroupHref(edge.sourceId)}>{edge.sourceId}</a> ≅{' '}
                    <a href={buildGroupHref(edge.targetId)}>{edge.targetId}</a>
                  </td>
                  <td>{edge.note ?? '—'}</td>
                  <td>
                    <div className="flex-row">
                      <a
                        href={buildIsoHref(edge.sourceId, edge.targetId)}
                        className="btn btn-sm"
                      >
                        View
                      </a>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={async () => {
                          await store.removeLocalEdge(edge.id);
                          bumpGraphVersion();
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
