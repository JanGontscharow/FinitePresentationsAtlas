import {
  ALGORITHM_DOCS,
  getAlgorithmDoc,
  getDecidabilityBadgeClass,
  getPropertyDoc,
} from '../data/knowledgeCatalog';
import { buildAlgorithmHref, buildPropertyHref } from '../state/router';

export function AlgorithmPage({ id }: { id: string }) {
  const doc = getAlgorithmDoc(id);

  if (!doc) {
    return (
      <div className="alert alert-error">
        <strong>Unknown algorithm or proof method:</strong> <code>{id}</code>
        <div style={{ marginTop: '0.6rem' }}>
          <a href="#/docs" className="btn btn-sm">
            ← Back to Docs &amp; Reference
          </a>
        </div>
      </div>
    );
  }

  const properties = doc.propertyIds
    .map((pid) => getPropertyDoc(pid))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  const relatedAlgorithms = doc.relatedAlgorithmIds
    .map((aid) => getAlgorithmDoc(aid))
    .filter((a): a is NonNullable<typeof a> => Boolean(a));

  return (
    <div>
      <section className="card">
        <div className="flex-between" style={{ alignItems: 'flex-start', gap: '1rem' }}>
          <div>
            <div className="muted" style={{ fontSize: '0.8rem', marginBottom: 4 }}>
              ALGORITHM · {doc.category.toUpperCase()}
            </div>
            <h1 style={{ margin: '0 0 0.45rem', fontSize: '1.5rem' }}>{doc.name}</h1>
            <p className="muted" style={{ margin: 0 }}>
              {doc.summary}
            </p>
          </div>
          <div className="flex-row">
            <span
              className={`badge ${
                doc.implementedInAtlas ? 'badge-true' : 'badge-info'
              }`}
            >
              {doc.implementedInAtlas ? 'Implemented in Atlas' : 'Classical Reference'}
            </span>
            <a href="#/docs" className="btn btn-sm">
              All Docs
            </a>
          </div>
        </div>
      </section>

      <div className="grid-2">
        <section className="card">
          <h2 className="card-title">How It Works</h2>
          <ol style={{ margin: 0, paddingLeft: '1.25rem' }}>
            {doc.howItWorks.map((step, idx) => (
              <li key={idx} style={{ marginBottom: '0.5rem' }}>
                {step}
              </li>
            ))}
          </ol>
        </section>

        <section className="card">
          <h2 className="card-title">Scope, Complexity &amp; Limits</h2>
          <p style={{ marginTop: 0 }}>{doc.complexityAndLimits}</p>
          {doc.aliases.length > 0 && (
            <div style={{ marginTop: '0.85rem' }}>
              <div className="muted" style={{ fontSize: '0.78rem', marginBottom: 4 }}>
                Certificate / proof-method identifiers:
              </div>
              <div className="chips" style={{ marginTop: 0 }}>
                {doc.aliases.map((alias) => (
                  <code key={alias} className="badge">
                    {alias}
                  </code>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      <section className="card">
        <h2 className="card-title">
          Properties &amp; Invariants Informed ({properties.length})
        </h2>
        {properties.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            General-purpose presentation algorithm across the Atlas.
          </p>
        ) : (
          <div className="grid-cards">
            {properties.map((prop) => (
              <a
                key={prop.id}
                href={buildPropertyHref(prop.id)}
                className="browse-item knowledge-card"
              >
                <div className="flex-between" style={{ width: '100%' }}>
                  <strong>{prop.label}</strong>
                  <span
                    className={`badge ${getDecidabilityBadgeClass(prop.decidability)}`}
                  >
                    {prop.decidability}
                  </span>
                </div>
                <div className="muted" style={{ fontSize: '0.84rem' }}>
                  {prop.summary}
                </div>
              </a>
            ))}
          </div>
        )}
      </section>

      {relatedAlgorithms.length > 0 && (
        <section className="card">
          <h2 className="card-title">Related Algorithms</h2>
          <div className="chips" style={{ marginTop: 0 }}>
            {relatedAlgorithms.map((algo) => (
              <a
                key={algo.id}
                href={buildAlgorithmHref(algo.id)}
                className="chip"
              >
                {algo.shortName}
              </a>
            ))}
          </div>
        </section>
      )}

      <section className="card">
        <details>
          <summary>All algorithms ({ALGORITHM_DOCS.length})</summary>
          <div className="chips" style={{ marginTop: '0.65rem' }}>
            {ALGORITHM_DOCS.map((algo) => (
              <a
                key={algo.id}
                href={buildAlgorithmHref(algo.id)}
                className={`chip ${algo.id === doc.id ? 'chip-active' : ''}`}
              >
                {algo.shortName}
              </a>
            ))}
          </div>
        </details>
      </section>
    </div>
  );
}
