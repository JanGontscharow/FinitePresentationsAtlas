import { useEffect, useMemo, useRef, useState } from 'react';
import {
  intToSubscript,
  letterToString,
  wordToAscii,
  wordToDisplay,
} from '../math/representation/alphabet';
import type {
  ConjugateProductWitness,
  GeneratorMap,
  IsomorphismCertificate,
  IsomorphismWitnessBundle,
  RawPresentation,
  StandardizationResult,
  VerificationResult,
} from '../math/representation/contracts';
import { getMathEngine } from '../math/engine';
import { formatWitnessExpression } from '../math/isomorphism/formatWitness';
import {
  computeDecidableInvariants,
  detectInvariantConflicts,
  type InvariantConflict,
} from '../math/invariants/invariants';
import { parsePresentation, parseWord } from '../math/representation/parser';
import {
  decodeStandardId,
  flattenStandardPresentation,
  formatRawPresentation,
} from '../math/representation/standardId';
import { standardizePresentationWithWitnesses } from '../math/enumeration/standardize';
import {
  buildIsomorphismObligations,
  buildRawIsomorphismObligations,
  validateRawGeneratorMap,
  verifyIsomorphismCertificate,
  verifyRawIsomorphismCertificate,
} from '../math/isomorphism/verifyCertificate';
import {
  liftCertificateRawToStandard,
  liftMapsRawToStandard,
  pullCertificateStandardToRaw,
  pullMapsStandardToRaw,
} from '../math/isomorphism/witnessAlgebra';
import { buildGroupHref, buildIsoHref } from '../state/router';
import { useWorkbench } from '../state/workbenchContext';
import {
  buildGitHubSubmissionUrl,
  serializeCertificate,
} from '../storage/staticJsonStore';
import {
  cancelActiveMathWorker,
  verifyRawIsomorphismWithWorker,
} from '../workers/workerClient';
import { ConflictWarningBanner } from './ConflictWarningBanner';
import { PresentationDisplay } from './PresentationDisplay';

interface IsomorphismFormProps {
  initialSourceId?: string;
  initialTargetId?: string;
  lockSource?: boolean;
  onSaved?: (cert: IsomorphismCertificate) => void;
}

type StandardWithWitnesses = StandardizationResult & {
  witnesses: IsomorphismWitnessBundle;
};

interface SideState {
  inputText: string;
  raw: RawPresentation | null;
  parseError: string | null;
  stdResult: StandardWithWitnesses | null;
}

interface ScopedVerification {
  result: VerificationResult;
  phi: GeneratorMap;
  psi: GeneratorMap;
  origin: 'auto' | 'manual' | 'induced';
  verifiedBy: string;
}

type ManualFactorDraft = {
  conjugator: string;
  relatorIndex: number;
  sign: 1 | -1;
};

const EMPTY_SIDE: SideState = {
  inputText: '',
  raw: null,
  parseError: null,
  stdResult: null,
};

function rawPresentationToInputText(raw: RawPresentation): string {
  const gens = raw.generators.map((g) => letterToString(g, false)).join(', ');
  const rels = raw.relators.map((r) => wordToAscii(r) || '1').join(', ');
  return `${gens} | ${rels}`;
}

function buildSideFromStandardId(id: string): SideState {
  try {
    const sp = decodeStandardId(id);
    const raw = flattenStandardPresentation(sp);
    const stdResult = standardizePresentationWithWitnesses(raw);
    return {
      inputText: rawPresentationToInputText(raw),
      raw,
      parseError: null,
      stdResult,
    };
  } catch {
    return EMPTY_SIDE;
  }
}

function parseSideText(text: string): {
  raw: RawPresentation | null;
  parseError: string | null;
} {
  if (text.trim() === '') {
    return { raw: null, parseError: null };
  }
  try {
    const raw = parsePresentation(text);
    return { raw, parseError: null };
  } catch (err) {
    return {
      raw: null,
      parseError: err instanceof Error ? err.message : String(err),
    };
  }
}

function defaultMapStrings(
  sourceGens: readonly number[],
  targetGens: readonly number[]
): Record<number, string> {
  const out: Record<number, string> = {};
  for (let i = 0; i < sourceGens.length; i++) {
    out[sourceGens[i]] =
      i < targetGens.length ? letterToString(targetGens[i], false) : '1';
  }
  return out;
}

function reconcileMapInputs(
  prev: Record<number, string>,
  sourceGens: readonly number[],
  targetGens: readonly number[]
): Record<number, string> {
  const targetSet = new Set<number>(targetGens);
  const out: Record<number, string> = {};
  for (let i = 0; i < sourceGens.length; i++) {
    const g = sourceGens[i];
    const existing = prev[g];
    let keep = false;
    if (existing !== undefined) {
      try {
        const w = parseWord(existing);
        keep = w.every((l) => targetSet.has(Math.abs(l)));
      } catch {
        keep = false;
      }
    }
    out[g] = keep
      ? existing
      : i < targetGens.length
        ? letterToString(targetGens[i], false)
        : '1';
  }
  return out;
}

function mapToInputStrings(
  map: GeneratorMap,
  sourceGens: readonly number[]
): Record<number, string> {
  const out: Record<number, string> = {};
  for (const g of sourceGens) {
    const w = map[g] ?? [];
    out[g] = w.length === 0 ? '1' : wordToAscii(w);
  }
  return out;
}

function parseAndValidateMapPair(
  source: RawPresentation | null,
  target: RawPresentation | null,
  phiInputs: Record<number, string>,
  psiInputs: Record<number, string>
): { phi: GeneratorMap | null; psi: GeneratorMap | null; error: string | null } {
  if (!source || !target) return { phi: null, psi: null, error: null };
  try {
    const phi: GeneratorMap = {};
    for (const g of source.generators) {
      phi[g] = parseWord(phiInputs[g] ?? '');
    }
    const psi: GeneratorMap = {};
    for (const g of target.generators) {
      psi[g] = parseWord(psiInputs[g] ?? '');
    }
    const phiErr = validateRawGeneratorMap(
      phi,
      source.generators,
      target.generators,
      'Φ'
    );
    if (phiErr) return { phi: null, psi: null, error: phiErr };
    const psiErr = validateRawGeneratorMap(
      psi,
      target.generators,
      source.generators,
      'Ψ'
    );
    if (psiErr) return { phi: null, psi: null, error: psiErr };
    return { phi, psi, error: null };
  } catch (err) {
    return {
      phi: null,
      psi: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function formatMapSummary(
  map: GeneratorMap,
  generators: readonly number[],
  wordStyle: 'case' | 'inverse'
): string {
  if (generators.length === 0) return 'trivial';
  return generators
    .map(
      (g) =>
        `${letterToString(g, true)} ↦ ${wordToDisplay(map[g] ?? [], wordStyle)}`
    )
    .join(', ');
}

function swapManualDraftKeys(
  prev: Record<string, ManualFactorDraft[]>
): Record<string, ManualFactorDraft[]> {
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
}

function RightArrowSvg({ color }: { color: string }) {
  return (
    <div className="comm-arrow-row" style={{ color }} aria-hidden="true">
      <svg
        className="comm-arrow-svg"
        style={{ flex: 1, height: 12 }}
        viewBox="0 0 200 12"
        preserveAspectRatio="none"
      >
        <line
          x1="0"
          y1="6"
          x2="196"
          y2="6"
          stroke="currentColor"
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <svg
        className="comm-arrow-svg"
        style={{ width: 10, height: 12, marginLeft: -10, flexShrink: 0 }}
        viewBox="0 0 10 12"
      >
        <path
          d="M1 1.5 L8.5 6 L1 10.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

function LeftArrowSvg({ color }: { color: string }) {
  return (
    <div className="comm-arrow-row" style={{ color }} aria-hidden="true">
      <svg
        className="comm-arrow-svg"
        style={{ width: 10, height: 12, marginRight: -10, flexShrink: 0 }}
        viewBox="0 0 10 12"
      >
        <path
          d="M9 1.5 L1.5 6 L9 10.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <svg
        className="comm-arrow-svg"
        style={{ flex: 1, height: 12 }}
        viewBox="0 0 200 12"
        preserveAspectRatio="none"
      >
        <line
          x1="4"
          y1="6"
          x2="200"
          y2="6"
          stroke="currentColor"
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  );
}

function VerticalDoubleArrowSvg({ color }: { color: string }) {
  return (
    <svg
      className="comm-arrow-svg"
      style={{ width: 16, height: 64, flexShrink: 0, color }}
      viewBox="0 0 16 64"
      aria-hidden="true"
    >
      <line
        x1="8"
        y1="4"
        x2="8"
        y2="60"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M3.5 9.5 L8 3 L12.5 9.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M3.5 54.5 L8 61 L12.5 54.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function IsomorphismForm({
  initialSourceId,
  initialTargetId,
  lockSource = false,
  onSaved,
}: IsomorphismFormProps) {
  const { store, bumpGraphVersion, wordStyle } = useWorkbench();

  const [sourceSide, setSourceSide] = useState<SideState>(() =>
    initialSourceId ? buildSideFromStandardId(initialSourceId) : EMPTY_SIDE
  );
  const [targetSide, setTargetSide] = useState<SideState>(() =>
    initialTargetId ? buildSideFromStandardId(initialTargetId) : EMPTY_SIDE
  );

  const [rawPhiInputs, setRawPhiInputs] = useState<Record<number, string>>(() =>
    sourceSide.raw && targetSide.raw
      ? defaultMapStrings(sourceSide.raw.generators, targetSide.raw.generators)
      : {}
  );
  const [rawPsiInputs, setRawPsiInputs] = useState<Record<number, string>>(() =>
    sourceSide.raw && targetSide.raw
      ? defaultMapStrings(targetSide.raw.generators, sourceSide.raw.generators)
      : {}
  );

  const [stdPhiInputs, setStdPhiInputs] = useState<Record<number, string>>(() => {
    if (!sourceSide.stdResult || !targetSide.stdResult) return {};
    const fs = flattenStandardPresentation(sourceSide.stdResult.standard);
    const ft = flattenStandardPresentation(targetSide.stdResult.standard);
    return defaultMapStrings(fs.generators, ft.generators);
  });
  const [stdPsiInputs, setStdPsiInputs] = useState<Record<number, string>>(() => {
    if (!sourceSide.stdResult || !targetSide.stdResult) return {};
    const fs = flattenStandardPresentation(sourceSide.stdResult.standard);
    const ft = flattenStandardPresentation(targetSide.stdResult.standard);
    return defaultMapStrings(ft.generators, fs.generators);
  });

  const [lastEditedEdge, setLastEditedEdge] = useState<'raw' | 'std'>('raw');
  const [certScope, setCertScope] = useState<'raw' | 'std'>('raw');
  const [mode, setMode] = useState<'auto' | 'manual'>('auto');
  const [timeoutMs, setTimeoutMs] = useState(4000);
  const [maxRules, setMaxRules] = useState(2500);
  const [busy, setBusy] = useState(false);

  const [rawVerification, setRawVerification] =
    useState<ScopedVerification | null>(null);
  const [stdVerification, setStdVerification] =
    useState<ScopedVerification | null>(null);

  const [rawManualDrafts, setRawManualDrafts] = useState<
    Record<string, ManualFactorDraft[]>
  >({});
  const [stdManualDrafts, setStdManualDrafts] = useState<
    Record<string, ManualFactorDraft[]>
  >({});

  const [note, setNote] = useState('');
  const [savedCert, setSavedCert] = useState<IsomorphismCertificate | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<InvariantConflict[]>([]);
  const [copiedJson, setCopiedJson] = useState(false);

  const prevInitialSourceRef = useRef(initialSourceId);
  const prevInitialTargetRef = useRef(initialTargetId);

  // Sync URL prop changes when navigating directly to #/connect?source=...&target=...
  useEffect(() => {
    if (prevInitialSourceRef.current === initialSourceId) return;
    prevInitialSourceRef.current = initialSourceId;
    if (initialSourceId) {
      const nextSource = buildSideFromStandardId(initialSourceId);
      setSourceSide(nextSource);
      setRawVerification(null);
      setStdVerification(null);
      setSavedCert(null);
      setSaveError(null);
      if (nextSource.raw && targetSide.raw) {
        setRawPhiInputs((prev) =>
          reconcileMapInputs(
            prev,
            nextSource.raw!.generators,
            targetSide.raw!.generators
          )
        );
        setRawPsiInputs((prev) =>
          reconcileMapInputs(
            prev,
            targetSide.raw!.generators,
            nextSource.raw!.generators
          )
        );
      }
      if (nextSource.stdResult && targetSide.stdResult) {
        const fs = flattenStandardPresentation(nextSource.stdResult.standard);
        const ft = flattenStandardPresentation(targetSide.stdResult.standard);
        setStdPhiInputs(defaultMapStrings(fs.generators, ft.generators));
        setStdPsiInputs(defaultMapStrings(ft.generators, fs.generators));
      }
    }
  }, [initialSourceId]);

  useEffect(() => {
    if (prevInitialTargetRef.current === initialTargetId) return;
    prevInitialTargetRef.current = initialTargetId;
    if (initialTargetId) {
      const nextTarget = buildSideFromStandardId(initialTargetId);
      setTargetSide(nextTarget);
      setRawVerification(null);
      setStdVerification(null);
      setSavedCert(null);
      setSaveError(null);
      if (sourceSide.raw && nextTarget.raw) {
        setRawPhiInputs((prev) =>
          reconcileMapInputs(
            prev,
            sourceSide.raw!.generators,
            nextTarget.raw!.generators
          )
        );
        setRawPsiInputs((prev) =>
          reconcileMapInputs(
            prev,
            nextTarget.raw!.generators,
            sourceSide.raw!.generators
          )
        );
      }
      if (sourceSide.stdResult && nextTarget.stdResult) {
        const fs = flattenStandardPresentation(sourceSide.stdResult.standard);
        const ft = flattenStandardPresentation(nextTarget.stdResult.standard);
        setStdPhiInputs(defaultMapStrings(fs.generators, ft.generators));
        setStdPsiInputs(defaultMapStrings(ft.generators, fs.generators));
      }
    }
  }, [initialTargetId]);

  const sourceStd = sourceSide.stdResult?.standard ?? null;
  const targetStd = targetSide.stdResult?.standard ?? null;
  const bothRawReady = Boolean(sourceSide.raw && targetSide.raw);
  const bothStdReady = Boolean(sourceSide.stdResult && targetSide.stdResult);

  const flatSourceStd = useMemo(
    () => (sourceStd ? flattenStandardPresentation(sourceStd) : null),
    [sourceStd]
  );
  const flatTargetStd = useMemo(
    () => (targetStd ? flattenStandardPresentation(targetStd) : null),
    [targetStd]
  );

  // If standardizations are not both ready, keep certScope on 'raw'
  const effectiveCertScope: 'raw' | 'std' = bothStdReady ? certScope : 'raw';

  // Run live invariant conflict guard whenever both standardized presentations exist
  useEffect(() => {
    if (!sourceStd || !targetStd) {
      setConflicts([]);
      return;
    }
    let active = true;
    Promise.all([
      store.getComponent(sourceStd.id),
      store.getComponent(targetStd.id),
    ]).then(([cA, cB]) => {
      if (!active) return;
      const invA =
        cA.invariants.length > 0
          ? cA.invariants
          : computeDecidableInvariants(sourceStd);
      const invB =
        cB.invariants.length > 0
          ? cB.invariants
          : computeDecidableInvariants(targetStd);
      setConflicts(detectInvariantConflicts(invA, invB));
    });
    return () => {
      active = false;
    };
  }, [sourceStd?.id, targetStd?.id, store]);

  const parsedRawMaps = useMemo(
    () =>
      parseAndValidateMapPair(
        sourceSide.raw,
        targetSide.raw,
        rawPhiInputs,
        rawPsiInputs
      ),
    [sourceSide.raw, targetSide.raw, rawPhiInputs, rawPsiInputs]
  );

  const parsedStdMaps = useMemo(
    () =>
      parseAndValidateMapPair(
        flatSourceStd,
        flatTargetStd,
        stdPhiInputs,
        stdPsiInputs
      ),
    [flatSourceStd, flatTargetStd, stdPhiInputs, stdPsiInputs]
  );

  const rawObligations = useMemo(() => {
    if (
      !sourceSide.raw ||
      !targetSide.raw ||
      !parsedRawMaps.phi ||
      !parsedRawMaps.psi
    ) {
      return null;
    }
    try {
      return buildRawIsomorphismObligations(
        sourceSide.raw,
        targetSide.raw,
        parsedRawMaps.phi,
        parsedRawMaps.psi
      );
    } catch {
      return null;
    }
  }, [sourceSide.raw, targetSide.raw, parsedRawMaps.phi, parsedRawMaps.psi]);

  const stdObligations = useMemo(() => {
    if (
      !sourceStd ||
      !targetStd ||
      !parsedStdMaps.phi ||
      !parsedStdMaps.psi
    ) {
      return null;
    }
    try {
      return buildIsomorphismObligations(
        sourceStd,
        targetStd,
        parsedStdMaps.phi,
        parsedStdMaps.psi
      );
    } catch {
      return null;
    }
  }, [sourceStd, targetStd, parsedStdMaps.phi, parsedStdMaps.psi]);

  // Helper: lift a verified raw certificate into a deterministically verified standard certificate
  const computeInducedStdVerification = (
    srcSide: SideState,
    tgtSide: SideState,
    phiRaw: GeneratorMap,
    psiRaw: GeneratorMap,
    rawWit: IsomorphismWitnessBundle,
    sourceOrigin: 'auto' | 'manual'
  ): {
    phiStd: GeneratorMap;
    psiStd: GeneratorMap;
    verification: ScopedVerification;
  } | null => {
    if (
      !srcSide.raw ||
      !tgtSide.raw ||
      !srcSide.stdResult ||
      !tgtSide.stdResult
    ) {
      return null;
    }
    const flatSrc = flattenStandardPresentation(srcSide.stdResult.standard);
    const flatTgt = flattenStandardPresentation(tgtSide.stdResult.standard);
    try {
      const lifted = liftCertificateRawToStandard({
        rawSource: srcSide.raw,
        stdSource: flatSrc,
        toStdSource: srcSide.stdResult.toStandard,
        fromStdSource: srcSide.stdResult.fromStandard,
        sourceStdWitnesses: srcSide.stdResult.witnesses,
        rawTarget: tgtSide.raw,
        stdTarget: flatTgt,
        toStdTarget: tgtSide.stdResult.toStandard,
        fromStdTarget: tgtSide.stdResult.fromStandard,
        targetStdWitnesses: tgtSide.stdResult.witnesses,
        phiRaw,
        psiRaw,
        rawWitnesses: rawWit,
      });

      const verified = verifyIsomorphismCertificate(
        srcSide.stdResult.standard,
        tgtSide.stdResult.standard,
        lifted.phiStd,
        lifted.psiStd,
        lifted.stdWitnesses
      );

      return {
        phiStd: lifted.phiStd,
        psiStd: lifted.psiStd,
        verification: {
          result: verified,
          phi: lifted.phiStd,
          psi: lifted.psiStd,
          origin: 'induced',
          verifiedBy:
            sourceOrigin === 'auto'
              ? 'proof-kb-lifted-v1'
              : 'manual-conjugate-lifted-v1',
        },
      };
    } catch (err) {
      return {
        phiStd: {},
        psiStd: {},
        verification: {
          result: {
            valid: false,
            status: 'invalid',
            error: `Could not lift certificate: ${err instanceof Error ? err.message : String(err)}`,
          },
          phi: {},
          psi: {},
          origin: 'induced',
          verifiedBy: 'lifted-error',
        },
      };
    }
  };

  // Helper: pull a verified standard certificate back into a deterministically verified raw certificate
  const computeInducedRawVerification = (
    srcSide: SideState,
    tgtSide: SideState,
    phiStd: GeneratorMap,
    psiStd: GeneratorMap,
    stdWit: IsomorphismWitnessBundle,
    sourceOrigin: 'auto' | 'manual'
  ): {
    phiRaw: GeneratorMap;
    psiRaw: GeneratorMap;
    verification: ScopedVerification;
  } | null => {
    if (
      !srcSide.raw ||
      !tgtSide.raw ||
      !srcSide.stdResult ||
      !tgtSide.stdResult
    ) {
      return null;
    }
    const flatSrc = flattenStandardPresentation(srcSide.stdResult.standard);
    const flatTgt = flattenStandardPresentation(tgtSide.stdResult.standard);
    try {
      const pulled = pullCertificateStandardToRaw({
        rawSource: srcSide.raw,
        stdSource: flatSrc,
        toStdSource: srcSide.stdResult.toStandard,
        fromStdSource: srcSide.stdResult.fromStandard,
        sourceStdWitnesses: srcSide.stdResult.witnesses,
        rawTarget: tgtSide.raw,
        stdTarget: flatTgt,
        toStdTarget: tgtSide.stdResult.toStandard,
        fromStdTarget: tgtSide.stdResult.fromStandard,
        targetStdWitnesses: tgtSide.stdResult.witnesses,
        phiStd,
        psiStd,
        stdWitnesses: stdWit,
      });

      const verified = verifyRawIsomorphismCertificate(
        srcSide.raw,
        tgtSide.raw,
        pulled.phiRaw,
        pulled.psiRaw,
        pulled.rawWitnesses
      );

      return {
        phiRaw: pulled.phiRaw,
        psiRaw: pulled.psiRaw,
        verification: {
          result: verified,
          phi: pulled.phiRaw,
          psi: pulled.psiRaw,
          origin: 'induced',
          verifiedBy:
            sourceOrigin === 'auto'
              ? 'proof-kb-pulled-v1'
              : 'manual-conjugate-pulled-v1',
        },
      };
    } catch {
      return null;
    }
  };

  const clearVerifications = () => {
    setRawVerification(null);
    setStdVerification(null);
    setSavedCert(null);
    setSaveError(null);
  };

  const handleSideTextChange = (which: 'source' | 'target', text: string) => {
    const parsed = parseSideText(text);
    const nextSide: SideState = {
      inputText: text,
      raw: parsed.raw,
      parseError: parsed.parseError,
      stdResult: null,
    };

    const nextSource = which === 'source' ? nextSide : sourceSide;
    const nextTarget = which === 'target' ? nextSide : targetSide;

    if (which === 'source') {
      setSourceSide(nextSide);
    } else {
      setTargetSide(nextSide);
    }

    clearVerifications();
    setRawManualDrafts({});
    setStdManualDrafts({});
    setStdPhiInputs({});
    setStdPsiInputs({});

    if (nextSource.raw && nextTarget.raw) {
      setRawPhiInputs((prev) =>
        reconcileMapInputs(
          prev,
          nextSource.raw!.generators,
          nextTarget.raw!.generators
        )
      );
      setRawPsiInputs((prev) =>
        reconcileMapInputs(
          prev,
          nextTarget.raw!.generators,
          nextSource.raw!.generators
        )
      );
    }
  };

  const handleStandardizeSide = (which: 'source' | 'target') => {
    const side = which === 'source' ? sourceSide : targetSide;
    if (!side.raw) return;

    const stdResult = standardizePresentationWithWitnesses(side.raw);
    const updatedSide: SideState = { ...side, stdResult };
    const nextSource = which === 'source' ? updatedSide : sourceSide;
    const nextTarget = which === 'target' ? updatedSide : targetSide;

    if (which === 'source') {
      setSourceSide(updatedSide);
    } else {
      setTargetSide(updatedSide);
    }

    setSavedCert(null);
    setSaveError(null);

    // If BOTH standardizations now exist, automatically induce standard maps (and standard certificate if raw is already verified!)
    if (
      nextSource.raw &&
      nextTarget.raw &&
      nextSource.stdResult &&
      nextTarget.stdResult
    ) {
      const flatSrc = flattenStandardPresentation(nextSource.stdResult.standard);
      const flatTgt = flattenStandardPresentation(nextTarget.stdResult.standard);

      const rawParsed = parseAndValidateMapPair(
        nextSource.raw,
        nextTarget.raw,
        rawPhiInputs,
        rawPsiInputs
      );

      if (rawParsed.phi && rawParsed.psi) {
        const liftedMaps = liftMapsRawToStandard({
          sourceStdGenerators: flatSrc.generators,
          targetStdGenerators: flatTgt.generators,
          fromStandardSource: nextSource.stdResult.fromStandard,
          toStandardSource: nextSource.stdResult.toStandard,
          fromStandardTarget: nextTarget.stdResult.fromStandard,
          toStandardTarget: nextTarget.stdResult.toStandard,
          phiRaw: rawParsed.phi,
          psiRaw: rawParsed.psi,
        });
        setStdPhiInputs(mapToInputStrings(liftedMaps.phiStd, flatSrc.generators));
        setStdPsiInputs(mapToInputStrings(liftedMaps.psiStd, flatTgt.generators));
        setLastEditedEdge('raw');

        if (rawVerification?.result.valid && rawVerification.result.witnesses) {
          const induced = computeInducedStdVerification(
            nextSource,
            nextTarget,
            rawParsed.phi,
            rawParsed.psi,
            rawVerification.result.witnesses,
            rawVerification.origin === 'manual' ? 'manual' : 'auto'
          );
          if (induced) {
            setStdVerification(induced.verification);
          }
        }
      } else {
        setStdPhiInputs(defaultMapStrings(flatSrc.generators, flatTgt.generators));
        setStdPsiInputs(defaultMapStrings(flatTgt.generators, flatSrc.generators));
      }
    }
  };

  const handleRawMapInputChange = (
    dir: 'phi' | 'psi',
    gen: number,
    value: string
  ) => {
    const nextPhiInputs =
      dir === 'phi' ? { ...rawPhiInputs, [gen]: value } : rawPhiInputs;
    const nextPsiInputs =
      dir === 'psi' ? { ...rawPsiInputs, [gen]: value } : rawPsiInputs;

    if (dir === 'phi') setRawPhiInputs(nextPhiInputs);
    else setRawPsiInputs(nextPsiInputs);

    setLastEditedEdge('raw');
    clearVerifications();

    // Live-sync induced standard maps when both standardizations exist
    if (
      sourceSide.raw &&
      targetSide.raw &&
      sourceSide.stdResult &&
      targetSide.stdResult &&
      flatSourceStd &&
      flatTargetStd
    ) {
      const parsed = parseAndValidateMapPair(
        sourceSide.raw,
        targetSide.raw,
        nextPhiInputs,
        nextPsiInputs
      );
      if (parsed.phi && parsed.psi) {
        const lifted = liftMapsRawToStandard({
          sourceStdGenerators: flatSourceStd.generators,
          targetStdGenerators: flatTargetStd.generators,
          fromStandardSource: sourceSide.stdResult.fromStandard,
          toStandardSource: sourceSide.stdResult.toStandard,
          fromStandardTarget: targetSide.stdResult.fromStandard,
          toStandardTarget: targetSide.stdResult.toStandard,
          phiRaw: parsed.phi,
          psiRaw: parsed.psi,
        });
        setStdPhiInputs(mapToInputStrings(lifted.phiStd, flatSourceStd.generators));
        setStdPsiInputs(mapToInputStrings(lifted.psiStd, flatTargetStd.generators));
      }
    }
  };

  const handleStdMapInputChange = (
    dir: 'phi' | 'psi',
    gen: number,
    value: string
  ) => {
    const nextPhiInputs =
      dir === 'phi' ? { ...stdPhiInputs, [gen]: value } : stdPhiInputs;
    const nextPsiInputs =
      dir === 'psi' ? { ...stdPsiInputs, [gen]: value } : stdPsiInputs;

    if (dir === 'phi') setStdPhiInputs(nextPhiInputs);
    else setStdPsiInputs(nextPsiInputs);

    setLastEditedEdge('std');
    clearVerifications();

    // Live-sync pulled raw maps when both standardizations exist
    if (
      sourceSide.raw &&
      targetSide.raw &&
      sourceSide.stdResult &&
      targetSide.stdResult &&
      flatSourceStd &&
      flatTargetStd
    ) {
      const parsed = parseAndValidateMapPair(
        flatSourceStd,
        flatTargetStd,
        nextPhiInputs,
        nextPsiInputs
      );
      if (parsed.phi && parsed.psi) {
        const pulled = pullMapsStandardToRaw({
          sourceRawGenerators: sourceSide.raw.generators,
          targetRawGenerators: targetSide.raw.generators,
          fromStandardSource: sourceSide.stdResult.fromStandard,
          toStandardSource: sourceSide.stdResult.toStandard,
          fromStandardTarget: targetSide.stdResult.fromStandard,
          toStandardTarget: targetSide.stdResult.toStandard,
          phiStd: parsed.phi,
          psiStd: parsed.psi,
        });
        setRawPhiInputs(
          mapToInputStrings(pulled.phiRaw, sourceSide.raw.generators)
        );
        setRawPsiInputs(
          mapToInputStrings(pulled.psiRaw, targetSide.raw.generators)
        );
      }
    }
  };

  const handleSwapSourceTarget = () => {
    if (!sourceSide.inputText && !targetSide.inputText) return;
    setSourceSide(targetSide);
    setTargetSide(sourceSide);
    setRawPhiInputs(rawPsiInputs);
    setRawPsiInputs(rawPhiInputs);
    setStdPhiInputs(stdPsiInputs);
    setStdPsiInputs(stdPhiInputs);
    setRawManualDrafts((prev) => swapManualDraftKeys(prev));
    setStdManualDrafts((prev) => swapManualDraftKeys(prev));
    clearVerifications();
  };

  const handleAutoVerify = async () => {
    setBusy(true);
    setSavedCert(null);
    setSaveError(null);

    if (effectiveCertScope === 'raw') {
      if (
        !sourceSide.raw ||
        !targetSide.raw ||
        !parsedRawMaps.phi ||
        !parsedRawMaps.psi
      ) {
        setBusy(false);
        return;
      }
      setRawVerification(null);
      setStdVerification(null);
      try {
        const res = await verifyRawIsomorphismWithWorker(
          sourceSide.raw,
          targetSide.raw,
          parsedRawMaps.phi,
          parsedRawMaps.psi,
          undefined,
          { timeoutMs, maxRules }
        );
        setRawVerification({
          result: res,
          phi: parsedRawMaps.phi,
          psi: parsedRawMaps.psi,
          origin: 'auto',
          verifiedBy: 'proof-kb-v1',
        });

        if (res.valid && res.witnesses && bothStdReady) {
          const induced = computeInducedStdVerification(
            sourceSide,
            targetSide,
            parsedRawMaps.phi,
            parsedRawMaps.psi,
            res.witnesses,
            'auto'
          );
          if (induced) {
            setStdVerification(induced.verification);
            if (flatSourceStd && flatTargetStd) {
              setStdPhiInputs(
                mapToInputStrings(induced.phiStd, flatSourceStd.generators)
              );
              setStdPsiInputs(
                mapToInputStrings(induced.psiStd, flatTargetStd.generators)
              );
            }
          }
        }
      } catch (err) {
        setRawVerification({
          result: {
            valid: false,
            status: 'timeout',
            error: err instanceof Error ? err.message : String(err),
          },
          phi: parsedRawMaps.phi,
          psi: parsedRawMaps.psi,
          origin: 'auto',
          verifiedBy: 'proof-kb-v1',
        });
      } finally {
        setBusy(false);
      }
    } else {
      if (
        !sourceStd ||
        !targetStd ||
        !parsedStdMaps.phi ||
        !parsedStdMaps.psi
      ) {
        setBusy(false);
        return;
      }
      setStdVerification(null);
      setRawVerification(null);
      try {
        const res = await getMathEngine().verifyIsomorphism(
          sourceStd,
          targetStd,
          parsedStdMaps.phi,
          parsedStdMaps.psi,
          undefined,
          { timeoutMs, maxRules }
        );
        setStdVerification({
          result: res,
          phi: parsedStdMaps.phi,
          psi: parsedStdMaps.psi,
          origin: 'auto',
          verifiedBy: 'proof-kb-v1',
        });

        if (res.valid && res.witnesses && sourceSide.raw && targetSide.raw) {
          const induced = computeInducedRawVerification(
            sourceSide,
            targetSide,
            parsedStdMaps.phi,
            parsedStdMaps.psi,
            res.witnesses,
            'auto'
          );
          if (induced) {
            setRawVerification(induced.verification);
            setRawPhiInputs(
              mapToInputStrings(induced.phiRaw, sourceSide.raw.generators)
            );
            setRawPsiInputs(
              mapToInputStrings(induced.psiRaw, targetSide.raw.generators)
            );
          }
        }
      } catch (err) {
        setStdVerification({
          result: {
            valid: false,
            status: 'timeout',
            error: err instanceof Error ? err.message : String(err),
          },
          phi: parsedStdMaps.phi,
          psi: parsedStdMaps.psi,
          origin: 'auto',
          verifiedBy: 'proof-kb-v1',
        });
      } finally {
        setBusy(false);
      }
    }
  };

  const handleManualVerify = () => {
    setSavedCert(null);
    setSaveError(null);

    const activeDrafts =
      effectiveCertScope === 'raw' ? rawManualDrafts : stdManualDrafts;

    const buildList = (
      kind: string,
      count: number
    ): ConjugateProductWitness[] => {
      const out: ConjugateProductWitness[] = [];
      for (let i = 0; i < count; i++) {
        const drafts = activeDrafts[`${kind}:${i}`] ?? [];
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

    if (effectiveCertScope === 'raw') {
      if (
        !sourceSide.raw ||
        !targetSide.raw ||
        !parsedRawMaps.phi ||
        !parsedRawMaps.psi ||
        !rawObligations
      ) {
        return;
      }
      setRawVerification(null);
      setStdVerification(null);
      try {
        const bundle: IsomorphismWitnessBundle = {
          phiRelatorWitnesses: buildList(
            'phi_relator',
            rawObligations.phiRelators.length
          ),
          psiRelatorWitnesses: buildList(
            'psi_relator',
            rawObligations.psiRelators.length
          ),
          psiPhiIdentityWitnesses: buildList(
            'psi_phi_id',
            rawObligations.psiPhiIds.length
          ),
          phiPsiIdentityWitnesses: buildList(
            'phi_psi_id',
            rawObligations.phiPsiIds.length
          ),
        };
        const res = verifyRawIsomorphismCertificate(
          sourceSide.raw,
          targetSide.raw,
          parsedRawMaps.phi,
          parsedRawMaps.psi,
          bundle
        );
        setRawVerification({
          result: res,
          phi: parsedRawMaps.phi,
          psi: parsedRawMaps.psi,
          origin: 'manual',
          verifiedBy: 'manual-conjugate-v1',
        });
        if (res.valid && res.witnesses && bothStdReady) {
          const induced = computeInducedStdVerification(
            sourceSide,
            targetSide,
            parsedRawMaps.phi,
            parsedRawMaps.psi,
            res.witnesses,
            'manual'
          );
          if (induced) {
            setStdVerification(induced.verification);
            if (flatSourceStd && flatTargetStd) {
              setStdPhiInputs(
                mapToInputStrings(induced.phiStd, flatSourceStd.generators)
              );
              setStdPsiInputs(
                mapToInputStrings(induced.psiStd, flatTargetStd.generators)
              );
            }
          }
        }
      } catch (err) {
        setRawVerification({
          result: {
            valid: false,
            status: 'invalid',
            error: err instanceof Error ? err.message : String(err),
          },
          phi: parsedRawMaps.phi,
          psi: parsedRawMaps.psi,
          origin: 'manual',
          verifiedBy: 'manual-conjugate-v1',
        });
      }
    } else {
      if (
        !sourceStd ||
        !targetStd ||
        !parsedStdMaps.phi ||
        !parsedStdMaps.psi ||
        !stdObligations
      ) {
        return;
      }
      setStdVerification(null);
      setRawVerification(null);
      try {
        const bundle: IsomorphismWitnessBundle = {
          phiRelatorWitnesses: buildList(
            'phi_relator',
            stdObligations.phiRelators.length
          ),
          psiRelatorWitnesses: buildList(
            'psi_relator',
            stdObligations.psiRelators.length
          ),
          psiPhiIdentityWitnesses: buildList(
            'psi_phi_id',
            stdObligations.psiPhiIds.length
          ),
          phiPsiIdentityWitnesses: buildList(
            'phi_psi_id',
            stdObligations.phiPsiIds.length
          ),
        };
        const res = verifyIsomorphismCertificate(
          sourceStd,
          targetStd,
          parsedStdMaps.phi,
          parsedStdMaps.psi,
          bundle
        );
        setStdVerification({
          result: res,
          phi: parsedStdMaps.phi,
          psi: parsedStdMaps.psi,
          origin: 'manual',
          verifiedBy: 'manual-conjugate-v1',
        });
        if (res.valid && res.witnesses && sourceSide.raw && targetSide.raw) {
          const induced = computeInducedRawVerification(
            sourceSide,
            targetSide,
            parsedStdMaps.phi,
            parsedStdMaps.psi,
            res.witnesses,
            'manual'
          );
          if (induced) {
            setRawVerification(induced.verification);
            setRawPhiInputs(
              mapToInputStrings(induced.phiRaw, sourceSide.raw.generators)
            );
            setRawPsiInputs(
              mapToInputStrings(induced.psiRaw, targetSide.raw.generators)
            );
          }
        }
      } catch (err) {
        setStdVerification({
          result: {
            valid: false,
            status: 'invalid',
            error: err instanceof Error ? err.message : String(err),
          },
          phi: parsedStdMaps.phi,
          psi: parsedStdMaps.psi,
          origin: 'manual',
          verifiedBy: 'manual-conjugate-v1',
        });
      }
    }
  };

  const handleSave = async () => {
    if (
      !sourceStd ||
      !targetStd ||
      !stdVerification?.result.valid ||
      !stdVerification.result.witnesses
    ) {
      return;
    }
    setSaveError(null);
    const cert: IsomorphismCertificate = {
      id: `local_${Date.now().toString(36)}`,
      sourceId: sourceStd.id,
      targetId: targetStd.id,
      phi: stdVerification.phi,
      psi: stdVerification.psi,
      witnesses: stdVerification.result.witnesses,
      verifiedBy: stdVerification.verifiedBy,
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

  const activeObligations =
    effectiveCertScope === 'raw' ? rawObligations : stdObligations;
  const activeSourcePres =
    effectiveCertScope === 'raw' ? sourceSide.raw : flatSourceStd;
  const activeTargetPres =
    effectiveCertScope === 'raw' ? targetSide.raw : flatTargetStd;
  const activeVerification =
    effectiveCertScope === 'raw' ? rawVerification : stdVerification;
  const activeDrafts =
    effectiveCertScope === 'raw' ? rawManualDrafts : stdManualDrafts;
  const setActiveDrafts =
    effectiveCertScope === 'raw' ? setRawManualDrafts : setStdManualDrafts;
  const activeParsedMaps =
    effectiveCertScope === 'raw' ? parsedRawMaps : parsedStdMaps;

  const addFactor = (key: string) => {
    setActiveDrafts((prev) => ({
      ...prev,
      [key]: [...(prev[key] ?? []), { conjugator: '', relatorIndex: 0, sign: 1 }],
    }));
  };

  const updateFactor = (
    key: string,
    idx: number,
    patch: Partial<ManualFactorDraft>
  ) => {
    setActiveDrafts((prev) => {
      const list = (prev[key] ?? []).slice();
      list[idx] = { ...list[idx], ...patch };
      return { ...prev, [key]: list };
    });
  };

  const removeFactor = (key: string, idx: number) => {
    setActiveDrafts((prev) => ({
      ...prev,
      [key]: (prev[key] ?? []).filter((_, i) => i !== idx),
    }));
  };

  const activeObligationRows = activeObligations
    ? [
        ...activeObligations.phiRelators.map((o) => ({
          key: `phi_relator:${o.index}`,
          label: `${effectiveCertScope === 'raw' ? 'Φ' : 'Φ_std'}(r${intToSubscript(o.index + 1)}) = 1 in ${effectiveCertScope === 'raw' ? 'Q' : 'Q_std'}`,
          word: o.word,
          relatorCount: activeTargetPres?.relators.length ?? 0,
          relators: activeTargetPres?.relators ?? [],
          relSym: 's' as const,
          verifiedWitness:
            activeVerification?.result.witnesses?.phiRelatorWitnesses[o.index],
        })),
        ...activeObligations.psiRelators.map((o) => ({
          key: `psi_relator:${o.index}`,
          label: `${effectiveCertScope === 'raw' ? 'Ψ' : 'Ψ_std'}(s${intToSubscript(o.index + 1)}) = 1 in ${effectiveCertScope === 'raw' ? 'P' : 'P_std'}`,
          word: o.word,
          relatorCount: activeSourcePres?.relators.length ?? 0,
          relators: activeSourcePres?.relators ?? [],
          relSym: 'r' as const,
          verifiedWitness:
            activeVerification?.result.witnesses?.psiRelatorWitnesses[o.index],
        })),
        ...activeObligations.psiPhiIds.map((o) => {
          const genSym = letterToString(o.generator ?? o.index + 1, true);
          return {
            key: `psi_phi_id:${o.index}`,
            label: `${effectiveCertScope === 'raw' ? 'Ψ(Φ(' : 'Ψ_std(Φ_std('}${genSym}))·${genSym}⁻¹ = 1 in ${effectiveCertScope === 'raw' ? 'P' : 'P_std'}`,
            word: o.word,
            relatorCount: activeSourcePres?.relators.length ?? 0,
            relators: activeSourcePres?.relators ?? [],
            relSym: 'r' as const,
            verifiedWitness:
              activeVerification?.result.witnesses?.psiPhiIdentityWitnesses[
                o.index
              ],
          };
        }),
        ...activeObligations.phiPsiIds.map((o) => {
          const genSym = letterToString(o.generator ?? o.index + 1, true);
          return {
            key: `phi_psi_id:${o.index}`,
            label: `${effectiveCertScope === 'raw' ? 'Φ(Ψ(' : 'Φ_std(Ψ_std('}${genSym}))·${genSym}⁻¹ = 1 in ${effectiveCertScope === 'raw' ? 'Q' : 'Q_std'}`,
            word: o.word,
            relatorCount: activeTargetPres?.relators.length ?? 0,
            relators: activeTargetPres?.relators ?? [],
            relSym: 's' as const,
            verifiedWitness:
              activeVerification?.result.witnesses?.phiPsiIdentityWitnesses[
                o.index
              ],
          };
        }),
      ]
    : [];

  const rawArrowColor = rawVerification?.result.valid
    ? 'var(--success)'
    : effectiveCertScope === 'raw' && bothRawReady
      ? 'var(--accent)'
      : 'var(--text-muted)';

  const stdArrowColor = stdVerification?.result.valid
    ? 'var(--success)'
    : effectiveCertScope === 'std' && bothStdReady
      ? 'var(--accent)'
      : 'var(--text-muted)';

  const renderRawCorner = (which: 'source' | 'target') => {
    const isSource = which === 'source';
    const side = isSource ? sourceSide : targetSide;
    const locked = isSource && lockSource;
    const label = isSource ? 'Source P' : 'Target Q';
    const placeholder = isSource
      ? 'r, s | r^3, s^2, srsr'
      : 'x, y | x^2, y^2, (xy)^3';

    return (
      <div className="comm-corner">
        <div className="flex-between" style={{ marginBottom: '0.35rem' }}>
          <span className="comm-corner-label">{label}</span>
          {side.raw && (
            <span
              className={`badge ${side.stdResult ? 'badge-true' : 'badge-info'}`}
              style={{ fontSize: '0.7rem' }}
            >
              {locked ? 'Standard' : side.stdResult ? 'Standardized' : 'Raw'}
            </span>
          )}
        </div>

        {locked && side.stdResult ? (
          <PresentationDisplay
            presentation={side.stdResult.standard}
            showFactors={false}
          />
        ) : (
          <>
            <input
              className="input"
              style={{ fontSize: '0.86rem', padding: '0.42rem 0.6rem' }}
              value={side.inputText}
              onChange={(e) => handleSideTextChange(which, e.target.value)}
              placeholder={placeholder}
              spellCheck={false}
              aria-label={label}
            />
            {side.parseError && (
              <div
                style={{
                  marginTop: '0.35rem',
                  fontSize: '0.78rem',
                  color: side.inputText.includes('|')
                    ? 'var(--danger)'
                    : 'var(--text-muted)',
                }}
              >
                {side.parseError}
              </div>
            )}
            <div style={{ marginTop: '0.45rem', minHeight: '1.4rem' }}>
              {side.raw ? (
                <span className="math-expr" style={{ fontSize: '0.92rem' }}>
                  {formatRawPresentation(side.raw, wordStyle)}
                </span>
              ) : !side.inputText.trim() ? (
                <span className="muted" style={{ fontSize: '0.78rem' }}>
                  Format: <code>gens | relators</code>
                </span>
              ) : null}
            </div>
          </>
        )}
      </div>
    );
  };

  const renderVerticalEdge = (which: 'source' | 'target') => {
    const isSource = which === 'source';
    const side = isSource ? sourceSide : targetSide;
    const locked = isSource && lockSource;
    const flatStd = side.stdResult
      ? flattenStandardPresentation(side.stdResult.standard)
      : null;
    const arrowColor = side.stdResult ? 'var(--accent)' : 'var(--text-muted)';

    return (
      <div className="comm-edge-v">
        <VerticalDoubleArrowSvg color={arrowColor} />
        <div className="comm-edge-v-info">
          <div className="flex-row" style={{ gap: '0.35rem' }}>
            <span className="comm-map-symbol">
              α<sub>{isSource ? 'P' : 'Q'}</sub>
            </span>
            {side.stdResult && (
              <span style={{ color: 'var(--success)', fontWeight: 700 }} title="Witnessed standardization">
                ✓
              </span>
            )}
          </div>

          {locked ? (
            <span className="muted" style={{ fontSize: '0.78rem' }}>
              identity (already standard)
            </span>
          ) : !side.raw ? (
            <span className="muted" style={{ fontSize: '0.78rem' }}>
              Enter {isSource ? 'P' : 'Q'} first
            </span>
          ) : !side.stdResult ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              style={{ alignSelf: 'flex-start', marginTop: '0.15rem' }}
              onClick={() => handleStandardizeSide(which)}
            >
              Standardize {isSource ? 'P' : 'Q'}
            </button>
          ) : (
            flatStd && (
              <div style={{ fontFamily: 'var(--mono)', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                <div>
                  {formatMapSummary(
                    side.stdResult.toStandard,
                    side.raw.generators,
                    wordStyle
                  )}
                </div>
                <div>
                  {formatMapSummary(
                    side.stdResult.fromStandard,
                    flatStd.generators,
                    wordStyle
                  )}
                </div>
                {side.stdResult.eliminatedAbbreviations.length > 0 && (
                  <div style={{ fontFamily: 'var(--sans)', fontSize: '0.74rem', marginTop: '0.15rem' }}>
                    Eliminated:{' '}
                    {side.stdResult.eliminatedAbbreviations
                      .map(
                        (ab) =>
                          `${letterToString(ab.generator, true)}=${wordToDisplay(
                            ab.replacement,
                            wordStyle
                          )}`
                      )
                      .join(', ')}
                  </div>
                )}
              </div>
            )
          )}
        </div>
      </div>
    );
  };

  const renderStdCorner = (which: 'source' | 'target') => {
    const isSource = which === 'source';
    const side = isSource ? sourceSide : targetSide;

    return (
      <div
        className={`comm-corner ${side.stdResult ? 'comm-corner-std-ready' : ''}`}
      >
        <div className="flex-between" style={{ marginBottom: '0.35rem' }}>
          <span className="comm-corner-label">
            Standard {isSource ? 'P' : 'Q'}
            <sub>std</sub>
          </span>
          {side.stdResult && (
            <a
              href={buildGroupHref(side.stdResult.standard.id)}
              style={{ fontSize: '0.76rem' }}
            >
              Entry ↗
            </a>
          )}
        </div>
        {side.stdResult ? (
          <PresentationDisplay
            presentation={side.stdResult.standard}
            showFactors={false}
          />
        ) : (
          <div className="muted" style={{ fontSize: '0.82rem', fontStyle: 'italic' }}>
            Not standardized yet
          </div>
        )}
      </div>
    );
  };

  const centerHub = (() => {
    if (!bothRawReady) {
      return {
        symbol: '↺',
        color: 'var(--text-muted)',
        title: 'Commutative Square',
        sub: 'Enter Source P and Target Q to begin',
      };
    }
    if (!bothStdReady && !rawVerification?.result.valid) {
      return {
        symbol: '↓',
        color: 'var(--accent)',
        title: 'Raw isomorphism ready',
        sub: 'Verify top arrows now, or standardize P & Q to lift',
      };
    }
    if (!bothStdReady && rawVerification?.result.valid) {
      return {
        symbol: '↓',
        color: 'var(--success)',
        title: 'Raw P ≅ Q verified',
        sub: 'Standardize both sides to auto-lift the certificate',
      };
    }
    if (bothStdReady && !stdVerification?.result.valid) {
      return {
        symbol: '↺',
        color: 'var(--accent)',
        title: 'Square commutes',
        sub:
          lastEditedEdge === 'raw'
            ? 'Maps lifted top → bottom · verify either edge'
            : 'Maps pulled bottom → top · verify either edge',
      };
    }
    return {
      symbol: '✓',
      color: 'var(--success)',
      title: 'Square commutes · Certified',
      sub: 'Ready to link P_std ≅ Q_std in the Atlas',
    };
  })();

  return (
    <div className="comm-square-shell">
      <div className="comm-square-toolbar">
        <span className="muted" style={{ fontSize: '0.82rem' }}>
          Click either horizontal morphism to select it for verification below
        </span>
        {!lockSource && (
          <button
            type="button"
            className="btn btn-sm"
            disabled={!sourceSide.inputText && !targetSide.inputText}
            onClick={handleSwapSourceTarget}
            title="Swap Source and Target presentations along with Φ and Ψ"
          >
            ⇄ Swap Source ↔ Target
          </button>
        )}
      </div>

      {/* OPEN 3x3 COMMUTATIVE SQUARE */}
      <div className="comm-square-canvas">
        <div className="comm-square-grid">
          {/* ROW 1: Source P (left) | Raw Morphism Φ/Ψ (middle) | Target Q (right) */}
          {renderRawCorner('source')}

          <div
            role="button"
            tabIndex={0}
            className={`comm-edge-h ${effectiveCertScope === 'raw' && bothRawReady ? 'is-selected' : ''}`}
            onClick={() => setCertScope('raw')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') setCertScope('raw');
            }}
          >
            <div className="comm-map-line">
              <div className="comm-map-entries">
                <span className="comm-map-symbol">Φ:</span>
                {!bothRawReady || !sourceSide.raw ? (
                  <span className="muted" style={{ fontSize: '0.78rem', fontStyle: 'italic' }}>
                    Enter P &amp; Q
                  </span>
                ) : sourceSide.raw.generators.length === 0 ? (
                  <span className="muted" style={{ fontSize: '0.78rem' }}>trivial</span>
                ) : (
                  sourceSide.raw.generators.map((g) => (
                    <label
                      key={`raw-phi-${g}`}
                      className="comm-gen-pair"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="comm-gen-label">
                        {letterToString(g, true)}↦
                      </span>
                      <input
                        className="comm-gen-input"
                        value={rawPhiInputs[g] ?? ''}
                        onChange={(e) =>
                          handleRawMapInputChange('phi', g, e.target.value)
                        }
                        placeholder="1"
                        spellCheck={false}
                      />
                    </label>
                  ))
                )}
              </div>
              {rawVerification?.result.valid && (
                <span className="badge badge-true" style={{ fontSize: '0.7rem' }}>
                  {rawVerification.origin === 'induced' ? '✓ Induced' : '✓ Verified'}
                </span>
              )}
            </div>

            <RightArrowSvg color={rawArrowColor} />
            <LeftArrowSvg color={rawArrowColor} />

            <div className="comm-map-line">
              <div className="comm-map-entries">
                <span className="comm-map-symbol">Ψ:</span>
                {!bothRawReady || !targetSide.raw ? (
                  <span className="muted" style={{ fontSize: '0.78rem', fontStyle: 'italic' }}>
                    inverse map
                  </span>
                ) : targetSide.raw.generators.length === 0 ? (
                  <span className="muted" style={{ fontSize: '0.78rem' }}>trivial</span>
                ) : (
                  targetSide.raw.generators.map((g) => (
                    <label
                      key={`raw-psi-${g}`}
                      className="comm-gen-pair"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="comm-gen-label">
                        {letterToString(g, true)}↦
                      </span>
                      <input
                        className="comm-gen-input"
                        value={rawPsiInputs[g] ?? ''}
                        onChange={(e) =>
                          handleRawMapInputChange('psi', g, e.target.value)
                        }
                        placeholder="1"
                        spellCheck={false}
                      />
                    </label>
                  ))
                )}
              </div>
            </div>

            {bothRawReady && parsedRawMaps.error && (
              <div style={{ marginTop: '0.3rem', fontSize: '0.76rem', color: 'var(--danger)' }}>
                {parsedRawMaps.error}
              </div>
            )}
          </div>

          {renderRawCorner('target')}

          {/* ROW 2: Vertical α_P (left) | Center Hub (middle) | Vertical α_Q (right) */}
          {renderVerticalEdge('source')}

          <div className="comm-center-hub">
            <div className="comm-center-symbol" style={{ color: centerHub.color }}>
              {centerHub.symbol}
            </div>
            <div style={{ fontSize: '0.82rem', fontWeight: 650 }}>
              {centerHub.title}
            </div>
            <div className="muted" style={{ fontSize: '0.76rem', marginTop: '0.15rem' }}>
              {centerHub.sub}
            </div>
          </div>

          {renderVerticalEdge('target')}

          {/* ROW 3: Standard P_std (left) | Standard Morphism Φ_std/Ψ_std (middle) | Standard Q_std (right) */}
          {renderStdCorner('source')}

          <div
            role="button"
            tabIndex={bothStdReady ? 0 : -1}
            className={`comm-edge-h ${
              !bothStdReady
                ? 'is-disabled'
                : effectiveCertScope === 'std'
                  ? 'is-selected'
                  : ''
            }`}
            onClick={() => {
              if (bothStdReady) setCertScope('std');
            }}
            onKeyDown={(e) => {
              if (bothStdReady && (e.key === 'Enter' || e.key === ' ')) {
                setCertScope('std');
              }
            }}
          >
            <div className="comm-map-line">
              <div className="comm-map-entries">
                <span className="comm-map-symbol">
                  Φ<sub>std</sub>:
                </span>
                {!bothStdReady || !flatSourceStd ? (
                  <span className="muted" style={{ fontSize: '0.78rem', fontStyle: 'italic' }}>
                    Standardize P &amp; Q to lift
                  </span>
                ) : flatSourceStd.generators.length === 0 ? (
                  <span className="muted" style={{ fontSize: '0.78rem' }}>trivial</span>
                ) : (
                  flatSourceStd.generators.map((g) => (
                    <label
                      key={`std-phi-${g}`}
                      className="comm-gen-pair"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="comm-gen-label">
                        {letterToString(g, true)}↦
                      </span>
                      <input
                        className="comm-gen-input"
                        value={stdPhiInputs[g] ?? ''}
                        onChange={(e) =>
                          handleStdMapInputChange('phi', g, e.target.value)
                        }
                        placeholder="1"
                        spellCheck={false}
                      />
                    </label>
                  ))
                )}
              </div>
              {stdVerification?.result.valid && (
                <span className="badge badge-true" style={{ fontSize: '0.7rem' }}>
                  {stdVerification.origin === 'induced' ? '✓ Auto-Lifted' : '✓ Verified'}
                </span>
              )}
            </div>

            <RightArrowSvg color={stdArrowColor} />
            <LeftArrowSvg color={stdArrowColor} />

            <div className="comm-map-line">
              <div className="comm-map-entries">
                <span className="comm-map-symbol">
                  Ψ<sub>std</sub>:
                </span>
                {!bothStdReady || !flatTargetStd ? (
                  <span className="muted" style={{ fontSize: '0.78rem', fontStyle: 'italic' }}>
                    induced inverse
                  </span>
                ) : flatTargetStd.generators.length === 0 ? (
                  <span className="muted" style={{ fontSize: '0.78rem' }}>trivial</span>
                ) : (
                  flatTargetStd.generators.map((g) => (
                    <label
                      key={`std-psi-${g}`}
                      className="comm-gen-pair"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="comm-gen-label">
                        {letterToString(g, true)}↦
                      </span>
                      <input
                        className="comm-gen-input"
                        value={stdPsiInputs[g] ?? ''}
                        onChange={(e) =>
                          handleStdMapInputChange('psi', g, e.target.value)
                        }
                        placeholder="1"
                        spellCheck={false}
                      />
                    </label>
                  ))
                )}
              </div>
            </div>

            {bothStdReady && parsedStdMaps.error && (
              <div style={{ marginTop: '0.3rem', fontSize: '0.76rem', color: 'var(--danger)' }}>
                {parsedStdMaps.error}
              </div>
            )}
          </div>

          {renderStdCorner('target')}
        </div>
      </div>

      {conflicts.length > 0 && (
        <div style={{ padding: '0 1.2rem' }}>
          <ConflictWarningBanner conflicts={conflicts} />
        </div>
      )}

      {/* ATTACHED VERIFICATION & LINKING STRIP */}
      <div className="comm-verify-strip">
        <div className="flex-between" style={{ marginBottom: bothRawReady ? '0.75rem' : 0 }}>
          <div className="flex-row" style={{ gap: '0.5rem' }}>
            <span style={{ fontWeight: 650, fontSize: '0.86rem' }}>Certify:</span>
            <div className="scope-pills" role="tablist" aria-label="Certificate edge">
              <button
                type="button"
                role="tab"
                aria-selected={effectiveCertScope === 'raw'}
                className={`scope-pill ${effectiveCertScope === 'raw' ? 'active' : ''}`}
                onClick={() => setCertScope('raw')}
              >
                Top: Raw (P ⇄ Q)
                {rawVerification?.result.valid && (
                  <span style={{ color: 'var(--success)' }}>✓</span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={effectiveCertScope === 'std'}
                disabled={!bothStdReady}
                className={`scope-pill ${effectiveCertScope === 'std' ? 'active' : ''}`}
                onClick={() => setCertScope('std')}
                title={
                  bothStdReady
                    ? 'Verify directly on the standard presentations'
                    : 'Standardize both Source and Target to unlock'
                }
              >
                Bottom: Standard (P_std ⇄ Q_std)
                {stdVerification?.result.valid && (
                  <span style={{ color: 'var(--success)' }}>✓</span>
                )}
              </button>
            </div>
          </div>

          {bothRawReady && (
            <div className="scope-pills" role="tablist" aria-label="Verification method">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'auto'}
                className={`scope-pill ${mode === 'auto' ? 'active' : ''}`}
                onClick={() => setMode('auto')}
              >
                Auto-Verify (KB)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'manual'}
                className={`scope-pill ${mode === 'manual' ? 'active' : ''}`}
                onClick={() => setMode('manual')}
              >
                Manual Witnesses ({activeObligationRows.length})
              </button>
            </div>
          )}
        </div>

        {!bothRawReady ? (
          <p className="muted" style={{ margin: '0.5rem 0 0', fontSize: '0.84rem' }}>
            Enter both Source P and Target Q at the top corners to edit the isomorphism along
            the arrows and verify certificates.
          </p>
        ) : (
          <>
            {mode === 'auto' ? (
              <div className="flex-row" style={{ gap: '0.65rem' }}>
                <label className="muted" style={{ fontSize: '0.82rem' }}>
                  Timeout (ms):{' '}
                  <input
                    type="number"
                    className="input"
                    style={{
                      width: 88,
                      display: 'inline-block',
                      padding: '0.3rem 0.45rem',
                      fontSize: '0.84rem',
                    }}
                    value={timeoutMs}
                    min={500}
                    max={30000}
                    step={500}
                    onChange={(e) => setTimeoutMs(Number(e.target.value) || 4000)}
                  />
                </label>
                <label className="muted" style={{ fontSize: '0.82rem' }}>
                  Max rules:{' '}
                  <input
                    type="number"
                    className="input"
                    style={{
                      width: 88,
                      display: 'inline-block',
                      padding: '0.3rem 0.45rem',
                      fontSize: '0.84rem',
                    }}
                    value={maxRules}
                    min={100}
                    max={20000}
                    step={500}
                    onChange={(e) => setMaxRules(Number(e.target.value) || 2500)}
                  />
                </label>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busy || !activeParsedMaps.phi || !activeParsedMaps.psi}
                  onClick={handleAutoVerify}
                >
                  {busy
                    ? 'Searching for witness...'
                    : effectiveCertScope === 'raw'
                      ? 'Auto-Verify Raw (P ⇄ Q)'
                      : 'Auto-Verify Standard (P_std ⇄ Q_std)'}
                </button>
                {busy && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => {
                      cancelActiveMathWorker();
                      setBusy(false);
                    }}
                  >
                    Cancel
                  </button>
                )}
              </div>
            ) : (
              <div>
                <p className="muted" style={{ marginTop: 0, fontSize: '0.82rem' }}>
                  For each obligation word <code>w</code> on{' '}
                  <strong>
                    {effectiveCertScope === 'raw' ? 'P ⇄ Q' : 'P_std ⇄ Q_std'}
                  </strong>
                  , specify conjugate factors <code>uᵢ · rⱼ^εᵢ · uᵢ⁻¹</code> whose
                  free-group product equals <code>w</code>. Empty words (<code>ε</code>)
                  require 0 factors.
                </p>
                {activeObligationRows.map((row) => {
                  const factors = activeDrafts[row.key] ?? [];
                  return (
                    <div
                      key={row.key}
                      style={{
                        border: '1px solid var(--border)',
                        borderRadius: 8,
                        padding: '0.65rem',
                        marginBottom: '0.5rem',
                        background: 'var(--surface)',
                      }}
                    >
                      <div className="flex-between" style={{ marginBottom: '0.35rem' }}>
                        <div style={{ fontSize: '0.86rem' }}>
                          <strong>{row.label}</strong>:{' '}
                          <span className="math-expr" style={{ fontSize: '0.86rem' }}>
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
                        <div className="muted" style={{ fontSize: '0.8rem' }}>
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
                                updateFactor(row.key, fIdx, {
                                  conjugator: e.target.value,
                                })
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
                                  {row.relSym}
                                  {rIdx + 1}: {wordToDisplay(rel, wordStyle)}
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
                  className="btn btn-primary btn-sm"
                  disabled={!activeParsedMaps.phi || !activeParsedMaps.psi}
                  onClick={handleManualVerify}
                >
                  Verify {effectiveCertScope === 'raw' ? 'Raw' : 'Standard'} Witnesses
                  Deterministically
                </button>
              </div>
            )}

            {activeVerification && (
              <div
                className={`alert ${
                  activeVerification.result.valid
                    ? 'alert-success'
                    : activeVerification.result.status === 'timeout'
                      ? 'alert-warning'
                      : 'alert-error'
                }`}
                style={{ marginTop: '0.8rem', marginBottom: 0, padding: '0.7rem 0.9rem' }}
              >
                {activeVerification.result.valid ? (
                  <div>
                    <strong>
                      {effectiveCertScope === 'raw'
                        ? activeVerification.origin === 'induced'
                          ? 'Non-Standard Certificate Induced & Verified!'
                          : 'Non-Standard Certificate Verified!'
                        : activeVerification.origin === 'induced'
                          ? 'Standard Certificate Auto-Lifted & Verified!'
                          : 'Standard Certificate Verified!'}
                    </strong>{' '}
                    All {activeObligationRows.length} conjugate-product identities passed
                    deterministic free-group verification.
                    {activeObligationRows.length > 0 && (
                      <details style={{ marginTop: '0.45rem' }}>
                        <summary>
                          Inspect {activeObligationRows.length} verified witnesses
                        </summary>
                        <div className="witness-list">
                          {activeObligationRows.map((row) => (
                            <div key={row.key} className="witness-row">
                              <div className="witness-meta">{row.label}</div>
                              <div>
                                {wordToDisplay(row.word, wordStyle)} ={' '}
                                {formatWitnessExpression(
                                  row.verifiedWitness ?? [],
                                  row.relators,
                                  row.relSym,
                                  wordStyle,
                                  false
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                  </div>
                ) : (
                  <div>
                    <strong>
                      {activeVerification.result.status === 'timeout'
                        ? 'Could not verify automatically within budget'
                        : 'Verification Failed'}
                    </strong>
                    <div>{activeVerification.result.error}</div>
                    {activeVerification.result.failedObligation && (
                      <div style={{ marginTop: '0.3rem', fontFamily: 'var(--mono)' }}>
                        Expected:{' '}
                        {wordToAscii(
                          activeVerification.result.failedObligation.expectedWord
                        ) || 'ε'}{' '}
                        | Got:{' '}
                        {wordToAscii(
                          activeVerification.result.failedObligation.actualWord
                        ) || 'ε'}
                      </div>
                    )}
                    {activeVerification.result.status === 'timeout' && mode === 'auto' && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ marginTop: '0.45rem' }}
                        onClick={() => setMode('manual')}
                      >
                        Switch to Manual Witness Editor →
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Inline Link Bar (once Standard P_std ⇄ Q_std is verified) */}
            {stdVerification?.result.valid && sourceStd && targetStd ? (
              <div className="comm-link-bar">
                <div className="flex-between" style={{ gap: '0.65rem' }}>
                  <div className="flex-row" style={{ gap: '0.5rem', fontSize: '0.88rem' }}>
                    <strong style={{ color: 'var(--success)' }}>
                      Ready to link:
                    </strong>
                    <span className="math-id">{sourceStd.id}</span>
                    <span>≅</span>
                    <span className="math-id">{targetStd.id}</span>
                    {stdVerification.origin === 'induced' && (
                      <span className="badge badge-true" style={{ fontSize: '0.72rem' }}>
                        Lifted from raw proof
                      </span>
                    )}
                  </div>

                  <div className="flex-row" style={{ gap: '0.5rem' }}>
                    {!savedCert ? (
                      <>
                        <input
                          className="input"
                          style={{
                            width: 220,
                            fontFamily: 'var(--sans)',
                            fontSize: '0.84rem',
                            padding: '0.36rem 0.6rem',
                          }}
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          placeholder="Optional note (e.g. S₃)"
                        />
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={conflicts.length > 0}
                          onClick={handleSave}
                        >
                          Link &amp; Save to Local Atlas
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="badge badge-true">
                          Saved ({savedCert.id})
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
                          {copiedJson ? 'Copied JSON!' : 'Copy JSON'}
                        </button>
                        <a
                          href={buildGitHubSubmissionUrl(savedCert)}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-sm"
                        >
                          Submit to GitHub ↗
                        </a>
                      </>
                    )}
                  </div>
                </div>
                {saveError && (
                  <div className="alert alert-error" style={{ marginTop: '0.5rem', marginBottom: 0 }}>
                    {saveError}
                  </div>
                )}
              </div>
            ) : rawVerification?.result.valid && !bothStdReady ? (
              <div className="comm-link-bar">
                <div className="flex-between" style={{ gap: '0.65rem', fontSize: '0.85rem' }}>
                  <span>
                    <strong>Raw isomorphism verified!</strong> Standardize{' '}
                    {!sourceSide.stdResult && !targetSide.stdResult
                      ? 'both presentations'
                      : !sourceSide.stdResult
                        ? 'Source P'
                        : 'Target Q'}{' '}
                    above to automatically lift the certificate and link in the Atlas.
                  </span>
                  <div className="flex-row">
                    {!sourceSide.stdResult && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => handleStandardizeSide('source')}
                      >
                        Standardize P
                      </button>
                    )}
                    {!targetSide.stdResult && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => handleStandardizeSide('target')}
                      >
                        Standardize Q
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
