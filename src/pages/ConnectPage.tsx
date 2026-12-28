import { useState } from 'react';
import { IsomorphismForm } from '../components/IsomorphismForm';
import { buildGroupHref, buildIsoHref } from '../state/router';
import { useWorkbench } from '../state/workbenchContext';

interface ConnectPageProps {
  sourceId?: string;
  targetId?: string;
}

export function ConnectPage({ sourceId, targetId }: ConnectPageProps) {
  const { store, storeReady, graphVersion, bumpGraphVersion } = useWorkbench();
  const [copiedAll, setCopiedAll] = useState(false);

  const localEdges = storeReady || graphVersion >= 0 ? store.listLocalEdges() : [];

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
      <div className="card">
        <h1 style={{ margin: '0 0 0.35rem', fontSize: '1.45rem' }}>
          Verify &amp; Link Isomorphic Presentations
        </h1>
        <p className="muted" style={{ margin: 0 }}>
          Enter source and target presentations, standardize either side on demand,
          and define mutually inverse generator maps (Φ, Ψ). Maps and certificates
          automatically lift across the commutative square so you can verify on either
          the non-standard or standard presentations and link the standard entries in the Atlas.
        </p>
      </div>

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
            Verified isomorphisms you save in this session are stored in your browser's
            local storage and immediately merged into all Atlas views. You can export
            them as JSON to submit a Pull Request to <code>public/data/connections.json</code>.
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
