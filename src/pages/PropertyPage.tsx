import {
  getAlgorithmDoc,
  getDecidabilityBadgeClass,
  getPropertyDoc,
  PROPERTY_DOCS,
} from '../data/knowledgeCatalog';
import { buildAlgorithmHref, buildPropertyHref } from '../state/router';

export function PropertyPage({ id }: { id: string }) {
  const doc = getPropertyDoc(id);

  if (!doc) {
    return (
      <div className="alert alert-error">
        <strong>Unknown property:</strong> <code>{id}</code>
        <div style={{ marginTop: '0.6rem' }}>
          <a href="#/docs" className="btn btn-sm">
            ← Back to Docs &amp; Reference
          </a>
        </div>
      </div>
    );
  }

  const algorithms = doc.algorithmIds
    .map((aid) => getAlgorithmDoc(aid))
    .filter((a): a is NonNullable<typeof a> => Boolean(a));

  const relatedProperties = doc.relatedPropertyIds
    .map((pid) => getPropertyDoc(pid))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  return (
    <div>
      <section className="card">
        <div className="flex-between" style={{ alignItems: 'flex-start', gap: '1rem' }}>
          <div>
            <div className="muted" style={{ fontSize: '0.8rem', marginBottom: 4 }}>
              GROUP PROPERTY / INVARIANT
            </div>
            <h1 style={{ margin: '0 0 0.45rem', fontSize: '1.5rem' }}>{doc.label}</h1>
            <p className="muted" style={{ margin: 0 }}>
              {doc.summary}
            </p>
          </div>
          <div className="flex-row">
            <span className={`badge ${getDecidabilityBadgeClass(doc.decidability)}`}>
              {doc.decidability}
            </span>
            <a href="#/docs" className="btn btn-sm">
              All Docs
            </a>
          </div>
        </div>
      </section>

      <div className="grid-2">
        <section className="card">
          <h2 className="card-title">Mathematical Definition</h2>
          <p style={{ marginTop: 0 }}>{doc.definition}</p>
          <h3 style={{ fontSize: '0.96rem', margin: '1rem 0 0.35rem' }}>
            In the Atlas
          </h3>
          <p className="muted" style={{ margin: 0 }}>
            {doc.atlasBehavior}
          </p>
        </section>

        <section className="card">
          <div className="flex-between" style={{ marginBottom: '0.6rem' }}>
            <h2 className="card-title" style={{ margin: 0 }}>
              Decidability
            </h2>
            <span className={`badge ${getDecidabilityBadgeClass(doc.decidability)}`}>
              {doc.decidability}
            </span>
          </div>
          <p style={{ margin: 0 }}>{doc.decidabilityExplanation}</p>
        </section>
      </div>

      <section className="card">
        <h2 className="card-title">Relevant Algorithms ({algorithms.length})</h2>
        {algorithms.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            No algorithms linked yet.
          </p>
        ) : (
          <div className="grid-cards">
            {algorithms.map((algo) => (
              <a
                key={algo.id}
                href={buildAlgorithmHref(algo.id)}
                className="browse-item knowledge-card"
              >
                <div className="flex-between" style={{ width: '100%' }}>
                  <strong>{algo.name}</strong>
                  <span
                    className={`badge ${
                      algo.implementedInAtlas ? 'badge-true' : 'badge-info'
                    }`}
                  >
                    {algo.implementedInAtlas ? 'In Atlas' : 'Reference'}
                  </span>
                </div>
                <div className="muted" style={{ fontSize: '0.84rem' }}>
                  {algo.summary}
                </div>
              </a>
            ))}
          </div>
        )}
      </section>

      {relatedProperties.length > 0 && (
        <section className="card">
          <h2 className="card-title">Related Properties</h2>
          <div className="chips" style={{ marginTop: 0 }}>
            {relatedProperties.map((prop) => (
              <a
                key={prop.id}
                href={buildPropertyHref(prop.id)}
                className="chip"
              >
                {prop.label}
              </a>
            ))}
          </div>
        </section>
      )}

      <section className="card">
        <details>
          <summary>All tracked properties ({PROPERTY_DOCS.length})</summary>
          <div className="chips" style={{ marginTop: '0.65rem' }}>
            {PROPERTY_DOCS.map((prop) => (
              <a
                key={prop.id}
                href={buildPropertyHref(prop.id)}
                className={`chip ${prop.id === doc.id ? 'chip-active' : ''}`}
              >
                {prop.shortName}
              </a>
            ))}
          </div>
        </details>
      </section>
    </div>
  );
}
