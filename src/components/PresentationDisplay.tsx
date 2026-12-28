import { useState } from 'react';
import { formatStandardPresentation } from '../math/representation/standardId';
import type { StandardPresentation } from '../math/representation/contracts';
import { buildGroupHref } from '../state/router';
import { useWorkbench } from '../state/workbenchContext';

interface PresentationDisplayProps {
  presentation: StandardPresentation;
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

  const formatted = formatStandardPresentation(presentation, wordStyle);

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
      <div className="flex-row" style={{ gap: '0.65rem' }}>
        <span className="math-expr" style={{ fontSize: '1.15rem' }}>
          {formatted}
        </span>
        {showCopyId && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleCopy}
            title="Copy standard ID"
          >
            {copied ? 'Copied!' : `ID: ${presentation.id}`}
          </button>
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
                  : formatStandardPresentation(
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
