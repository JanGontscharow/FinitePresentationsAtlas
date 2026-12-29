import { useMemo } from 'react';
import {
  formatProofMethodLabel,
  getAlgorithmDoc,
  getDecidabilityBadgeClass,
  getPropertyDoc,
} from '../data/knowledgeCatalog';
import type { InvariantRecord } from '../math/representation/contracts';
import {
  buildFullInvariantRows,
  type FullInvariantRow,
} from '../math/invariants/invariants';
import { buildAlgorithmHref, buildPropertyHref } from '../state/router';

interface InvariantsTableProps {
  invariants: readonly InvariantRecord[] | null;
  title?: string;
}

function InvariantRow({ row }: { row: FullInvariantRow }) {
  const { catalog, record } = row;
  const propDoc = getPropertyDoc(catalog.property);
  const algoDoc = record.proofMethod
    ? getAlgorithmDoc(record.proofMethod)
    : undefined;
  const isUnknown = record.status === 'Unknown';

  return (
    <tr className={isUnknown ? 'invariant-row-unknown' : undefined}>
      <td style={{ fontWeight: isUnknown ? 500 : 600 }}>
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
        {isUnknown ? (
          <span className="badge">Unknown</span>
        ) : (
          <span
            className={`badge ${
              record.status === 'ProvenTrue' ? 'badge-true' : 'badge-false'
            }`}
          >
            {record.status}
          </span>
        )}
      </td>
      <td>
        {isUnknown ? (
          <div className="muted" style={{ fontSize: '0.8rem' }}>
            <a
              href={propDoc ? buildPropertyHref(propDoc.id) : '#/docs'}
              className={`badge ${getDecidabilityBadgeClass(catalog.decidability)}`}
              style={{ marginRight: 6, fontSize: '0.68rem', textDecoration: 'none' }}
            >
              {catalog.decidability}
            </a>
            <span>{catalog.hint || 'Open for proof submission.'}</span>
          </div>
        ) : (
          <>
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
              <div className="muted" style={{ fontSize: '0.75rem', marginTop: 2 }}>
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
          </>
        )}
      </td>
    </tr>
  );
}

export function InvariantsTable({
  invariants,
  title = 'Invariants',
}: InvariantsTableProps) {
  const invariantGroups = useMemo(
    () => (invariants ? buildFullInvariantRows(invariants) : null),
    [invariants]
  );

  const structuralProvenCount = useMemo(
    () =>
      invariantGroups
        ? invariantGroups.structural.filter((r) => r.record.status !== 'Unknown').length
        : 0,
    [invariantGroups]
  );

  const combinatorialComputedCount = useMemo(
    () =>
      invariantGroups
        ? invariantGroups.combinatorial.filter((r) => r.record.status !== 'Unknown')
            .length
        : 0,
    [invariantGroups]
  );

  return (
    <section className="card">
      <div className="flex-between" style={{ marginBottom: '0.65rem' }}>
        <h2 className="card-title" style={{ margin: 0 }}>
          {title}
        </h2>
        {invariantGroups && (
          <span className="badge badge-info">
            {structuralProvenCount} / {invariantGroups.structural.length} proven
          </span>
        )}
      </div>

      {invariantGroups ? (
        <>
          <table className="table invariants-compact-table">
            <thead>
              <tr>
                <th>Property</th>
                <th>Status</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {invariantGroups.structural.map((row) => (
                <InvariantRow key={row.record.property} row={row} />
              ))}
            </tbody>
          </table>

          {invariantGroups.combinatorial.length > 0 && (
            <details className="combinatorial-invariants-drawer">
              <summary className="combinatorial-invariants-summary">
                <span className="combinatorial-invariants-title">
                  Combinatorial &amp; Distinguishing Invariants
                  <span className="badge" style={{ marginLeft: 8 }}>
                    {combinatorialComputedCount} computed
                  </span>
                </span>
                <span className="muted" style={{ fontSize: '0.78rem', fontWeight: 400 }}>
                  Abelianization, LCS, Alexander, subgroups, Hom counts
                </span>
              </summary>
              <div className="combinatorial-invariants-body">
                <table className="table invariants-compact-table">
                  <thead>
                    <tr>
                      <th>Invariant</th>
                      <th>Status</th>
                      <th>Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invariantGroups.combinatorial.map((row) => (
                      <InvariantRow key={row.record.property} row={row} />
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </>
      ) : (
        <p className="muted">Loading invariants…</p>
      )}
    </section>
  );
}
