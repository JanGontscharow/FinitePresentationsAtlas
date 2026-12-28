import { useEffect, useMemo, useState } from 'react';
import { letterToString, wordToAscii, wordToDisplay } from '../math/alphabet';
import {
  decodeCanonicalId,
  flattenCanonicalPresentation,
} from '../math/canonicalId';
import type {
  CanonicalPresentation,
  ConjugateProductWitness,
  GeneratorMap,
  IsomorphismCertificate,
  IsomorphismWitnessBundle,
  VerificationResult,
} from '../math/contracts';
import { getMathEngine } from '../math/engine';
import {
  computeDecidableInvariants,
  detectInvariantConflicts,
  type InvariantConflict,
} from '../math/invariants';
import { parseWord } from '../math/parser';
import {
  buildIsomorphismObligations,
  verifyIsomorphismCertificate,
} from '../math/verifyCertificate';
import {
  buildGitHubSubmissionUrl,
  serializeCertificate,
} from '../storage/staticJsonStore';
import { buildIsoHref } from '../state/router';
import { useWorkbench } from '../state/workbenchContext';
import { cancelActiveMathWorker } from '../workers/workerClient';
import { ConflictWarningBanner } from './ConflictWarningBanner';
import { PresentationDisplay } from './PresentationDisplay';
import { PresentationInput } from './PresentationInput';

interface IsomorphismFormProps {
  initialSourceId?: string;
  initialTargetId?: string;
  lockSource?: boolean;
  onSaved?: (cert: IsomorphismCertificate) => void;
}

type ManualFactorDraft = {
  conjugator: string;
  relatorIndex: number;
  sign: 1 | -1;
};

function defaultIdentityMapStrings(rank: number): Record<number, string> {
  const out: Record<number, string> = {};
  for (let g = 1; g <= rank; g++) {
    out[g] = letterToString(g, false);
  }
  return out;
}

export function IsomorphismForm({
  initialSourceId,
  initialTargetId,
  lockSource = false,
  onSaved,
}: IsomorphismFormProps) {
  const { store, bumpGraphVersion, wordStyle, lastNormalized } = useWorkbench();

  const [source, setSource] = useState<CanonicalPresentation | null>(() => {
    if (initialSourceId) {
      try {
        return decodeCanonicalId(initialSourceId);
      } catch {
        return null;
      }
    }
    return lastNormalized?.result.canonical ?? null;
  });

  const [target, setTarget] = useState<CanonicalPresentation | null>(() => {
    if (initialTargetId) {
      try {
        return decodeCanonicalId(initialTargetId);
      } catch {
        return null;
      }
    }
    return null;
  });

  const [phiInputs, setPhiInputs] = useState<Record<number, string>>({});
  const [psiInputs, setPsiInputs] = useState<Record<number, string>>({});
  const [note, setNote] = useState('');
  const [mode, setMode] = useState<'auto' | 'manual'>('auto');
  const [timeoutMs, setTimeoutMs] = useState(4000);
  const [maxRules, setMaxRules] = useState(2500);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<VerificationResult | null>(null);
  const [savedCert, setSavedCert] = useState<IsomorphismCertificate | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<InvariantConflict[]>([]);
  const [copiedJson, setCopiedJson] = useState(false);

  // Manual witness drafts keyed by `${kind}:${index}`
  const [manualDrafts, setManualDrafts] = useState<Record<string, ManualFactorDraft[]>>(
    {}
  );

  // Guard flag so swapping Source <-> Target preserves swapped phi/psi & drafts
  const [skipNextReset, setSkipNextReset] = useState(false);

  const handleSwapSourceTarget = () => {
    if (!source && !target) return;
    setSkipNextReset(true);
    const prevSource = source;
    const prevTarget = target;
    const prevPhi = phiInputs;
    const prevPsi = psiInputs;

    setSource(prevTarget);
    setTarget(prevSource);
    setPhiInputs(prevPsi);
    setPsiInputs(prevPhi);

    // Swap manual witness obligations: phi_relator <-> psi_relator, psi_phi_id <-> phi_psi_id
    setManualDrafts((prev) => {
      const swapped: Record<string, ManualFactorDraft[]> = {};
      for (const [key, val] of Object.entries(prev)) {
        if (key.startsWith('phi_relator:')) {
          swapped[key.replace('phi_relator:', 'psi_relator:')] = val;
        } else if (key.startsWith('psi_relator:')) {
          swapped[key.replace('psi_relator:', 'phi_relator:')] = val;
        } else if (key.startsWith('psi_phi_id:')) {
          swapped[key.replace('psi_phi_id:', 'phi_psi_id:')] = val;
        } else if (key.startsWith('phi_psi_id:')) {
          swapped[key.replace('phi_psi_id:', 'psi_phi_id:')] = val;
        }
      }
      return swapped;
    });

    setResult(null);
    setSavedCert(null);
    setSaveError(null);
  };

  // Sync source/target prop changes
  useEffect(() => {
    if (initialSourceId) {
      try {
        setSource(decodeCanonicalId(initialSourceId));
      } catch {
        // ignore invalid id
      }
    }
  }, [initialSourceId]);

  useEffect(() => {
    if (initialTargetId) {
      try {
        setTarget(decodeCanonicalId(initialTargetId));
      } catch {
        // ignore invalid id
      }
    }
  }, [initialTargetId]);

  // Reset map fields when source/target rank changes (unless swapped)
  useEffect(() => {
    if (skipNextReset) {
      setSkipNextReset(false);
      return;
    }
    if (source) {
      setPhiInputs(defaultIdentityMapStrings(source.rank));
      setResult(null);
      setSavedCert(null);
    }
  }, [source?.id]);

  useEffect(() => {
    if (skipNextReset) {
      setSkipNextReset(false);
      return;
    }
    if (target) {
      setPsiInputs(defaultIdentityMapStrings(target.rank));
      setResult(null);
      setSavedCert(null);
    }
  }, [target?.id]);

  // Run live invariant conflict guard whenever source & target are selected
  useEffect(() => {
    if (!source || !target) {
      setConflicts([]);
      return;
    }
    let active = true;
    Promise.all([store.getComponent(source.id), store.getComponent(target.id)]).then(
      ([cA, cB]) => {
        if (!active) return;
        const invA =
          cA.invariants.length > 0 ? cA.invariants : computeDecidableInvariants(source);
        const invB =
          cB.invariants.length > 0 ? cB.invariants : computeDecidableInvariants(target);
        setConflicts(detectInvariantConflicts(invA, invB));
      }
    );
    return () => {
      active = false;
    };
  }, [source?.id, target?.id, store]);

  const parsedMaps = useMemo<{
    phi: GeneratorMap | null;
    psi: GeneratorMap | null;
    error: string | null;
  }>(() => {
    if (!source || !target) return { phi: null, psi: null, error: null };
    try {
      const phi: GeneratorMap = {};
      for (let g = 1; g <= source.rank; g++) {
        phi[g] = parseWord(phiInputs[g] ?? '');
      }
      const psi: GeneratorMap = {};
      for (let g = 1; g <= target.rank; g++) {
        psi[g] = parseWord(psiInputs[g] ?? '');
      }
      return { phi, psi, error: null };
    } catch (err) {
      return {
        phi: null,
        psi: null,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }, [source, target, phiInputs, psiInputs]);

  const obligations = useMemo(() => {
    if (!source || !target || !parsedMaps.phi || !parsedMaps.psi) return null;
    try {
      return buildIsomorphismObligations(source, target, parsedMaps.phi, parsedMaps.psi);
    } catch {
      return null;
    }
  }, [source, target, parsedMaps.phi, parsedMaps.psi]);

  const handleAutoVerify = async () => {
    if (!source || !target || !parsedMaps.phi || !parsedMaps.psi) return;
    setBusy(true);
    setResult(null);
    setSavedCert(null);
    setSaveError(null);
    try {
      const res = await getMathEngine().verifyIsomorphism(
        source,
        target,
        parsedMaps.phi,
        parsedMaps.psi,
        undefined,
        { timeoutMs, maxRules }
      );
      setResult(res);
    } catch (err) {
      setResult({
        valid: false,
        status: 'timeout',
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleManualVerify = () => {
    if (!source || !target || !parsedMaps.phi || !parsedMaps.psi || !obligations) return;
    setResult(null);
    setSavedCert(null);
    setSaveError(null);

    const buildList = (kind: string, count: number): ConjugateProductWitness[] => {
      const out: ConjugateProductWitness[] = [];
      for (let i = 0; i < count; i++) {
        const drafts = manualDrafts[`${kind}:${i}`] ?? [];
        out.push(
          drafts.map((d) => ({
            conjugator: parseWord(d.conjugator),
            relatorIndex: d.relatorIndex,
            sign: d.sign,
          }))
        );
      }
      return out;
    };

    try {
      const bundle: IsomorphismWitnessBundle = {
        phiRelatorWitnesses: buildList('phi_relator', obligations.phiRelators.length),
        psiRelatorWitnesses: buildList('psi_relator', obligations.psiRelators.length),
        psiPhiIdentityWitnesses: buildList('psi_phi_id', obligations.psiPhiIds.length),
        phiPsiIdentityWitnesses: buildList('phi_psi_id', obligations.phiPsiIds.length),
      };
      const res = verifyIsomorphismCertificate(
        source,
        target,
        parsedMaps.phi,
        parsedMaps.psi,
        bundle
      );
      setResult(res);
    } catch (err) {
      setResult({
        valid: false,
        status: 'invalid',
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleSave = async () => {
    if (
      !source ||
      !target ||
      !parsedMaps.phi ||
      !parsedMaps.psi ||
      !result?.valid ||
      !result.witnesses
    ) {
      return;
    }
    setSaveError(null);
    const cert: IsomorphismCertificate = {
      id: `local_${Date.now().toString(36)}`,
      sourceId: source.id,
      targetId: target.id,
      phi: parsedMaps.phi,
      psi: parsedMaps.psi,
      witnesses: result.witnesses,
      verifiedBy: mode === 'auto' ? 'proof-kb-v1' : 'manual-conjugate-v1',
      createdAt: new Date().toISOString(),
      note: note.trim() || undefined,
    };

    const addRes = await store.addEdge(cert);
    if (!addRes.added) {
      setSaveError(addRes.error ?? 'Could not save certificate');
      return;
    }
    setSavedCert(cert);
    bumpGraphVersion();
    onSaved?.(cert);
  };

  const flatSource = source ? flattenCanonicalPresentation(source) : null;
  const flatTarget = target ? flattenCanonicalPresentation(target) : null;

  const addFactor = (key: string) => {
    setManualDrafts((prev) => ({
      ...prev,
      [key]: [...(prev[key] ?? []), { conjugator: '', relatorIndex: 0, sign: 1 }],
    }));
  };

  const updateFactor = (
    key: string,
    idx: number,
    patch: Partial<ManualFactorDraft>
  ) => {
    setManualDrafts((prev) => {
      const list = (prev[key] ?? []).slice();
      list[idx] = { ...list[idx], ...patch };
      return { ...prev, [key]: list };
    });
  };

  const removeFactor = (key: string, idx: number) => {
    setManualDrafts((prev) => ({
      ...prev,
      [key]: (prev[key] ?? []).filter((_, i) => i !== idx),
    }));
  };

  const allObligationRows = obligations
    ? [
        ...obligations.phiRelators.map((o) => ({
          key: `phi_relator:${o.index}`,
          label: `Φ(r${o.index + 1}) = 1 in Q`,
          word: o.word,
          relatorCount: flatTarget?.relators.length ?? 0,
          relators: flatTarget?.relators ?? [],
        })),
        ...obligations.psiRelators.map((o) => ({
          key: `psi_relator:${o.index}`,
          label: `Ψ(s${o.index + 1}) = 1 in P`,
          word: o.word,
          relatorCount: flatSource?.relators.length ?? 0,
          relators: flatSource?.relators ?? [],
        })),
        ...obligations.psiPhiIds.map((o) => ({
          key: `psi_phi_id:${o.index}`,
          label: `Ψ(Φ(${letterToString(o.index + 1, true)}))·${letterToString(o.index + 1, true)}⁻¹ = 1 in P`,
          word: o.word,
          relatorCount: flatSource?.relators.length ?? 0,
          relators: flatSource?.relators ?? [],
        })),
        ...obligations.phiPsiIds.map((o) => ({
          key: `phi_psi_id:${o.index}`,
          label: `Φ(Ψ(${letterToString(o.index + 1, true)}))·${letterToString(o.index + 1, true)}⁻¹ = 1 in Q`,
          word: o.word,
          relatorCount: flatTarget?.relators.length ?? 0,
          relators: flatTarget?.relators ?? [],
        })),
      ]
    : [];

  return (
    <div>
      {!lockSource && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '0.5rem' }}>
          <button
            type="button"
            className="btn btn-sm"
            disabled={!source && !target}
            onClick={handleSwapSourceTarget}
            title="Swap Source and Target presentations along with Φ and Ψ"
          >
            ⇄ Swap Source ↔ Target
          </button>
        </div>
      )}

      <div className="grid-2" style={{ marginBottom: '1rem' }}>
        <div className="card" style={{ marginBottom: 0 }}>
          <h3 className="card-title" style={{ fontSize: '1rem' }}>
            Source Presentation (P)
          </h3>
          {source ? (
            <div style={{ marginBottom: lockSource ? 0 : '0.75rem' }}>
              <PresentationDisplay presentation={source} showFactors={false} />
            </div>
          ) : (
            <p className="muted">Normalize a source presentation below.</p>
          )}
          {!lockSource && (
            <PresentationInput
              label=""
              buttonText="Set Source"
              showExamples={false}
              onNormalized={(res) => setSource(res.canonical)}
            />
          )}
        </div>

        <div className="card" style={{ marginBottom: 0 }}>
          <h3 className="card-title" style={{ fontSize: '1rem' }}>
            Target Presentation (Q)
          </h3>
          {target ? (
            <div style={{ marginBottom: '0.75rem' }}>
              <PresentationDisplay presentation={target} showFactors={false} />
            </div>
          ) : (
            <p className="muted">
              Enter and normalize any target presentation inline (no retyping needed).
            </p>
          )}
          <PresentationInput
            label=""
            buttonText="Normalize Target"
            showExamples={false}
            onNormalized={(res) => setTarget(res.canonical)}
          />
        </div>
      </div>

      <ConflictWarningBanner conflicts={conflicts} />

      {source && target && (
        <div className="card">
          <h3 className="card-title">Generator Maps (Φ: P → Q, Ψ: Q → P)</h3>
          <div className="grid-2" style={{ marginBottom: '1rem' }}>
            <div>
              <div style={{ fontWeight: 600, marginBottom: '0.4rem' }}>
                Forward map Φ (source → target)
              </div>
              {source.rank === 0 ? (
                <p className="muted">Trivial source has 0 generators.</p>
              ) : (
                Array.from({ length: source.rank }, (_, idx) => {
                  const g = idx + 1;
                  return (
                    <div
                      key={`phi-${g}`}
                      className="flex-row"
                      style={{ marginBottom: '0.4rem' }}
                    >
                      <span className="math-expr" style={{ minWidth: 56, textAlign: 'center' }}>
                        {letterToString(g, true)} ↦
                      </span>
                      <input
                        className="input"
                        style={{ flex: 1 }}
                        value={phiInputs[g] ?? ''}
                        onChange={(e) =>
                          setPhiInputs((p) => ({ ...p, [g]: e.target.value }))
                        }
                        placeholder="word in target gens (e.g. ab or 1)"
                        spellCheck={false}
                      />
                    </div>
                  );
                })
              )}
            </div>

            <div>
              <div style={{ fontWeight: 600, marginBottom: '0.4rem' }}>
                Inverse map Ψ (target → source)
              </div>
              {target.rank === 0 ? (
                <p className="muted">Trivial target has 0 generators.</p>
              ) : (
                Array.from({ length: target.rank }, (_, idx) => {
                  const g = idx + 1;
                  return (
                    <div
                      key={`psi-${g}`}
                      className="flex-row"
                      style={{ marginBottom: '0.4rem' }}
                    >
                      <span className="math-expr" style={{ minWidth: 56, textAlign: 'center' }}>
                        {letterToString(g, true)} ↦
                      </span>
                      <input
                        className="input"
                        style={{ flex: 1 }}
                        value={psiInputs[g] ?? ''}
                        onChange={(e) =>
                          setPsiInputs((p) => ({ ...p, [g]: e.target.value }))
                        }
                        placeholder="word in source gens (e.g. aB or 1)"
                        spellCheck={false}
                      />
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {parsedMaps.error && (
            <div className="alert alert-error">Map parse error: {parsedMaps.error}</div>
          )}

          <div style={{ marginBottom: '1rem' }}>
            <label style={{ display: 'block', fontWeight: 600, marginBottom: '0.3rem' }}>
              Optional note (e.g. group name or proof reference)
            </label>
            <input
              className="input"
              style={{ fontFamily: 'var(--sans)' }}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Tietze change of basis for S₃"
            />
          </div>

          <div className="tabs">
            <button
              type="button"
              className={`tab-btn ${mode === 'auto' ? 'active' : ''}`}
              onClick={() => setMode('auto')}
            >
              Auto-Verify (Web Worker Knuth-Bendix)
            </button>
            <button
              type="button"
              className={`tab-btn ${mode === 'manual' ? 'active' : ''}`}
              onClick={() => setMode('manual')}
            >
              Manual Conjugate-Product Witnesses ({allObligationRows.length} obligations)
            </button>
          </div>

          {mode === 'auto' ? (
            <div>
              <p className="muted" style={{ marginTop: 0 }}>
                Runs proof-carrying Knuth-Bendix completion inside a background Web Worker
                to synthesize exact conjugate-product witnesses, then verifies them
                deterministically in the free group.
              </p>
              <div className="flex-row" style={{ marginBottom: '0.85rem' }}>
                <label className="muted">
                  Timeout (ms):{' '}
                  <input
                    type="number"
                    className="input"
                    style={{ width: 100, display: 'inline-block' }}
                    value={timeoutMs}
                    min={500}
                    max={30000}
                    step={500}
                    onChange={(e) => setTimeoutMs(Number(e.target.value) || 4000)}
                  />
                </label>
                <label className="muted">
                  Max rules:{' '}
                  <input
                    type="number"
                    className="input"
                    style={{ width: 100, display: 'inline-block' }}
                    value={maxRules}
                    min={100}
                    max={20000}
                    step={500}
                    onChange={(e) => setMaxRules(Number(e.target.value) || 2500)}
                  />
                </label>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy || !parsedMaps.phi || !parsedMaps.psi}
                  onClick={handleAutoVerify}
                >
                  {busy ? 'Searching for witness...' : 'Auto-Verify Isomorphism'}
                </button>
                {busy && (
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => {
                      cancelActiveMathWorker();
                      setBusy(false);
                    }}
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div>
              <p className="muted" style={{ marginTop: 0 }}>
                For each obligation word <code>w</code>, specify conjugate factors{' '}
                <code>uᵢ · rⱼ^εᵢ · uᵢ⁻¹</code> whose free-group product equals{' '}
                <code>w</code>. Empty words (<code>ε</code>) require 0 factors.
              </p>
              {allObligationRows.map((row) => {
                const factors = manualDrafts[row.key] ?? [];
                return (
                  <div
                    key={row.key}
                    style={{
                      border: '1px solid var(--border)',
                      borderRadius: 8,
                      padding: '0.7rem',
                      marginBottom: '0.6rem',
                    }}
                  >
                    <div className="flex-between" style={{ marginBottom: '0.4rem' }}>
                      <div>
                        <strong>{row.label}</strong>:{' '}
                        <span className="math-expr">
                          {wordToDisplay(row.word, wordStyle)}
                        </span>
                      </div>
                      {row.relatorCount > 0 && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => addFactor(row.key)}
                        >
                          + Add Factor
                        </button>
                      )}
                    </div>

                    {factors.length === 0 ? (
                      <div className="muted" style={{ fontSize: '0.82rem' }}>
                        {row.word.length === 0
                          ? 'Already trivial in the free group (0 factors needed).'
                          : 'No factors yet.'}
                      </div>
                    ) : (
                      factors.map((f, fIdx) => (
                        <div
                          key={fIdx}
                          className="flex-row"
                          style={{ marginTop: '0.35rem' }}
                        >
                          <input
                            className="input"
                            style={{ width: 150 }}
                            value={f.conjugator}
                            onChange={(e) =>
                              updateFactor(row.key, fIdx, { conjugator: e.target.value })
                            }
                            placeholder="conjugator u (or empty)"
                          />
                          <select
                            className="select"
                            style={{ width: 200 }}
                            value={f.relatorIndex}
                            onChange={(e) =>
                              updateFactor(row.key, fIdx, {
                                relatorIndex: Number(e.target.value),
                              })
                            }
                          >
                            {row.relators.map((rel, rIdx) => (
                              <option key={rIdx} value={rIdx}>
                                r{rIdx + 1}: {wordToDisplay(rel, wordStyle)}
                              </option>
                            ))}
                          </select>
                          <select
                            className="select"
                            style={{ width: 80 }}
                            value={f.sign}
                            onChange={(e) =>
                              updateFactor(row.key, fIdx, {
                                sign: Number(e.target.value) === -1 ? -1 : 1,
                              })
                            }
                          >
                            <option value={1}>+1</option>
                            <option value={-1}>-1</option>
                          </select>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            onClick={() => removeFactor(row.key, fIdx)}
                          >
                            ×
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                );
              })}

              <button
                type="button"
                className="btn btn-primary"
                disabled={!parsedMaps.phi || !parsedMaps.psi}
                onClick={handleManualVerify}
              >
                Verify Witnesses Deterministically
              </button>
            </div>
          )}

          {result && (
            <div
              className={`alert ${
                result.valid
                  ? 'alert-success'
                  : result.status === 'timeout'
                    ? 'alert-warning'
                    : 'alert-error'
              }`}
              style={{ marginTop: '1rem' }}
            >
              {result.valid ? (
                <div>
                  <strong>Certificate Verified!</strong> All{' '}
                  {allObligationRows.length} conjugate-product identities passed
                  deterministic free-group verification.
                  <div className="flex-row" style={{ marginTop: '0.75rem' }}>
                    {!savedCert ? (
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={conflicts.length > 0}
                        onClick={handleSave}
                      >
                        Save to Local Atlas
                      </button>
                    ) : (
                      <>
                        <span className="badge badge-true">
                          Saved locally ({savedCert.id})
                        </span>
                        <a
                          href={buildIsoHref(savedCert.sourceId, savedCert.targetId)}
                          className="btn btn-sm btn-primary"
                        >
                          Open Isomorphism Page →
                        </a>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={async () => {
                            await navigator.clipboard.writeText(
                              JSON.stringify(serializeCertificate(savedCert), null, 2)
                            );
                            setCopiedJson(true);
                            setTimeout(() => setCopiedJson(false), 1500);
                          }}
                        >
                          {copiedJson ? 'Copied JSON!' : 'Copy Certificate JSON'}
                        </button>
                        <a
                          href={buildGitHubSubmissionUrl(savedCert)}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-sm"
                        >
                          Submit to GitHub Atlas ↗
                        </a>
                      </>
                    )}
                  </div>
                  {saveError && (
                    <div className="alert alert-error" style={{ marginTop: '0.5rem' }}>
                      {saveError}
                    </div>
                  )}
                </div>
              ) : (
                <div>
                  <strong>
                    {result.status === 'timeout'
                      ? 'Could not verify automatically within budget'
                      : 'Verification Failed'}
                  </strong>
                  <div>{result.error}</div>
                  {result.failedObligation && (
                    <div style={{ marginTop: '0.35rem', fontFamily: 'var(--mono)' }}>
                      Expected:{' '}
                      {wordToAscii(result.failedObligation.expectedWord) || 'ε'} |
                      Got: {wordToAscii(result.failedObligation.actualWord) || 'ε'}
                    </div>
                  )}
                  {result.status === 'timeout' && mode === 'auto' && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ marginTop: '0.5rem' }}
                      onClick={() => setMode('manual')}
                    >
                      Switch to Manual Witness Editor →
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
