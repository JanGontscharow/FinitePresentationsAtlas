import { useMemo, useState } from 'react';
import {
  formatProofMethodLabel,
  getAlgorithmDoc,
  getDecidabilityBadgeClass,
  getPropertyDoc,
} from '../data/knowledgeCatalog';
import type { InvariantRecord } from '../math/representation/contracts';
import { buildFullInvariantRows } from '../math/invariants/invariants';
import { buildAlgorithmHref, buildPropertyHref } from '../state/router';

interface InvariantsTableProps {
  invariants: readonly InvariantRecord[] | null;
  title?: string;
}

export function InvariantsTable({
  invariants,
  title = 'Invariants',
}: InvariantsTableProps) {
  const [showUnknown, setShowUnknown] = useState(false);

  const invariantGroups = useMemo(
    () => (invariants ? buildFullInvariantRows(invariants) : null),
    [invariants]
  );

  return (
    <section className="card">
      <div className="flex-between" style={{ marginBottom: '0.65rem' }}>
        <h2 className="card-title" style={{ margin: 0 }}>
          {title}
        </h2>
        {invariantGroups && invariantGroups.unknown.length > 0 && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setShowUnknown((v) => !v)}
          >
            {showUnknown
              ? `Hide ${invariantGroups.unknown.length} unknown`
              : `Show ${invariantGroups.unknown.length} unknown`}
          </button>
        )}
      </div>

      {invariantGroups ? (
        <table className="table">
          <thead>
            <tr>
              <th>Property</th>
              <th>Status</th>
              <th>Value</th>
            </tr>
          </thead>
          <tbody>
            {invariantGroups.known.map(({ catalog, record }) => {
              const propDoc = getPropertyDoc(catalog.property);
              const algoDoc = record.proofMethod
                ? getAlgorithmDoc(record.proofMethod)
                : undefined;

              return (
                <tr key={record.property}>
                  <td style={{ fontWeight: 600 }}>
                    {propDoc ? (
                      <a
                        href={buildPropertyHref(propDoc.id)}
                        className="knowledge-link"
                        title={`${propDoc.decidability}: ${propDoc.summary}`}
                      >
                        {catalog.label}
                      </a>
                    ) : (
                      catalog.label
                    )}
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        record.status === 'ProvenTrue' ? 'badge-true' : 'badge-false'
                      }`}
                    >
                      {record.status}
                    </span>
                  </td>
                  <td>
                    {record.value && record.value.length > 140 ? (
                      <details className="invariant-details">
                        <summary>
                          <span className="invariant-value">
                            {record.value.slice(0, 96)}…
                          </span>
                        </summary>
                        <div className="invariant-value invariant-value-full">
                          {record.value}
                        </div>
                      </details>
                    ) : (
                      <div className="invariant-value">{record.value ?? '—'}</div>
                    )}
                    {record.proofMethod && (
                      <div className="muted" style={{ fontSize: '0.76rem', marginTop: 2 }}>
                        {algoDoc ? (
                          <a
                            href={buildAlgorithmHref(algoDoc.id)}
                            className="algo-inline-link"
                            title={`Algorithm: ${algoDoc.name} (${record.proofMethod})`}
                          >
                            {formatProofMethodLabel(record.proofMethod)}
                          </a>
                        ) : (
                          record.proofMethod
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}

            {showUnknown &&
              invariantGroups.unknown.map(({ catalog, record }) => {
                const propDoc = getPropertyDoc(catalog.property);
                return (
                  <tr key={record.property} style={{ opacity: 0.9 }}>
                    <td style={{ fontWeight: 550 }}>
                      {propDoc ? (
                        <a
                          href={buildPropertyHref(propDoc.id)}
                          className="knowledge-link"
                          title={`${propDoc.decidability}: ${propDoc.summary}`}
                        >
                          {catalog.label}
                        </a>
                      ) : (
                        catalog.label
                      )}
                    </td>
                    <td>
                      <span className="badge">Unknown</span>
                    </td>
                    <td>
                      <div className="muted" style={{ fontSize: '0.82rem' }}>
                        <a
                          href={propDoc ? buildPropertyHref(propDoc.id) : '#/docs'}
                          className={`badge ${getDecidabilityBadgeClass(catalog.decidability)}`}
                          style={{ marginRight: 6, fontSize: '0.7rem', textDecoration: 'none' }}
                        >
                          {catalog.decidability}
                        </a>
                        {catalog.hint || 'Open for proof submission.'}
                      </div>
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      ) : (
        <p className="muted">Loading invariants…</p>
      )}
    </section>
  );
}
