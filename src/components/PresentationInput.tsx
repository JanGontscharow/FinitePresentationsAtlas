import React, { useRef, useState } from 'react';
import { letterToString, wordToDisplay } from '../math/representation/alphabet';
import type { StandardizationResult } from '../math/representation/contracts';
import { getMathEngine } from '../math/engine';
import { parsePresentation } from '../math/representation/parser';
import { useWorkbench } from '../state/workbenchContext';

const EXAMPLES = [
  { label: 'ℤ²', value: 'a, b | [a, b]' },
  { label: 'S₃', value: 'r, s | r^3, s^2, srsr' },
  { label: 'B₃', value: 'a, b | aba = bab' },
  { label: 'Q₈', value: 'i, j | i^4, i^2J^2, jiJi' },
  { label: 'D∞', value: 'r, s | s^2, srsr' },
  { label: 'ℤ ∗ C₂ ∗ C₃', value: 'a, b, c | a^2, b^3' },
  { label: 'Abbreviation', value: 'a, b, c | abc, b^2c^3' },
];

interface PresentationInputProps {
  label?: string;
  initialValue?: string;
  buttonText?: string;
  showExamples?: boolean;
  onStandardized: (result: StandardizationResult, rawInput: string) => void;
}

export function PresentationInput({
  label = 'Presentation',
  initialValue = '',
  buttonText = 'Standardize',
  showExamples = true,
  onStandardized,
}: PresentationInputProps) {
  const { wordStyle } = useWorkbench();
  const [text, setText] = useState(initialValue);
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<StandardizationResult | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const runStandardize = (raw: string) => {
    setError(null);
    try {
      const parsed = parsePresentation(raw);
      const res = getMathEngine().standardize(parsed);
      setLastResult(res);
      setFocused(false);
      onStandardized(res, raw);
    } catch (err) {
      setLastResult(null);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runStandardize(text);
  };

  const filteredExamples =
    text.trim().length === 0
      ? EXAMPLES
      : EXAMPLES.filter(
          (ex) =>
            ex.label.toLowerCase().includes(text.trim().toLowerCase()) ||
            ex.value.toLowerCase().includes(text.trim().toLowerCase())
        );

  const showExampleTray = showExamples && (focused || text.trim().length > 0) && filteredExamples.length > 0;

  return (
    <div
      ref={containerRef}
      style={{ position: 'relative' }}
      onBlur={(e) => {
        if (!containerRef.current?.contains(e.relatedTarget as Node | null)) {
          setFocused(false);
        }
      }}
    >
      <form onSubmit={handleSubmit}>
        {label && (
          <label
            style={{ display: 'block', fontWeight: 600, marginBottom: '0.35rem' }}
          >
            {label}
          </label>
        )}
        <div className="input-row">
          <input
            className="input"
            value={text}
            onFocus={() => setFocused(true)}
            onChange={(e) => setText(e.target.value)}
            placeholder="a, b | aba = bab"
            spellCheck={false}
          />
          <button type="submit" className="btn btn-primary">
            {buttonText}
          </button>
        </div>
      </form>

      {showExampleTray && focused && (
        <div className="example-tray" role="listbox" aria-label="Example presentations">
          <div className="muted" style={{ fontSize: '0.76rem', marginBottom: '0.35rem' }}>
            Examples
          </div>
          <div className="chips" style={{ marginTop: 0 }}>
            {filteredExamples.map((ex) => (
              <button
                key={ex.label}
                type="button"
                className="chip"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setText(ex.value);
                  runStandardize(ex.value);
                }}
              >
                <strong>{ex.label}</strong>: {ex.value}
              </button>
            ))}
          </div>
        </div>
      )}

      {error && <div className="alert alert-error">{error}</div>}

      {lastResult && lastResult.eliminatedAbbreviations.length > 0 && (
        <div className="alert alert-info" style={{ marginTop: '0.6rem' }}>
          <strong>Eliminated:</strong>{' '}
          {lastResult.eliminatedAbbreviations
            .map(
              (ab) =>
                `${letterToString(ab.generator, true)} = ${wordToDisplay(
                  ab.replacement,
                  wordStyle
                )}`
            )
            .join(', ')}
        </div>
      )}
    </div>
  );
}
