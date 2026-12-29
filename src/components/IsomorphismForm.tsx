import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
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
  StandardPresentation,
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
import {
  buildIdentityStandardizationWithWitnesses,
  checkRawPresentationStandard,
  standardizePresentationWithWitnesses,
} from '../math/enumeration/standardize';
import {
  buildRawIsomorphismObligations,
  validateRawGeneratorMap,
  verifyIsomorphismCertificate,
  verifyRawIsomorphismCertificate,
} from '../math/isomorphism/verifyCertificate';
import {
  buildIdentityIsomorphismWitness,
  invertWitnessBundle,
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
  /** True when the entered raw presentation is already literally in standard form. */
  isAlreadyStandard: boolean;
  /** True only when non-standard AND the user clicked Standardize for this side. */
  isExpandedStd: boolean;
  /**
   * Populated with exact identity witnesses when `isAlreadyStandard`, or with
   * full standardization witnesses once `isExpandedStd`.
   */
  stdResult: StandardWithWitnesses | null;
}

interface LowerTransform {
  pres: RawPresentation;
  toLower: GeneratorMap;
  fromLower: GeneratorMap;
  witnesses: IsomorphismWitnessBundle;
  standard: StandardPresentation | null;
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

type DiagramTopology =
  | 'source-only'
  | 'two-nodes'
  | 'line'
  | 'left-triangle'
  | 'right-triangle'
  | 'square';

interface SwapRectSnapshot {
  sourceTop: DOMRect | null;
  targetTop: DOMRect | null;
  sourceBottom: DOMRect | null;
  targetBottom: DOMRect | null;
}

const EMPTY_SIDE: SideState = {
  inputText: '',
  raw: null,
  parseError: null,
  isAlreadyStandard: false,
  isExpandedStd: false,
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
    const stdResult = buildIdentityStandardizationWithWitnesses(sp);
    return {
      inputText: rawPresentationToInputText(raw),
      raw,
      parseError: null,
      isAlreadyStandard: true,
      isExpandedStd: false,
      stdResult,
    };
  } catch {
    return EMPTY_SIDE;
  }
}

function parseSideState(text: string): SideState {
  if (text.trim() === '') {
    return { ...EMPTY_SIDE, inputText: text };
  }
  try {
    const raw = parsePresentation(text);
    const alreadyStd = checkRawPresentationStandard(raw);
    if (alreadyStd) {
      return {
        inputText: text,
        raw,
        parseError: null,
        isAlreadyStandard: true,
        isExpandedStd: false,
        stdResult: buildIdentityStandardizationWithWitnesses(alreadyStd),
      };
    }
    return {
      inputText: text,
      raw,
      parseError: null,
      isAlreadyStandard: false,
      isExpandedStd: false,
      stdResult: null,
    };
  } catch (err) {
    return {
      inputText: text,
      raw: null,
      parseError: err instanceof Error ? err.message : String(err),
      isAlreadyStandard: false,
      isExpandedStd: false,
      stdResult: null,
    };
  }
}

function getLowerTransform(side: SideState): LowerTransform | null {
  if (!side.raw) return null;
  if (side.isExpandedStd && side.stdResult) {
    return {
      pres: flattenStandardPresentation(side.stdResult.standard),
      toLower: side.stdResult.toStandard,
      fromLower: side.stdResult.fromStandard,
      witnesses: side.stdResult.witnesses,
      standard: side.stdResult.standard,
    };
  }
  const id = buildIdentityIsomorphismWitness(side.raw);
  return {
    pres: side.raw,
    toLower: id.phi,
    fromLower: id.psi,
    witnesses: id.witnesses,
    standard:
      side.isAlreadyStandard && side.stdResult ? side.stdResult.standard : null,
  };
}

function emptyMapStrings(
  sourceGens: readonly number[]
): Record<number, string> {
  const out: Record<number, string> = {};
  for (let i = 0; i < sourceGens.length; i++) {
    out[sourceGens[i]] = '';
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
    if (existing !== undefined && existing.trim() !== '') {
      try {
        const w = parseWord(existing);
        keep = w.every((l) => targetSet.has(Math.abs(l)));
      } catch {
        keep = false;
      }
    }
    out[g] = keep ? existing : '';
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
    let incomplete = false;
    const targetSet = new Set<number>(target.generators);
    const sourceSet = new Set<number>(source.generators);

    const phi: GeneratorMap = {};
    for (const g of source.generators) {
      const rawStr = (phiInputs[g] ?? '').trim();
      if (rawStr === '') {
        incomplete = true;
        continue;
      }
      const w = parseWord(rawStr);
      for (const l of w) {
        if (!Number.isInteger(l) || l === 0 || !targetSet.has(Math.abs(l))) {
          return {
            phi: null,
            psi: null,
            error: `Φ(${letterToString(g, true)}) contains invalid target letter ${letterToString(Math.abs(l), true)}`,
          };
        }
      }
      phi[g] = w;
    }

    const psi: GeneratorMap = {};
    for (const g of target.generators) {
      const rawStr = (psiInputs[g] ?? '').trim();
      if (rawStr === '') {
        incomplete = true;
        continue;
      }
      const w = parseWord(rawStr);
      for (const l of w) {
        if (!Number.isInteger(l) || l === 0 || !sourceSet.has(Math.abs(l))) {
          return {
            phi: null,
            psi: null,
            error: `Ψ(${letterToString(g, true)}) contains invalid source letter ${letterToString(Math.abs(l), true)}`,
          };
        }
      }
      psi[g] = w;
    }

    if (incomplete) {
      return { phi: null, psi: null, error: null };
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

function formatInputStringsSummary(
  inputs: Record<number, string>,
  generators: readonly number[],
  wordStyle: 'case' | 'inverse'
): string {
  if (generators.length === 0) return 'trivial';
  return generators
    .map((g) => {
      const raw = (inputs[g] ?? '').trim();
      if (raw === '') return `${letterToString(g, true)} ↦ —`;
      try {
        const w = parseWord(raw);
        return `${letterToString(g, true)} ↦ ${wordToDisplay(w, wordStyle)}`;
      } catch {
        return `${letterToString(g, true)} ↦ ${raw}`;
      }
    })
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

function invertScopedVerification(
  ver: ScopedVerification | null
): ScopedVerification | null {
  if (!ver || !ver.result.valid || !ver.result.witnesses) return null;
  return {
    result: {
      ...ver.result,
      witnesses: invertWitnessBundle(ver.result.witnesses),
    },
    phi: ver.psi,
    psi: ver.phi,
    origin: ver.origin,
    verifiedBy: ver.verifiedBy,
  };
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

/**
 * Pixel-exact double diagonal arrow for commuting triangles.
 * - `direction="up-right"`: Left triangle (P_std bottom-left <-> Target Q top-right).
 *   Forward Φ goes bottom-left -> top-right (↗), inverse Ψ goes top-right -> bottom-left (↙).
 * - `direction="down-right"`: Right triangle (Source P top-left <-> Q_std bottom-right).
 *   Forward Φ goes top-left -> bottom-right (↘), inverse Ψ goes bottom-right -> top-left (↖).
 */
function DiagonalDoubleArrowSvg({
  direction,
  color,
  containerRef,
}: {
  direction: 'up-right' | 'down-right';
  color: string;
  containerRef: RefObject<HTMLDivElement | null>;
}) {
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 420, h: 170 });

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 10 && rect.height > 10) {
        setSize((prev) =>
          Math.abs(prev.w - rect.width) > 1 || Math.abs(prev.h - rect.height) > 1
            ? { w: rect.width, h: rect.height }
            : prev
        );
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [containerRef]);

  const { w, h } = size;
  const x1 = direction === 'up-right' ? 6 : w * 0.22;
  const y1 = direction === 'up-right' ? h * 0.74 : 6;
  const x2 = direction === 'up-right' ? w * 0.78 : w - 6;
  const y2 = direction === 'up-right' ? 6 : h * 0.74;

  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;

  const sep = 5.5;
  const headLen = 8.5;
  const headHalf = 4.2;

  // Forward shaft (Source -> Target): offset -sep
  const fx1 = x1 - sep * nx;
  const fy1 = y1 - sep * ny;
  const fx2 = x2 - sep * nx;
  const fy2 = y2 - sep * ny;
  const fHead = `M ${fx2 - headLen * ux + headHalf * nx} ${fy2 - headLen * uy + headHalf * ny} L ${fx2} ${fy2} L ${fx2 - headLen * ux - headHalf * nx} ${fy2 - headLen * uy - headHalf * ny}`;

  // Inverse shaft (Target -> Source): offset +sep
  const bx1 = x2 + sep * nx;
  const by1 = y2 + sep * ny;
  const bx2 = x1 + sep * nx;
  const by2 = y1 + sep * ny;
  const bHead = `M ${bx2 + headLen * ux + headHalf * nx} ${by2 + headLen * uy + headHalf * ny} L ${bx2} ${by2} L ${bx2 + headLen * ux - headHalf * nx} ${by2 + headLen * uy - headHalf * ny}`;

  return (
    <svg
      className="comm-diag-svg"
      viewBox={`0 0 ${w} ${h}`}
      style={{ color }}
      aria-hidden="true"
    >
      <line
        x1={fx1}
        y1={fy1}
        x2={fx2 - 1.5 * ux}
        y2={fy2 - 1.5 * uy}
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d={fHead}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <line
        x1={bx1}
        y1={by1}
        x2={bx2 + 1.5 * ux}
        y2={by2 + 1.5 * uy}
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d={bHead}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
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
      ? emptyMapStrings(sourceSide.raw.generators)
      : {}
  );
  const [rawPsiInputs, setRawPsiInputs] = useState<Record<number, string>>(() =>
    sourceSide.raw && targetSide.raw
      ? emptyMapStrings(targetSide.raw.generators)
      : {}
  );

  const [lowerPhiInputs, setLowerPhiInputs] = useState<Record<number, string>>({});
  const [lowerPsiInputs, setLowerPsiInputs] = useState<Record<number, string>>({});

  /** Which morphism currently has its inline generator inputs expanded (null = compact arrows). */
  const [expandedEdge, setExpandedEdge] = useState<'raw' | 'lower' | null>(null);
  const [hasOpenedMap, setHasOpenedMap] = useState(false);

  const [certScope, setCertScope] = useState<'raw' | 'lower'>('raw');
  const [mode, setMode] = useState<'auto' | 'manual'>('auto');
  const [timeoutMs, setTimeoutMs] = useState(4000);
  const [maxRules, setMaxRules] = useState(2500);
  const [busy, setBusy] = useState(false);

  const [rawVerification, setRawVerification] =
    useState<ScopedVerification | null>(null);
  const [lowerVerification, setLowerVerification] =
    useState<ScopedVerification | null>(null);

  const [rawManualDrafts, setRawManualDrafts] = useState<
    Record<string, ManualFactorDraft[]>
  >({});
  const [lowerManualDrafts, setLowerManualDrafts] = useState<
    Record<string, ManualFactorDraft[]>
  >({});

  const [note, setNote] = useState('');
  const [savedCert, setSavedCert] = useState<IsomorphismCertificate | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<InvariantConflict[]>([]);
  const [copiedJson, setCopiedJson] = useState(false);

  // Swap FLIP animation refs & pulse state
  const [swapSeq, setSwapSeq] = useState(0);
  const [swapPulse, setSwapPulse] = useState(false);
  const pendingSwapRef = useRef<SwapRectSnapshot | null>(null);
  const swapTimerRef = useRef<number | null>(null);
  const sourceTopRef = useRef<HTMLDivElement | null>(null);
  const targetTopRef = useRef<HTMLDivElement | null>(null);
  const sourceBottomRef = useRef<HTMLDivElement | null>(null);
  const targetBottomRef = useRef<HTMLDivElement | null>(null);
  const diagCellRef = useRef<HTMLDivElement | null>(null);

  const prevInitialSourceRef = useRef(initialSourceId);
  const prevInitialTargetRef = useRef(initialTargetId);

  // Cleanup swap pulse timer on unmount
  useEffect(() => {
    return () => {
      if (swapTimerRef.current !== null) {
        window.clearTimeout(swapTimerRef.current);
      }
    };
  }, []);

  // FLIP slide-swap animation right after React commits swapped DOM positions
  useLayoutEffect(() => {
    const snap = pendingSwapRef.current;
    if (!snap) return;
    pendingSwapRef.current = null;

    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) return;

    const animateSlide = (
      el: HTMLDivElement | null,
      fromRect: DOMRect | null,
      arcY: number
    ) => {
      if (!el || !fromRect || typeof el.animate !== 'function') return;
      const toRect = el.getBoundingClientRect();
      const dx = fromRect.left - toRect.left;
      const dy = fromRect.top - toRect.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;

      el.animate(
        [
          {
            transform: `translate(${dx}px, ${dy}px)`,
            boxShadow: '0 8px 24px rgba(24, 32, 44, 0.14)',
            zIndex: 10,
          },
          {
            transform: `translate(${dx * 0.5}px, ${dy * 0.5 + arcY}px) scale(1.015)`,
            boxShadow: '0 10px 26px rgba(36, 87, 197, 0.16)',
            offset: 0.5,
            zIndex: 10,
          },
          {
            transform: 'translate(0px, 0px)',
            boxShadow: '0 0 0 rgba(24, 32, 44, 0)',
            zIndex: 1,
          },
        ],
        {
          duration: 440,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        }
      );
    };

    // After swap: new sourceTop came from old targetTop; new targetTop came from old sourceTop
    animateSlide(sourceTopRef.current, snap.targetTop, -10);
    animateSlide(targetTopRef.current, snap.sourceTop, 10);
    animateSlide(sourceBottomRef.current, snap.targetBottom, -8);
    animateSlide(targetBottomRef.current, snap.sourceBottom, 8);
  }, [swapSeq]);

  // Sync URL prop changes when navigating directly to #/connect?source=...&target=...
  useEffect(() => {
    const srcChanged = prevInitialSourceRef.current !== initialSourceId;
    const tgtChanged = prevInitialTargetRef.current !== initialTargetId;
    if (!srcChanged && !tgtChanged) return;
    prevInitialSourceRef.current = initialSourceId;
    prevInitialTargetRef.current = initialTargetId;

    const nextSource =
      srcChanged && initialSourceId
        ? buildSideFromStandardId(initialSourceId)
        : sourceSide;
    const nextTarget =
      tgtChanged && initialTargetId
        ? buildSideFromStandardId(initialTargetId)
        : targetSide;

    if (srcChanged && initialSourceId) {
      setSourceSide(nextSource);
    }
    if (tgtChanged && initialTargetId) {
      setTargetSide(nextTarget);
    }

    if ((srcChanged && initialSourceId) || (tgtChanged && initialTargetId)) {
      setRawVerification(null);
      setLowerVerification(null);
      setRawManualDrafts({});
      setLowerManualDrafts({});
      setLowerPhiInputs({});
      setLowerPsiInputs({});
      setSavedCert(null);
      setSaveError(null);
      setExpandedEdge(null);
      setHasOpenedMap(false);
      setCertScope('raw');

      if (nextSource.raw && nextTarget.raw) {
        if (srcChanged && tgtChanged && initialSourceId && initialTargetId) {
          setRawPhiInputs(emptyMapStrings(nextSource.raw.generators));
          setRawPsiInputs(emptyMapStrings(nextTarget.raw.generators));
        } else {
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
      }
    }
  }, [initialSourceId, initialTargetId]);

  const showTarget = Boolean(
    sourceSide.raw || targetSide.inputText.trim() !== '' || initialTargetId
  );
  const bothRawReady = Boolean(sourceSide.raw && targetSide.raw);
  const hasLowerEdge = Boolean(
    bothRawReady && (sourceSide.isExpandedStd || targetSide.isExpandedStd)
  );

  const topology: DiagramTopology = !showTarget
    ? 'source-only'
    : !bothRawReady
      ? 'two-nodes'
      : sourceSide.isExpandedStd && targetSide.isExpandedStd
        ? 'square'
        : sourceSide.isExpandedStd
          ? 'left-triangle'
          : targetSide.isExpandedStd
            ? 'right-triangle'
            : 'line';

  const sourceLower = useMemo(() => getLowerTransform(sourceSide), [sourceSide]);
  const targetLower = useMemo(() => getLowerTransform(targetSide), [targetSide]);

  const sourceStd = sourceSide.stdResult?.standard ?? null;
  const targetStd = targetSide.stdResult?.standard ?? null;
  const bothStdReady = Boolean(sourceStd && targetStd);

  // Effective verification scope: if no lower/diagonal edge exists, always 'raw'
  const effectiveCertScope: 'raw' | 'lower' = hasLowerEdge ? certScope : 'raw';

  // Run live invariant conflict guard whenever both sides have a standard presentation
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

  const parsedLowerMaps = useMemo(
    () =>
      hasLowerEdge && sourceLower && targetLower
        ? parseAndValidateMapPair(
            sourceLower.pres,
            targetLower.pres,
            lowerPhiInputs,
            lowerPsiInputs
          )
        : { phi: null, psi: null, error: null },
    [hasLowerEdge, sourceLower, targetLower, lowerPhiInputs, lowerPsiInputs]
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

  const lowerObligations = useMemo(() => {
    if (
      !hasLowerEdge ||
      !sourceLower ||
      !targetLower ||
      !parsedLowerMaps.phi ||
      !parsedLowerMaps.psi
    ) {
      return null;
    }
    try {
      return buildRawIsomorphismObligations(
        sourceLower.pres,
        targetLower.pres,
        parsedLowerMaps.phi,
        parsedLowerMaps.psi
      );
    } catch {
      return null;
    }
  }, [
    hasLowerEdge,
    sourceLower,
    targetLower,
    parsedLowerMaps.phi,
    parsedLowerMaps.psi,
  ]);

  // Helper: lift a verified raw certificate onto the lower/diagonal edge (works for both triangles and square)
  const computeInducedLowerVerification = (
    srcSide: SideState,
    tgtSide: SideState,
    phiRaw: GeneratorMap,
    psiRaw: GeneratorMap,
    rawWit: IsomorphismWitnessBundle,
    sourceOrigin: 'auto' | 'manual'
  ): {
    phiLower: GeneratorMap;
    psiLower: GeneratorMap;
    verification: ScopedVerification;
  } | null => {
    if (
      !srcSide.raw ||
      !tgtSide.raw ||
      (!srcSide.isExpandedStd && !tgtSide.isExpandedStd)
    ) {
      return null;
    }
    const srcTr = getLowerTransform(srcSide);
    const tgtTr = getLowerTransform(tgtSide);
    if (!srcTr || !tgtTr) return null;

    try {
      const lifted = liftCertificateRawToStandard({
        rawSource: srcSide.raw,
        stdSource: srcTr.pres,
        toStdSource: srcTr.toLower,
        fromStdSource: srcTr.fromLower,
        sourceStdWitnesses: srcTr.witnesses,
        rawTarget: tgtSide.raw,
        stdTarget: tgtTr.pres,
        toStdTarget: tgtTr.toLower,
        fromStdTarget: tgtTr.fromLower,
        targetStdWitnesses: tgtTr.witnesses,
        phiRaw,
        psiRaw,
        rawWitnesses: rawWit,
      });

      const verified =
        srcTr.standard && tgtTr.standard
          ? verifyIsomorphismCertificate(
              srcTr.standard,
              tgtTr.standard,
              lifted.phiStd,
              lifted.psiStd,
              lifted.stdWitnesses
            )
          : verifyRawIsomorphismCertificate(
              srcTr.pres,
              tgtTr.pres,
              lifted.phiStd,
              lifted.psiStd,
              lifted.stdWitnesses
            );

      return {
        phiLower: lifted.phiStd,
        psiLower: lifted.psiStd,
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
        phiLower: {},
        psiLower: {},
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

  // Helper: pull a verified lower/diagonal certificate back onto the top raw edge
  const computeInducedRawVerification = (
    srcSide: SideState,
    tgtSide: SideState,
    phiLower: GeneratorMap,
    psiLower: GeneratorMap,
    lowerWit: IsomorphismWitnessBundle,
    sourceOrigin: 'auto' | 'manual'
  ): {
    phiRaw: GeneratorMap;
    psiRaw: GeneratorMap;
    verification: ScopedVerification;
  } | null => {
    if (
      !srcSide.raw ||
      !tgtSide.raw ||
      (!srcSide.isExpandedStd && !tgtSide.isExpandedStd)
    ) {
      return null;
    }
    const srcTr = getLowerTransform(srcSide);
    const tgtTr = getLowerTransform(tgtSide);
    if (!srcTr || !tgtTr) return null;

    try {
      const pulled = pullCertificateStandardToRaw({
        rawSource: srcSide.raw,
        stdSource: srcTr.pres,
        toStdSource: srcTr.toLower,
        fromStdSource: srcTr.fromLower,
        sourceStdWitnesses: srcTr.witnesses,
        rawTarget: tgtSide.raw,
        stdTarget: tgtTr.pres,
        toStdTarget: tgtTr.toLower,
        fromStdTarget: tgtTr.fromLower,
        targetStdWitnesses: tgtTr.witnesses,
        phiStd: phiLower,
        psiStd: psiLower,
        stdWitnesses: lowerWit,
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

  const syncLowerMapsFromRaw = (
    srcSide: SideState,
    tgtSide: SideState,
    phiInputs: Record<number, string>,
    psiInputs: Record<number, string>
  ) => {
    if (
      !srcSide.raw ||
      !tgtSide.raw ||
      (!srcSide.isExpandedStd && !tgtSide.isExpandedStd)
    ) {
      setLowerPhiInputs({});
      setLowerPsiInputs({});
      return;
    }
    const srcTr = getLowerTransform(srcSide);
    const tgtTr = getLowerTransform(tgtSide);
    if (!srcTr || !tgtTr) return;

    const rawParsed = parseAndValidateMapPair(
      srcSide.raw,
      tgtSide.raw,
      phiInputs,
      psiInputs
    );
    if (rawParsed.phi && rawParsed.psi) {
      const lifted = liftMapsRawToStandard({
        sourceStdGenerators: srcTr.pres.generators,
        targetStdGenerators: tgtTr.pres.generators,
        fromStandardSource: srcTr.fromLower,
        toStandardSource: srcTr.toLower,
        fromStandardTarget: tgtTr.fromLower,
        toStandardTarget: tgtTr.toLower,
        phiRaw: rawParsed.phi,
        psiRaw: rawParsed.psi,
      });
      setLowerPhiInputs(mapToInputStrings(lifted.phiStd, srcTr.pres.generators));
      setLowerPsiInputs(mapToInputStrings(lifted.psiStd, tgtTr.pres.generators));
    } else {
      setLowerPhiInputs(emptyMapStrings(srcTr.pres.generators));
      setLowerPsiInputs(emptyMapStrings(tgtTr.pres.generators));
    }
  };

  const clearVerifications = () => {
    setRawVerification(null);
    setLowerVerification(null);
    setSavedCert(null);
    setSaveError(null);
  };

  const handleSideTextChange = (which: 'source' | 'target', text: string) => {
    const nextSide = parseSideState(text);
    const nextSource = which === 'source' ? nextSide : sourceSide;
    const nextTarget = which === 'target' ? nextSide : targetSide;

    if (which === 'source') {
      setSourceSide(nextSide);
    } else {
      setTargetSide(nextSide);
    }

    clearVerifications();
    setRawManualDrafts({});
    setLowerManualDrafts({});

    const nextHasLower = Boolean(
      nextSource.raw &&
        nextTarget.raw &&
        (nextSource.isExpandedStd || nextTarget.isExpandedStd)
    );
    if (!nextHasLower && expandedEdge === 'lower') {
      setExpandedEdge(null);
      setCertScope('raw');
    }
    if (!nextSource.raw || !nextTarget.raw) {
      setExpandedEdge(null);
      setHasOpenedMap(false);
    }

    if (nextSource.raw && nextTarget.raw) {
      const nextRawPhi = reconcileMapInputs(
        rawPhiInputs,
        nextSource.raw.generators,
        nextTarget.raw.generators
      );
      const nextRawPsi = reconcileMapInputs(
        rawPsiInputs,
        nextTarget.raw.generators,
        nextSource.raw.generators
      );
      setRawPhiInputs(nextRawPhi);
      setRawPsiInputs(nextRawPsi);

      if (nextHasLower) {
        syncLowerMapsFromRaw(nextSource, nextTarget, nextRawPhi, nextRawPsi);
      } else {
        setLowerPhiInputs({});
        setLowerPsiInputs({});
      }
    } else {
      setLowerPhiInputs({});
      setLowerPsiInputs({});
    }
  };

  const handleStandardizeSide = (which: 'source' | 'target') => {
    const side = which === 'source' ? sourceSide : targetSide;
    if (!side.raw || side.isAlreadyStandard || side.isExpandedStd) return;

    const stdResult = standardizePresentationWithWitnesses(side.raw);
    const updatedSide: SideState = {
      ...side,
      isExpandedStd: true,
      stdResult,
    };
    const nextSource = which === 'source' ? updatedSide : sourceSide;
    const nextTarget = which === 'target' ? updatedSide : targetSide;

    if (which === 'source') {
      setSourceSide(updatedSide);
    } else {
      setTargetSide(updatedSide);
    }

    setSavedCert(null);
    setSaveError(null);
    setLowerManualDrafts({});

    if (nextSource.raw && nextTarget.raw) {
      syncLowerMapsFromRaw(nextSource, nextTarget, rawPhiInputs, rawPsiInputs);

      const rawParsed = parseAndValidateMapPair(
        nextSource.raw,
        nextTarget.raw,
        rawPhiInputs,
        rawPsiInputs
      );
      if (
        rawParsed.phi &&
        rawParsed.psi &&
        rawVerification?.result.valid &&
        rawVerification.result.witnesses
      ) {
        const induced = computeInducedLowerVerification(
          nextSource,
          nextTarget,
          rawParsed.phi,
          rawParsed.psi,
          rawVerification.result.witnesses,
          rawVerification.origin === 'manual' ? 'manual' : 'auto'
        );
        if (induced) {
          setLowerVerification(induced.verification);
        }
      } else {
        setLowerVerification(null);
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

    clearVerifications();

    if (hasLowerEdge) {
      syncLowerMapsFromRaw(sourceSide, targetSide, nextPhiInputs, nextPsiInputs);
    }
  };

  const handleLowerMapInputChange = (
    dir: 'phi' | 'psi',
    gen: number,
    value: string
  ) => {
    const nextPhiInputs =
      dir === 'phi' ? { ...lowerPhiInputs, [gen]: value } : lowerPhiInputs;
    const nextPsiInputs =
      dir === 'psi' ? { ...lowerPsiInputs, [gen]: value } : lowerPsiInputs;

    if (dir === 'phi') setLowerPhiInputs(nextPhiInputs);
    else setLowerPsiInputs(nextPsiInputs);

    clearVerifications();

    if (sourceSide.raw && targetSide.raw && sourceLower && targetLower) {
      const parsed = parseAndValidateMapPair(
        sourceLower.pres,
        targetLower.pres,
        nextPhiInputs,
        nextPsiInputs
      );
      if (parsed.phi && parsed.psi) {
        const pulled = pullMapsStandardToRaw({
          sourceRawGenerators: sourceSide.raw.generators,
          targetRawGenerators: targetSide.raw.generators,
          fromStandardSource: sourceLower.fromLower,
          toStandardSource: sourceLower.toLower,
          fromStandardTarget: targetLower.fromLower,
          toStandardTarget: targetLower.toLower,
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

  const handleOpenEdge = (edge: 'raw' | 'lower') => {
    if (edge === 'lower' && !hasLowerEdge) return;
    setExpandedEdge(edge);
    setCertScope(edge);
    setHasOpenedMap(true);
  };

  const handleSwapSourceTarget = () => {
    if (!sourceSide.inputText && !targetSide.inputText) return;

    // Capture current bounding rects for FLIP physical slide-swap animation
    pendingSwapRef.current = {
      sourceTop: sourceTopRef.current?.getBoundingClientRect() ?? null,
      targetTop: targetTopRef.current?.getBoundingClientRect() ?? null,
      sourceBottom: sourceBottomRef.current?.getBoundingClientRect() ?? null,
      targetBottom: targetBottomRef.current?.getBoundingClientRect() ?? null,
    };

    setSourceSide(targetSide);
    setTargetSide(sourceSide);

    // Φ always remains the forward (Source -> Target) arrow and Ψ the inverse (Target -> Source),
    // so the map definitions move into the new forward/inverse slots.
    setRawPhiInputs(rawPsiInputs);
    setRawPsiInputs(rawPhiInputs);
    setLowerPhiInputs(lowerPsiInputs);
    setLowerPsiInputs(lowerPhiInputs);
    setRawManualDrafts((prev) => swapManualDraftKeys(prev));
    setLowerManualDrafts((prev) => swapManualDraftKeys(prev));
    setRawVerification((prev) => invertScopedVerification(prev));
    setLowerVerification((prev) => invertScopedVerification(prev));
    setSavedCert(null);
    setSaveError(null);

    setSwapSeq((s) => s + 1);
    setSwapPulse(true);
    if (swapTimerRef.current !== null) {
      window.clearTimeout(swapTimerRef.current);
    }
    swapTimerRef.current = window.setTimeout(() => {
      setSwapPulse(false);
      swapTimerRef.current = null;
    }, 520);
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
      setLowerVerification(null);
      try {
        const res =
          !hasLowerEdge && sourceStd && targetStd
            ? await getMathEngine().verifyIsomorphism(
                sourceStd,
                targetStd,
                parsedRawMaps.phi,
                parsedRawMaps.psi,
                undefined,
                { timeoutMs, maxRules }
              )
            : await verifyRawIsomorphismWithWorker(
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

        if (res.valid && res.witnesses && hasLowerEdge && sourceLower && targetLower) {
          const induced = computeInducedLowerVerification(
            sourceSide,
            targetSide,
            parsedRawMaps.phi,
            parsedRawMaps.psi,
            res.witnesses,
            'auto'
          );
          if (induced) {
            setLowerVerification(induced.verification);
            setLowerPhiInputs(
              mapToInputStrings(induced.phiLower, sourceLower.pres.generators)
            );
            setLowerPsiInputs(
              mapToInputStrings(induced.psiLower, targetLower.pres.generators)
            );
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
        !sourceLower ||
        !targetLower ||
        !parsedLowerMaps.phi ||
        !parsedLowerMaps.psi
      ) {
        setBusy(false);
        return;
      }
      setLowerVerification(null);
      setRawVerification(null);
      try {
        const res =
          sourceLower.standard && targetLower.standard
            ? await getMathEngine().verifyIsomorphism(
                sourceLower.standard,
                targetLower.standard,
                parsedLowerMaps.phi,
                parsedLowerMaps.psi,
                undefined,
                { timeoutMs, maxRules }
              )
            : await verifyRawIsomorphismWithWorker(
                sourceLower.pres,
                targetLower.pres,
                parsedLowerMaps.phi,
                parsedLowerMaps.psi,
                undefined,
                { timeoutMs, maxRules }
              );

        setLowerVerification({
          result: res,
          phi: parsedLowerMaps.phi,
          psi: parsedLowerMaps.psi,
          origin: 'auto',
          verifiedBy: 'proof-kb-v1',
        });

        if (res.valid && res.witnesses && sourceSide.raw && targetSide.raw) {
          const induced = computeInducedRawVerification(
            sourceSide,
            targetSide,
            parsedLowerMaps.phi,
            parsedLowerMaps.psi,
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
        setLowerVerification({
          result: {
            valid: false,
            status: 'timeout',
            error: err instanceof Error ? err.message : String(err),
          },
          phi: parsedLowerMaps.phi,
          psi: parsedLowerMaps.psi,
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
      effectiveCertScope === 'raw' ? rawManualDrafts : lowerManualDrafts;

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
      setLowerVerification(null);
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
        const res =
          !hasLowerEdge && sourceStd && targetStd
            ? verifyIsomorphismCertificate(
                sourceStd,
                targetStd,
                parsedRawMaps.phi,
                parsedRawMaps.psi,
                bundle
              )
            : verifyRawIsomorphismCertificate(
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
        if (res.valid && res.witnesses && hasLowerEdge && sourceLower && targetLower) {
          const induced = computeInducedLowerVerification(
            sourceSide,
            targetSide,
            parsedRawMaps.phi,
            parsedRawMaps.psi,
            res.witnesses,
            'manual'
          );
          if (induced) {
            setLowerVerification(induced.verification);
            setLowerPhiInputs(
              mapToInputStrings(induced.phiLower, sourceLower.pres.generators)
            );
            setLowerPsiInputs(
              mapToInputStrings(induced.psiLower, targetLower.pres.generators)
            );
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
        !sourceLower ||
        !targetLower ||
        !parsedLowerMaps.phi ||
        !parsedLowerMaps.psi ||
        !lowerObligations
      ) {
        return;
      }
      setLowerVerification(null);
      setRawVerification(null);
      try {
        const bundle: IsomorphismWitnessBundle = {
          phiRelatorWitnesses: buildList(
            'phi_relator',
            lowerObligations.phiRelators.length
          ),
          psiRelatorWitnesses: buildList(
            'psi_relator',
            lowerObligations.psiRelators.length
          ),
          psiPhiIdentityWitnesses: buildList(
            'psi_phi_id',
            lowerObligations.psiPhiIds.length
          ),
          phiPsiIdentityWitnesses: buildList(
            'phi_psi_id',
            lowerObligations.phiPsiIds.length
          ),
        };
        const res =
          sourceLower.standard && targetLower.standard
            ? verifyIsomorphismCertificate(
                sourceLower.standard,
                targetLower.standard,
                parsedLowerMaps.phi,
                parsedLowerMaps.psi,
                bundle
              )
            : verifyRawIsomorphismCertificate(
                sourceLower.pres,
                targetLower.pres,
                parsedLowerMaps.phi,
                parsedLowerMaps.psi,
                bundle
              );
        setLowerVerification({
          result: res,
          phi: parsedLowerMaps.phi,
          psi: parsedLowerMaps.psi,
          origin: 'manual',
          verifiedBy: 'manual-conjugate-v1',
        });
        if (res.valid && res.witnesses && sourceSide.raw && targetSide.raw) {
          const induced = computeInducedRawVerification(
            sourceSide,
            targetSide,
            parsedLowerMaps.phi,
            parsedLowerMaps.psi,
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
        setLowerVerification({
          result: {
            valid: false,
            status: 'invalid',
            error: err instanceof Error ? err.message : String(err),
          },
          phi: parsedLowerMaps.phi,
          psi: parsedLowerMaps.psi,
          origin: 'manual',
          verifiedBy: 'manual-conjugate-v1',
        });
      }
    }
  };

  // Which verified certificate directly certifies P_std ⇄ Q_std for Atlas linking
  const atlasReadyVerification: ScopedVerification | null =
    bothStdReady
      ? hasLowerEdge
        ? lowerVerification?.result.valid
          ? lowerVerification
          : null
        : rawVerification?.result.valid
          ? rawVerification
          : null
      : null;

  const anyVerificationValid = Boolean(
    rawVerification?.result.valid || lowerVerification?.result.valid
  );

  const handleSave = async () => {
    if (
      !sourceStd ||
      !targetStd ||
      !atlasReadyVerification?.result.valid ||
      !atlasReadyVerification.result.witnesses
    ) {
      return;
    }
    setSaveError(null);
    const cert: IsomorphismCertificate = {
      id: `local_${Date.now().toString(36)}`,
      sourceId: sourceStd.id,
      targetId: targetStd.id,
      phi: atlasReadyVerification.phi,
      psi: atlasReadyVerification.psi,
      witnesses: atlasReadyVerification.result.witnesses,
      verifiedBy: atlasReadyVerification.verifiedBy,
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

  const lowerIsBothStandard = Boolean(
    hasLowerEdge && sourceLower?.standard && targetLower?.standard
  );

  const lowerSourceLabel = sourceSide.isExpandedStd ? 'P_std' : 'P';
  const lowerTargetLabel = targetSide.isExpandedStd ? 'Q_std' : 'Q';
  const lowerEdgeTitle = `${lowerSourceLabel} ⇄ ${lowerTargetLabel}`;
  const lowerPhiSymbol = lowerIsBothStandard ? 'Φ_std' : 'Φ′';
  const lowerPsiSymbol = lowerIsBothStandard ? 'Ψ_std' : 'Ψ′';

  const activeObligations =
    effectiveCertScope === 'raw' ? rawObligations : lowerObligations;
  const activeSourcePres =
    effectiveCertScope === 'raw' ? sourceSide.raw : sourceLower?.pres ?? null;
  const activeTargetPres =
    effectiveCertScope === 'raw' ? targetSide.raw : targetLower?.pres ?? null;
  const activeVerification =
    effectiveCertScope === 'raw' ? rawVerification : lowerVerification;
  const activeDrafts =
    effectiveCertScope === 'raw' ? rawManualDrafts : lowerManualDrafts;
  const setActiveDrafts =
    effectiveCertScope === 'raw' ? setRawManualDrafts : setLowerManualDrafts;
  const activeParsedMaps =
    effectiveCertScope === 'raw' ? parsedRawMaps : parsedLowerMaps;

  const activePhiSym = effectiveCertScope === 'raw' ? 'Φ' : lowerPhiSymbol;
  const activePsiSym = effectiveCertScope === 'raw' ? 'Ψ' : lowerPsiSymbol;
  const activeSrcName = effectiveCertScope === 'raw' ? 'P' : lowerSourceLabel;
  const activeTgtName = effectiveCertScope === 'raw' ? 'Q' : lowerTargetLabel;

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
          label: `${activePhiSym}(r${intToSubscript(o.index + 1)}) = 1 in ${activeTgtName}`,
          word: o.word,
          relatorCount: activeTargetPres?.relators.length ?? 0,
          relators: activeTargetPres?.relators ?? [],
          relSym: 's' as const,
          verifiedWitness:
            activeVerification?.result.witnesses?.phiRelatorWitnesses[o.index],
        })),
        ...activeObligations.psiRelators.map((o) => ({
          key: `psi_relator:${o.index}`,
          label: `${activePsiSym}(s${intToSubscript(o.index + 1)}) = 1 in ${activeSrcName}`,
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
            label: `${activePsiSym}(${activePhiSym}(${genSym}))·${genSym}⁻¹ = 1 in ${activeSrcName}`,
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
            label: `${activePhiSym}(${activePsiSym}(${genSym}))·${genSym}⁻¹ = 1 in ${activeTgtName}`,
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
    : expandedEdge === 'raw' || (hasOpenedMap && effectiveCertScope === 'raw')
      ? 'var(--accent)'
      : 'var(--text-muted)';

  const lowerArrowColor = lowerVerification?.result.valid
    ? 'var(--success)'
    : expandedEdge === 'lower' || (hasOpenedMap && effectiveCertScope === 'lower')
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
    const ref = isSource ? sourceTopRef : targetTopRef;

    const showStandardizeBtn = Boolean(
      !locked && side.raw && !side.isAlreadyStandard && !side.isExpandedStd
    );

    return (
      <div
        ref={ref}
        className={`comm-corner ${
          side.isAlreadyStandard ? 'comm-corner-std-ready' : ''
        } ${!isSource ? 'comm-reveal' : ''}`}
      >
        <div className="flex-between" style={{ marginBottom: '0.35rem', gap: '0.4rem' }}>
          <span className="comm-corner-label">{label}</span>
          {side.raw && side.isAlreadyStandard && side.stdResult && (
            <span className="muted" style={{ fontSize: '0.75rem' }}>
              Standard ·{' '}
              <a href={buildGroupHref(side.stdResult.standard.id)}>
                {side.stdResult.standard.id} ↗
              </a>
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
            <div style={{ marginTop: '0.45rem', minHeight: '1.35rem' }}>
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
            {showStandardizeBtn && (
              <div style={{ marginTop: '0.5rem' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => handleStandardizeSide(which)}
                >
                  Standardize {isSource ? 'P' : 'Q'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    );
  };

  const renderVerticalEdge = (which: 'source' | 'target') => {
    const isSource = which === 'source';
    const side = isSource ? sourceSide : targetSide;
    if (!side.isExpandedStd || !side.stdResult || !side.raw) return null;

    const flatStd = flattenStandardPresentation(side.stdResult.standard);

    return (
      <div
        className={`comm-edge-v comm-reveal ${
          isSource ? 'comm-grid-v-left' : 'comm-grid-v-right'
        }`}
      >
        <VerticalDoubleArrowSvg color="var(--accent)" />
        <div className="comm-edge-v-info">
          <div className="flex-row" style={{ gap: '0.35rem' }}>
            <span className="comm-map-symbol">
              α<sub>{isSource ? 'P' : 'Q'}</sub>
            </span>
          </div>
          <div
            style={{
              fontFamily: 'var(--mono)',
              fontSize: '0.78rem',
              color: 'var(--text-muted)',
            }}
          >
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
              <div
                style={{
                  fontFamily: 'var(--sans)',
                  fontSize: '0.74rem',
                  marginTop: '0.15rem',
                }}
              >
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
        </div>
      </div>
    );
  };

  const renderStdCorner = (which: 'source' | 'target') => {
    const isSource = which === 'source';
    const side = isSource ? sourceSide : targetSide;
    if (!side.isExpandedStd || !side.stdResult) return null;

    const ref = isSource ? sourceBottomRef : targetBottomRef;

    return (
      <div
        ref={ref}
        className={`comm-corner comm-corner-std-ready comm-reveal ${
          isSource ? 'comm-grid-bot-left' : 'comm-grid-bot-right'
        }`}
      >
        <div className="flex-between" style={{ marginBottom: '0.35rem' }}>
          <span className="comm-corner-label">
            Standard {isSource ? 'P' : 'Q'}
            <sub>std</sub>
          </span>
          <a
            href={buildGroupHref(side.stdResult.standard.id)}
            style={{ fontSize: '0.76rem' }}
          >
            Entry ↗
          </a>
        </div>
        <PresentationDisplay
          presentation={side.stdResult.standard}
          showFactors={false}
        />
      </div>
    );
  };

  const renderMorphismBody = (opts: {
    edge: 'raw' | 'lower';
    phiSym: ReactNode;
    psiSym: ReactNode;
    sourcePres: RawPresentation;
    targetPres: RawPresentation;
    phiInputs: Record<number, string>;
    psiInputs: Record<number, string>;
    onChange: (dir: 'phi' | 'psi', gen: number, val: string) => void;
    parsedError: string | null;
    verification: ScopedVerification | null;
    arrowColor: string;
    isDiagonal?: boolean;
    diagDir?: 'up-right' | 'down-right';
  }) => {
    const isExpanded = expandedEdge === opts.edge;
    const isSelected = hasOpenedMap && effectiveCertScope === opts.edge;

    const forwardArrowHint =
      opts.isDiagonal && opts.diagDir === 'up-right'
        ? '↗'
        : opts.isDiagonal && opts.diagDir === 'down-right'
          ? '↘'
          : null;
    const inverseArrowHint =
      opts.isDiagonal && opts.diagDir === 'up-right'
        ? '↙'
        : opts.isDiagonal && opts.diagDir === 'down-right'
          ? '↖'
          : null;

    const hasPhiEntered =
      opts.sourcePres.generators.length === 0 ||
      opts.sourcePres.generators.some(
        (g) => (opts.phiInputs[g] ?? '').trim() !== ''
      );
    const hasPsiEntered =
      opts.targetPres.generators.length === 0 ||
      opts.targetPres.generators.some(
        (g) => (opts.psiInputs[g] ?? '').trim() !== ''
      );

    if (!isExpanded) {
      return (
        <div
          role="button"
          tabIndex={0}
          className={`comm-edge-h comm-edge-compact ${
            isSelected ? 'is-selected' : ''
          } ${opts.isDiagonal ? 'comm-diag-card' : ''}`}
          onClick={() => handleOpenEdge(opts.edge)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleOpenEdge(opts.edge);
            }
          }}
        >
          <div
            className={`comm-map-line comm-map-phi ${
              swapPulse ? 'is-swap-pulse' : ''
            }`}
          >
            <div className="comm-map-entries">
              <span className="comm-map-symbol">
                {opts.phiSym}
                {forwardArrowHint ? ` ${forwardArrowHint}` : ''}
              </span>
              {hasPhiEntered ? (
                <span className="comm-map-summary">
                  {formatInputStringsSummary(
                    opts.phiInputs,
                    opts.sourcePres.generators,
                    wordStyle
                  )}
                </span>
              ) : (
                <span className="muted" style={{ fontSize: '0.78rem' }}>
                  Click to define mapping
                </span>
              )}
            </div>
            {opts.verification?.result.valid && (
              <span className="badge badge-true" style={{ fontSize: '0.7rem' }}>
                ✓ Verified
              </span>
            )}
          </div>

          {!opts.isDiagonal && (
            <>
              <RightArrowSvg color={opts.arrowColor} />
              <LeftArrowSvg color={opts.arrowColor} />
            </>
          )}

          <div
            className={`comm-map-line comm-map-psi ${
              swapPulse ? 'is-swap-pulse' : ''
            }`}
          >
            <div className="comm-map-entries">
              <span className="comm-map-symbol">
                {opts.psiSym}
                {inverseArrowHint ? ` ${inverseArrowHint}` : ''}
              </span>
              {hasPsiEntered ? (
                <span className="comm-map-summary">
                  {formatInputStringsSummary(
                    opts.psiInputs,
                    opts.targetPres.generators,
                    wordStyle
                  )}
                </span>
              ) : (
                <span className="muted" style={{ fontSize: '0.78rem' }}>
                  inverse map
                </span>
              )}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div
        role="button"
        tabIndex={0}
        className={`comm-edge-h is-selected ${
          opts.isDiagonal ? 'comm-diag-card' : ''
        }`}
        onClick={() => {
          setCertScope(opts.edge);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            setCertScope(opts.edge);
          }
        }}
      >
        <div
          className={`comm-map-line comm-map-phi ${
            swapPulse ? 'is-swap-pulse' : ''
          }`}
        >
          <div className="comm-map-entries">
            <span className="comm-map-symbol">
              {opts.phiSym}
              {forwardArrowHint ? ` ${forwardArrowHint}` : ''}:
            </span>
            {opts.sourcePres.generators.length === 0 ? (
              <span className="muted" style={{ fontSize: '0.78rem' }}>
                trivial
              </span>
            ) : (
              opts.sourcePres.generators.map((g, idx) => (
                <label
                  key={`${opts.edge}-phi-${g}`}
                  className="comm-gen-pair"
                  onClick={(e) => e.stopPropagation()}
                >
                  <span className="comm-gen-label">
                    {letterToString(g, true)}↦
                  </span>
                  <input
                    className="comm-gen-input"
                    autoFocus={idx === 0}
                    value={opts.phiInputs[g] ?? ''}
                    onChange={(e) => opts.onChange('phi', g, e.target.value)}
                    spellCheck={false}
                  />
                </label>
              ))
            )}
          </div>
          {opts.verification?.result.valid && (
            <span className="badge badge-true" style={{ fontSize: '0.7rem' }}>
              ✓ Verified
            </span>
          )}
        </div>

        {!opts.isDiagonal && (
          <>
            <RightArrowSvg color={opts.arrowColor} />
            <LeftArrowSvg color={opts.arrowColor} />
          </>
        )}

        <div
          className={`comm-map-line comm-map-psi ${
            swapPulse ? 'is-swap-pulse' : ''
          }`}
        >
          <div className="comm-map-entries">
            <span className="comm-map-symbol">
              {opts.psiSym}
              {inverseArrowHint ? ` ${inverseArrowHint}` : ''}:
            </span>
            {opts.targetPres.generators.length === 0 ? (
              <span className="muted" style={{ fontSize: '0.78rem' }}>
                trivial
              </span>
            ) : (
              opts.targetPres.generators.map((g) => (
                <label
                  key={`${opts.edge}-psi-${g}`}
                  className="comm-gen-pair"
                  onClick={(e) => e.stopPropagation()}
                >
                  <span className="comm-gen-label">
                    {letterToString(g, true)}↦
                  </span>
                  <input
                    className="comm-gen-input"
                    value={opts.psiInputs[g] ?? ''}
                    onChange={(e) => opts.onChange('psi', g, e.target.value)}
                    spellCheck={false}
                  />
                </label>
              ))
            )}
          </div>
        </div>

        {opts.parsedError && (
          <div
            style={{
              marginTop: '0.3rem',
              fontSize: '0.76rem',
              color: 'var(--danger)',
            }}
          >
            {opts.parsedError}
          </div>
        )}
      </div>
    );
  };

  const showToolbar = showTarget && !lockSource;
  const showVerifyStrip = bothRawReady && hasOpenedMap;

  const lowerPhiElement = lowerIsBothStandard ? (
    <>
      Φ<sub>std</sub>
    </>
  ) : (
    <>Φ′</>
  );
  const lowerPsiElement = lowerIsBothStandard ? (
    <>
      Ψ<sub>std</sub>
    </>
  ) : (
    <>Ψ′</>
  );

  return (
    <div className="comm-square-shell">
      {showToolbar && (
        <div className="comm-square-toolbar">
          <span className="muted" style={{ fontSize: '0.82rem' }}>
            {!bothRawReady
              ? 'Enter Target Q to define the isomorphism'
              : !hasOpenedMap
                ? 'Click the arrows to enter Φ and Ψ'
                : hasLowerEdge
                  ? 'Click either morphism to edit or verify it'
                  : 'Φ maps Source → Target · Ψ maps Target → Source'}
          </span>
          <button
            type="button"
            className="btn btn-sm"
            disabled={!sourceSide.inputText && !targetSide.inputText}
            onClick={handleSwapSourceTarget}
            title="Swap Source and Target presentations"
          >
            <span
              className={`comm-swap-icon ${swapPulse ? 'is-swap-pulse' : ''}`}
              aria-hidden="true"
            >
              ⇄
            </span>{' '}
            Swap Source ↔ Target
          </button>
        </div>
      )}

      <div className="comm-square-canvas">
        {topology === 'source-only' ? (
          <div className="comm-single-stage">{renderRawCorner('source')}</div>
        ) : (
          <div
            className={`comm-square-grid ${
              topology === 'left-triangle'
                ? 'is-left-triangle'
                : topology === 'right-triangle'
                  ? 'is-right-triangle'
                  : topology === 'square'
                    ? 'is-square'
                    : 'is-single-row'
            }`}
          >
            {/* ROW 1: Source P (col 1) | Horizontal morphism or subtle connector (col 2) | Target Q (col 3) */}
            <div className="comm-grid-top-left">{renderRawCorner('source')}</div>

            <div className="comm-grid-top-mid">
              {bothRawReady && sourceSide.raw && targetSide.raw ? (
                <div className="comm-reveal">
                  {renderMorphismBody({
                    edge: 'raw',
                    phiSym: <>Φ</>,
                    psiSym: <>Ψ</>,
                    sourcePres: sourceSide.raw,
                    targetPres: targetSide.raw,
                    phiInputs: rawPhiInputs,
                    psiInputs: rawPsiInputs,
                    onChange: handleRawMapInputChange,
                    parsedError: parsedRawMaps.error,
                    verification: rawVerification,
                    arrowColor: rawArrowColor,
                  })}
                </div>
              ) : (
                <div className="comm-pending-connector" aria-hidden="true">
                  <span className="comm-pending-line" />
                </div>
              )}
            </div>

            <div className="comm-grid-top-right">{renderRawCorner('target')}</div>

            {/* ROW 2 & 3: Vertical standardization edges, bottom standard corners, and diagonal/bottom morphism */}
            {sourceSide.isExpandedStd && renderVerticalEdge('source')}
            {targetSide.isExpandedStd && renderVerticalEdge('target')}

            {topology === 'square' && (
              <div className="comm-center-hub comm-grid-center comm-reveal">
                <div
                  className="comm-center-symbol"
                  style={{
                    color: atlasReadyVerification
                      ? 'var(--success)'
                      : 'var(--text-muted)',
                  }}
                >
                  {atlasReadyVerification ? '✓' : '↺'}
                </div>
                <div className="muted" style={{ fontSize: '0.76rem' }}>
                  {atlasReadyVerification
                    ? 'Certified'
                    : 'Commutative square'}
                </div>
              </div>
            )}

            {sourceSide.isExpandedStd && renderStdCorner('source')}
            {targetSide.isExpandedStd && renderStdCorner('target')}

            {/* Commuting Triangle Diagonal (Left Triangle: P_std ⇄ Q, Right Triangle: P ⇄ Q_std) */}
            {(topology === 'left-triangle' || topology === 'right-triangle') &&
              sourceLower &&
              targetLower && (
                <div
                  ref={diagCellRef}
                  className={`comm-diag-cell comm-reveal ${
                    topology === 'left-triangle'
                      ? 'comm-grid-diag-left'
                      : 'comm-grid-diag-right'
                  }`}
                >
                  <DiagonalDoubleArrowSvg
                    direction={
                      topology === 'left-triangle' ? 'up-right' : 'down-right'
                    }
                    color={lowerArrowColor}
                    containerRef={diagCellRef}
                  />
                  <div className="comm-diag-overlay">
                    {renderMorphismBody({
                      edge: 'lower',
                      phiSym: lowerPhiElement,
                      psiSym: lowerPsiElement,
                      sourcePres: sourceLower.pres,
                      targetPres: targetLower.pres,
                      phiInputs: lowerPhiInputs,
                      psiInputs: lowerPsiInputs,
                      onChange: handleLowerMapInputChange,
                      parsedError: parsedLowerMaps.error,
                      verification: lowerVerification,
                      arrowColor: lowerArrowColor,
                      isDiagonal: true,
                      diagDir:
                        topology === 'left-triangle' ? 'up-right' : 'down-right',
                    })}
                  </div>
                </div>
              )}

            {/* Full Square Bottom Edge (P_std ⇄ Q_std) */}
            {topology === 'square' && sourceLower && targetLower && (
              <div className="comm-grid-bot-mid comm-reveal">
                {renderMorphismBody({
                  edge: 'lower',
                  phiSym: lowerPhiElement,
                  psiSym: lowerPsiElement,
                  sourcePres: sourceLower.pres,
                  targetPres: targetLower.pres,
                  phiInputs: lowerPhiInputs,
                  psiInputs: lowerPsiInputs,
                  onChange: handleLowerMapInputChange,
                  parsedError: parsedLowerMaps.error,
                  verification: lowerVerification,
                  arrowColor: lowerArrowColor,
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {conflicts.length > 0 && (
        <div style={{ padding: '0 1.2rem' }}>
          <ConflictWarningBanner conflicts={conflicts} />
        </div>
      )}

      {/* VERIFICATION & LINKING STRIP (only revealed after opening a mapping) */}
      {showVerifyStrip && (
        <div className="comm-verify-strip comm-reveal">
          <div className="flex-between" style={{ marginBottom: '0.75rem', gap: '0.5rem' }}>
            <div className="flex-row" style={{ gap: '0.5rem' }}>
              <span style={{ fontWeight: 650, fontSize: '0.86rem' }}>
                Verify:
              </span>
              {hasLowerEdge ? (
                <div
                  className="scope-pills"
                  role="tablist"
                  aria-label="Certificate edge"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={effectiveCertScope === 'raw'}
                    className={`scope-pill ${
                      effectiveCertScope === 'raw' ? 'active' : ''
                    }`}
                    onClick={() => handleOpenEdge('raw')}
                  >
                    Top (P ⇄ Q)
                    {rawVerification?.result.valid && (
                      <span style={{ color: 'var(--success)' }}>✓</span>
                    )}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={effectiveCertScope === 'lower'}
                    className={`scope-pill ${
                      effectiveCertScope === 'lower' ? 'active' : ''
                    }`}
                    onClick={() => handleOpenEdge('lower')}
                  >
                    {topology === 'square' ? 'Bottom' : 'Diagonal'} (
                    {lowerEdgeTitle})
                    {lowerVerification?.result.valid && (
                      <span style={{ color: 'var(--success)' }}>✓</span>
                    )}
                  </button>
                </div>
              ) : (
                <span className="muted" style={{ fontSize: '0.84rem' }}>
                  P ⇄ Q
                </span>
              )}
            </div>

            <div
              className="scope-pills"
              role="tablist"
              aria-label="Verification method"
            >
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
          </div>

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
                  : `Auto-Verify (${activeSrcName} ⇄ ${activeTgtName})`}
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
                  {activeSrcName} ⇄ {activeTgtName}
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
                    <div
                      className="flex-between"
                      style={{ marginBottom: '0.35rem' }}
                    >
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
                Verify Witnesses Deterministically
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
              style={{
                marginTop: '0.8rem',
                marginBottom: 0,
                padding: '0.7rem 0.9rem',
              }}
            >
              {activeVerification.result.valid ? (
                <div>
                  <strong>
                    {activeVerification.origin === 'induced'
                      ? `Certificate Lifted & Verified (${activeSrcName} ⇄ ${activeTgtName})`
                      : `Certificate Verified (${activeSrcName} ⇄ ${activeTgtName})`}
                  </strong>{' '}
                  — all {activeObligationRows.length} conjugate-product identities
                  passed deterministic free-group verification.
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
                  {activeVerification.result.status === 'timeout' &&
                    mode === 'auto' && (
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
          {atlasReadyVerification && sourceStd && targetStd ? (
            <div className="comm-link-bar">
              <div className="flex-between" style={{ gap: '0.65rem' }}>
                <div
                  className="flex-row"
                  style={{ gap: '0.5rem', fontSize: '0.88rem' }}
                >
                  <strong style={{ color: 'var(--success)' }}>
                    Ready to link:
                  </strong>
                  <span className="math-id">{sourceStd.id}</span>
                  <span>≅</span>
                  <span className="math-id">{targetStd.id}</span>
                  {atlasReadyVerification.origin === 'induced' && (
                    <span className="muted" style={{ fontSize: '0.78rem' }}>
                      (lifted automatically)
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
                      <span className="muted" style={{ fontSize: '0.82rem' }}>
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
                <div
                  className="alert alert-error"
                  style={{ marginTop: '0.5rem', marginBottom: 0 }}
                >
                  {saveError}
                </div>
              )}
            </div>
          ) : anyVerificationValid && !bothStdReady ? (
            <div className="comm-link-bar">
              <div
                className="flex-between"
                style={{ gap: '0.65rem', fontSize: '0.85rem' }}
              >
                <span>
                  <strong>Isomorphism verified.</strong> Standardize{' '}
                  {!sourceStd && !targetStd
                    ? 'Source P and Target Q'
                    : !sourceStd
                      ? 'Source P'
                      : 'Target Q'}{' '}
                  to lift the certificate and link in the Atlas.
                </span>
                <div className="flex-row">
                  {!sourceStd && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => handleStandardizeSide('source')}
                    >
                      Standardize P
                    </button>
                  )}
                  {!targetStd && (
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
        </div>
      )}
    </div>
  );
}
