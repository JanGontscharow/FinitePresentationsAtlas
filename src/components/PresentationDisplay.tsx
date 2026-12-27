import { useState } from 'react';
import { formatCanonicalPresentation } from '../math/canonicalId';
import type { CanonicalPresentation } from '../math/contracts';
import { buildGroupHref } from '../state/router';
import { useWorkbench } from '../state/workbenchContext';

interface PresentationDisplayProps {
  presentation: CanonicalPresentation;
  showFactors?: boolean;
  showCopyId?: boolean;
}

export function PresentationDisplay({
  presentation,
  showFactors = true,
  showCopyId = true,
}: PresentationDisplayProps) {
  const { wordStyle } = useWorkbench();
  const [copied, setCopied] = useState(false);

  const formatted = formatCanonicalPresentation(presentation, wordStyle);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(presentation.id);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div>
      <div className="flex-row" style={{ gap: '0.65rem', marginBottom: '0.4rem' }}>
        <span className="math-expr" style={{ fontSize: '1.15rem' }}>
          {formatted}
        </span>
        {showCopyId && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleCopy}
            title="Copy canonical ID"
          >
            {copied ? 'Copied!' : `ID: ${presentation.id}`}
          </button>
        )}
      </div>

      <div className="flex-row" style={{ gap: '0.4rem' }}>
        <span className="badge">Rank: {presentation.rank}</span>
        <span className="badge">Total length: {presentation.totalLength}</span>
        {presentation.isTrivial ? (
          <span className="badge badge-true">Trivial Group</span>
        ) : presentation.isConnected ? (
          <span className="badge badge-info">Connected</span>
        ) : (
          <span className="badge badge-warn">
            Free Product ({presentation.components.length} factors)
          </span>
        )}
      </div>

      {showFactors && !presentation.isConnected && presentation.components.length > 1 && (
        <div style={{ marginTop: '0.6rem', fontSize: '0.9rem' }}>
          <span className="muted">Free product factors: </span>
          {presentation.components.map((comp, idx) => (
            <span key={`${comp.id}-${idx}`}>
              {idx > 0 && ' ∗ '}
              <a href={buildGroupHref(comp.id)} className="math-expr" style={{ fontSize: '0.88rem' }}>
                {comp.rank === 1 && comp.relators.length === 0
                  ? 'ℤ'
                  : formatCanonicalPresentation(
                      {
                        id: comp.id,
                        isTrivial: false,
                        isConnected: true,
                        components: [comp],
                        rank: comp.rank,
                        totalLength: comp.totalLength,
                      },
                      wordStyle
                    )}
              </a>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
