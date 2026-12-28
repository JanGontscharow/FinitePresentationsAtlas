import type { InvariantConflict } from '../math/invariants/invariants';

interface ConflictWarningBannerProps {
  conflicts: readonly InvariantConflict[];
}

export function ConflictWarningBanner({ conflicts }: ConflictWarningBannerProps) {
  if (conflicts.length === 0) return null;

  return (
    <div className="alert alert-error" role="alert">
      <strong>Invariant Conflict Detected — Groups Cannot Be Isomorphic</strong>
      <ul style={{ margin: '0.4rem 0 0', paddingLeft: '1.25rem' }}>
        {conflicts.map((c, idx) => (
          <li key={`${c.property}-${idx}`}>{c.message}</li>
        ))}
      </ul>
    </div>
  );
}
