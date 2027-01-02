import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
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
} from '../math/representation/standardId';
import { wordsEqual } from '../math/representation/freeGroup';
import {
  buildIdentityStandardizationWithWitnesses,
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
import { serializeCertificate } from '../storage/staticJsonStore';
import {
  cancelActiveMathWorker,
  verifyRawIsomorphismWithWorker,
} from '../workers/workerClient';
import { ConflictWarningBanner } from './ConflictWarningBanner';

interface IsomorphismFormProps {
  initialSourceId?: string;
  initialTargetId?: string;
  lockSource?: boolean;
  onSaved?: (cert: IsomorphismCertificate) => void;
}

type EdgeId = 'raw' | 'diagUp' | 'diagDown' | 'std';
const ALL_EDGES: readonly EdgeId[] = ['raw', 'diagUp', 'diagDown', 'std'];

const EDGE_SPECS: Record<EdgeId, { srcStd: boolean; tgtStd: boolean }> = {
  raw: { srcStd: false, tgtStd: false },
  diagUp: { srcStd: true, tgtStd: false },
  diagDown: { srcStd: false, tgtStd: true },
  std: { srcStd: true, tgtStd: true },
};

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

interface EndpointTransform {
  pres: RawPresentation;
  toEndpoint: GeneratorMap;
  fromEndpoint: GeneratorMap;
  witnesses: IsomorphismWitnessBundle;
  standard: StandardPresentation | null;
}

interface EdgeMapInputs {
  phi: Record<number, string>;
  psi: Record<number, string>;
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

interface BoxMetrics {
  left: number;
  right: number;
  top: number;
  bottom: number;
  cx: number;
  cy: number;
  w: number;
  h: number;
}

interface OverlayLayout {
  w: number;
  h: number;
  pBox: BoxMetrics | null;
  qBox: BoxMetrics | null;
  pStdBox: BoxMetrics | null;
  qStdBox: BoxMetrics | null;
}

const EMPTY_SIDE: SideState = {
  inputText: '',
  raw: null,
  parseError: null,
  isAlreadyStandard: false,
  isExpandedStd: false,
  stdResult: null,
};

function makeEmptyAllMaps(): Record<EdgeId, EdgeMapInputs> {
  return {
    raw: { phi: {}, psi: {} },
    diagUp: { phi: {}, psi: {} },
    diagDown: { phi: {}, psi: {} },
    std: { phi: {}, psi: {} },
  };
}

function makeEmptyVerifications(): Record<EdgeId, ScopedVerification | null> {
  return { raw: null, diagUp: null, diagDown: null, std: null };
}

function makeEmptyManualDrafts(): Record<
  EdgeId,
  Record<string, ManualFactorDraft[]>
> {
  return { raw: {}, diagUp: {}, diagDown: {}, std: {} };
}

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

/** Safety cap for live per-keystroke auto-standardization (larger inputs fall back to manual button). */
const LIVE_STD_MAX_RANK = 8;
const LIVE_STD_MAX_TOTAL_LENGTH = 96;

function isRawLiterallyStandard(
  raw: RawPresentation,
  standard: StandardPresentation
): boolean {
  const n = raw.generators.length;
  for (let i = 0; i < n; i++) {
    if (raw.generators[i] !== i + 1) return false;
  }
  for (let i = 0; i < raw.relators.length; i++) {
    if (raw.relators[i].length === 0) return false;
  }
  const flat = flattenStandardPresentation(standard);
  if (flat.generators.length !== n) return false;
  if (flat.relators.length !== raw.relators.length) return false;
  for (let i = 0; i < raw.relators.length; i++) {
    if (!wordsEqual(raw.relators[i], flat.relators[i])) return false;
  }
  return true;
}

function parseSideState(text: string): SideState {
  if (text.trim() === '') {
    return { ...EMPTY_SIDE, inputText: text };
  }
  try {
    const raw = parsePresentation(text);
    const totalLen = raw.relators.reduce((sum, r) => sum + r.length, 0);
    if (
      raw.generators.length <= LIVE_STD_MAX_RANK &&
      totalLen <= LIVE_STD_MAX_TOTAL_LENGTH
    ) {
      const stdResult = standardizePresentationWithWitnesses(raw);
      if (isRawLiterallyStandard(raw, stdResult.standard)) {
        return {
          inputText: text,
          raw,
          parseError: null,
          isAlreadyStandard: true,
          isExpandedStd: false,
          stdResult: buildIdentityStandardizationWithWitnesses(
            stdResult.standard
          ),
        };
      }
      return {
        inputText: text,
        raw,
        parseError: null,
        isAlreadyStandard: false,
        isExpandedStd: true,
        stdResult,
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

// -------------------------------------------------------------------------
// Native MathML Display-Math Renderer for Presentations
// -------------------------------------------------------------------------
function escHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function genIndexToMathMLBase(gen: number): {
  baseXml: string;
  letter: string;
  subNum: number | null;
} {
  const idx = gen - 1;
  const letter = String.fromCharCode(97 + (idx % 26));
  const subNum = idx >= 26 ? Math.floor(idx / 26) : null;
  const baseXml =
    subNum !== null
      ? `<msub><mi>${letter}</mi><mn>${subNum}</mn></msub>`
      : `<mi>${letter}</mi>`;
  return { baseXml, letter, subNum };
}

function renderExponentMathML(
  letter: string,
  subNum: number | null,
  exp: number
): string {
  if (exp === 1) {
    return subNum !== null
      ? `<msub><mi>${escHtml(letter)}</mi><mn>${subNum}</mn></msub>`
      : `<mi>${escHtml(letter)}</mi>`;
  }
  const expXml =
    exp > 1
      ? `<mn>${exp}</mn>`
      : `<mrow><mo>−</mo><mn>${-exp}</mn></mrow>`;
  if (subNum !== null) {
    return `<msubsup><mi>${escHtml(letter)}</mi><mn>${subNum}</mn>${expXml}</msubsup>`;
  }
  return `<msup><mi>${escHtml(letter)}</mi>${expXml}</msup>`;
}

function signedWordToMathML(word: readonly number[]): string {
  if (word.length === 0) return '<mn>1</mn>';
  const runs: Array<{ gen: number; exp: number }> = [];
  for (let i = 0; i < word.length; i++) {
    const l = word[i];
    const gen = Math.abs(l);
    const sign = l > 0 ? 1 : -1;
    const prev = runs[runs.length - 1];
    if (prev && prev.gen === gen && Math.sign(prev.exp) === sign) {
      prev.exp += sign;
    } else {
      runs.push({ gen, exp: sign });
    }
  }
  return runs
    .map(({ gen, exp }) => {
      const { letter, subNum } = genIndexToMathMLBase(gen);
      return renderExponentMathML(letter, subNum, exp);
    })
    .join('');
}

function parseWordStringToMathML(wordStr: string): string {
  const s = wordStr.replace(/\s+/g, '');
  if (!s || s === '1' || s === 'ε') return '<mn>1</mn>';

  type Tok =
    | { kind: 'group'; inner: string; exp: number }
    | { kind: 'letter'; base: string; subNum: number | null; exp: number };
  const tokens: Tok[] = [];
  let i = 0;

  const readSub = (): number | null => {
    let subDigits = '';
    if (s[i] === '_') {
      i++;
      while (i < s.length && /\d/.test(s[i])) subDigits += s[i++];
    } else {
      const subMap: Record<string, string> = {
        '₀': '0',
        '₁': '1',
        '₂': '2',
        '₃': '3',
        '₄': '4',
        '₅': '5',
        '₆': '6',
        '₇': '7',
        '₈': '8',
        '₉': '9',
      };
      while (i < s.length && subMap[s[i]]) subDigits += subMap[s[i++]];
    }
    return subDigits ? Number(subDigits) : null;
  };

  const readExp = (): number => {
    if (s[i] === '^') {
      i++;
      let braced = false;
      if (s[i] === '{') {
        braced = true;
        i++;
      }
      let sign = 1;
      if (s[i] === '-' || s[i] === '−') {
        sign = -1;
        i++;
      } else if (s[i] === '+') {
        i++;
      }
      let num = '';
      while (i < s.length && /\d/.test(s[i])) num += s[i++];
      if (braced && s[i] === '}') i++;
      return num ? sign * Number(num) : 1;
    }
    const supMap: Record<string, number> = {
      '²': 2,
      '³': 3,
      '⁴': 4,
      '⁵': 5,
      '⁶': 6,
      '⁷': 7,
      '⁸': 8,
      '⁹': 9,
    };
    if (s[i] === '⁻') {
      i++;
      let digits = '';
      const supDigits: Record<string, string> = {
        '⁰': '0',
        '¹': '1',
        '²': '2',
        '³': '3',
        '⁴': '4',
        '⁵': '5',
        '⁶': '6',
        '⁷': '7',
        '⁸': '8',
        '⁹': '9',
      };
      while (i < s.length && supDigits[s[i]]) digits += supDigits[s[i++]];
      return digits ? -Number(digits) : -1;
    }
    if (supMap[s[i]]) {
      return supMap[s[i++]];
    }
    return 1;
  };

  while (i < s.length) {
    if (s[i] === '(') {
      let depth = 1;
      const start = i + 1;
      i++;
      while (i < s.length && depth > 0) {
        if (s[i] === '(') depth++;
        else if (s[i] === ')') depth--;
        i++;
      }
      const inner = s.slice(start, i - 1);
      const exp = readExp();
      tokens.push({ kind: 'group', inner, exp });
    } else if (/[a-zA-Z]/.test(s[i])) {
      const ch = s[i++];
      const isInv = ch !== ch.toLowerCase();
      const base = ch.toLowerCase();
      const subNum = readSub();
      const rawExp = readExp();
      const exp = isInv ? -rawExp : rawExp;
      const prev = tokens[tokens.length - 1];
      if (
        prev &&
        prev.kind === 'letter' &&
        prev.base === base &&
        prev.subNum === subNum &&
        Math.sign(prev.exp) === Math.sign(exp)
      ) {
        prev.exp += exp;
      } else {
        tokens.push({ kind: 'letter', base, subNum, exp });
      }
    } else {
      i++;
    }
  }

  return tokens
    .map((tok) => {
      if (tok.kind === 'group') {
        const innerXml = `<mrow><mo>(</mo>${parseWordStringToMathML(tok.inner)}<mo>)</mo></mrow>`;
        if (tok.exp === 1) return innerXml;
        if (tok.exp > 1) return `<msup>${innerXml}<mn>${tok.exp}</mn></msup>`;
        return `<msup>${innerXml}<mrow><mo>−</mo><mn>${-tok.exp}</mn></mrow></msup>`;
      }
      return renderExponentMathML(tok.base, tok.subNum, tok.exp);
    })
    .join('');
}

function buildPresentationMathML(
  gensXmlList: string[],
  relsXmlList: string[]
): string {
  const gensXml =
    gensXmlList.length === 0
      ? '<mspace width="0.15em"/>'
      : gensXmlList
          .map(
            (g, idx) =>
              `${idx > 0 ? '<mo>,</mo><mspace width="0.18em"/>' : ''}${g}`
          )
          .join('');
  const relsXml =
    relsXmlList.length === 0
      ? '<mspace width="0.15em"/>'
      : relsXmlList
          .map(
            (r, idx) =>
              `${idx > 0 ? '<mo>,</mo><mspace width="0.24em"/>' : ''}<mrow>${r}</mrow>`
          )
          .join('');
  return `<math display="block" class="tex-display-math"><mrow><mo stretchy="true" rspace="0.14em">⟨</mo>${gensXml}<mo stretchy="true" lspace="0.36em" rspace="0.36em">∣</mo>${relsXml}<mo stretchy="true" lspace="0.14em">⟩</mo></mrow></math>`;
}

function renderRawPresentationMathML(
  raw: RawPresentation,
  inputText?: string
): string {
  const gensXml = raw.generators.map((g) => genIndexToMathMLBase(g).baseXml);
  const pipeIdx = inputText ? inputText.indexOf('|') : -1;
  if (inputText && pipeIdx !== -1) {
    const relPart = inputText.slice(pipeIdx + 1).trim();
    const relTokens = relPart
      ? relPart
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      : [];
    if (relTokens.length === raw.relators.length) {
      return buildPresentationMathML(
        gensXml,
        relTokens.map((t) => parseWordStringToMathML(t))
      );
    }
  }
  return buildPresentationMathML(
    gensXml,
    raw.relators.map((r) => signedWordToMathML(r))
  );
}

function renderStandardPresentationMathML(
  std: StandardPresentation
): string {
  const flat = flattenStandardPresentation(std);
  const gensXml = flat.generators.map((g) => genIndexToMathMLBase(g).baseXml);
  const relsXml = flat.relators.map((r) => signedWordToMathML(r));
  return buildPresentationMathML(gensXml, relsXml);
}

function getEndpointTransform(
  side: SideState,
  useStd: boolean
): EndpointTransform | null {
  if (!side.raw) return null;
  if (useStd && side.isExpandedStd && side.stdResult) {
    return {
      pres: flattenStandardPresentation(side.stdResult.standard),
      toEndpoint: side.stdResult.toStandard,
      fromEndpoint: side.stdResult.fromStandard,
      witnesses: side.stdResult.witnesses,
      standard: side.stdResult.standard,
    };
  }
  const id = buildIdentityIsomorphismWitness(side.raw);
  return {
    pres: side.raw,
    toEndpoint: id.phi,
    fromEndpoint: id.psi,
    witnesses: id.witnesses,
    standard:
      side.isAlreadyStandard && side.stdResult ? side.stdResult.standard : null,
  };
}

function getActiveEdgesForSides(
  srcSide: SideState,
  tgtSide: SideState
): EdgeId[] {
  if (!srcSide.raw || !tgtSide.raw) return [];
  const s = srcSide.isExpandedStd;
  const t = tgtSide.isExpandedStd;
  if (!s && !t) return ['raw'];
  if (s && !t) return ['raw', 'diagUp'];
  if (!s && t) return ['raw', 'diagDown'];
  return ['raw', 'std', 'diagUp', 'diagDown'];
}

interface EdgeMeta {
  edge: EdgeId;
  srcTr: EndpointTransform;
  tgtTr: EndpointTransform;
  srcName: string;
  tgtName: string;
  srcHtml: ReactNode;
  tgtHtml: ReactNode;
  isoText: string;
  bothStd: boolean;
  phiText: string;
  psiText: string;
  phiHtml: ReactNode;
  psiHtml: ReactNode;
}

function getEdgeMeta(
  edge: EdgeId,
  srcSide: SideState,
  tgtSide: SideState
): EdgeMeta | null {
  const spec = EDGE_SPECS[edge];
  if (!srcSide.raw || !tgtSide.raw) return null;
  if (spec.srcStd && !srcSide.isExpandedStd) return null;
  if (spec.tgtStd && !tgtSide.isExpandedStd) return null;
  const srcTr = getEndpointTransform(srcSide, spec.srcStd);
  const tgtTr = getEndpointTransform(tgtSide, spec.tgtStd);
  if (!srcTr || !tgtTr) return null;

  const srcName = spec.srcStd ? 'P_std' : 'P';
  const tgtName = spec.tgtStd ? 'Q_std' : 'Q';
  const srcHtml = spec.srcStd ? (
    <>
      <span className="tex-italic">P</span>
      <sub>std</sub>
    </>
  ) : (
    <span className="tex-italic">P</span>
  );
  const tgtHtml = spec.tgtStd ? (
    <>
      <span className="tex-italic">Q</span>
      <sub>std</sub>
    </>
  ) : (
    <span className="tex-italic">Q</span>
  );
  const bothStd = Boolean(srcTr.standard && tgtTr.standard);
  const isTop = !spec.srcStd && !spec.tgtStd;
  const phiText = isTop ? 'Φ' : bothStd ? 'Φ_std' : 'Φ′';
  const psiText = isTop ? 'Ψ' : bothStd ? 'Ψ_std' : 'Ψ′';
  const phiHtml = isTop ? (
    <>Φ</>
  ) : bothStd ? (
    <>
      Φ<sub>std</sub>
    </>
  ) : (
    <>Φ′</>
  );
  const psiHtml = isTop ? (
    <>Ψ</>
  ) : bothStd ? (
    <>
      Ψ<sub>std</sub>
    </>
  ) : (
    <>Ψ′</>
  );
  return {
    edge,
    srcTr,
    tgtTr,
    srcName,
    tgtName,
    srcHtml,
    tgtHtml,
    isoText: `${srcName} ≅ ${tgtName}`,
    bothStd,
    phiText,
    psiText,
    phiHtml,
    psiHtml,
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

function hasAnyMapInput(
  inputs: EdgeMapInputs,
  srcGens: readonly number[],
  tgtGens: readonly number[]
): boolean {
  return (
    srcGens.some((g) => (inputs.phi[g] ?? '').trim() !== '') ||
    tgtGens.some((g) => (inputs.psi[g] ?? '').trim() !== '')
  );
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
        `${letterToString(g, true)}↦${wordToDisplay(map[g] ?? [], wordStyle)}`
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
      if (raw === '') return `${letterToString(g, true)}↦—`;
      try {
        const w = parseWord(raw);
        return `${letterToString(g, true)}↦${wordToDisplay(w, wordStyle)}`;
      } catch {
        return `${letterToString(g, true)}↦${raw}`;
      }
    })
    .join(', ');
}

function truncateText(str: string, maxLen: number): string {
  if (str.length <= maxLen) return str;
  return `${str.slice(0, maxLen - 1)}…`;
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

function swapEdgeId(edge: EdgeId | null): EdgeId | null {
  if (edge === 'diagUp') return 'diagDown';
  if (edge === 'diagDown') return 'diagUp';
  return edge;
}

/**
 * Propagates complete generator maps from `originEdge` across all active edges
 * via exact free-group substitution through α_P and α_Q.
 */
function propagateEdgeMaps(
  originEdge: EdgeId,
  baseMaps: Record<EdgeId, EdgeMapInputs>,
  srcSide: SideState,
  tgtSide: SideState
): Record<EdgeId, EdgeMapInputs> {
  const next: Record<EdgeId, EdgeMapInputs> = {
    raw: { phi: { ...baseMaps.raw.phi }, psi: { ...baseMaps.raw.psi } },
    diagUp: { phi: { ...baseMaps.diagUp.phi }, psi: { ...baseMaps.diagUp.psi } },
    diagDown: {
      phi: { ...baseMaps.diagDown.phi },
      psi: { ...baseMaps.diagDown.psi },
    },
    std: { phi: { ...baseMaps.std.phi }, psi: { ...baseMaps.std.psi } },
  };

  const originMeta = getEdgeMeta(originEdge, srcSide, tgtSide);
  if (!originMeta || !srcSide.raw || !tgtSide.raw) return next;

  const parsedOrigin = parseAndValidateMapPair(
    originMeta.srcTr.pres,
    originMeta.tgtTr.pres,
    next[originEdge].phi,
    next[originEdge].psi
  );
  if (!parsedOrigin.phi || !parsedOrigin.psi) return next;

  // Step 1: Pull originEdge -> raw (P ≅ Q)
  let rawPhi: GeneratorMap = parsedOrigin.phi;
  let rawPsi: GeneratorMap = parsedOrigin.psi;
  if (originEdge !== 'raw') {
    const pulled = pullMapsStandardToRaw({
      sourceRawGenerators: srcSide.raw.generators,
      targetRawGenerators: tgtSide.raw.generators,
      fromStandardSource: originMeta.srcTr.fromEndpoint,
      toStandardSource: originMeta.srcTr.toEndpoint,
      fromStandardTarget: originMeta.tgtTr.fromEndpoint,
      toStandardTarget: originMeta.tgtTr.toEndpoint,
      phiStd: parsedOrigin.phi,
      psiStd: parsedOrigin.psi,
    });
    rawPhi = pulled.phiRaw;
    rawPsi = pulled.psiRaw;
    next.raw = {
      phi: mapToInputStrings(rawPhi, srcSide.raw.generators),
      psi: mapToInputStrings(rawPsi, tgtSide.raw.generators),
    };
  }

  // Step 2: Lift raw -> every other active edge
  for (const edge of getActiveEdgesForSides(srcSide, tgtSide)) {
    if (edge === originEdge || edge === 'raw') continue;
    const meta = getEdgeMeta(edge, srcSide, tgtSide);
    if (!meta) continue;
    const lifted = liftMapsRawToStandard({
      sourceStdGenerators: meta.srcTr.pres.generators,
      targetStdGenerators: meta.tgtTr.pres.generators,
      fromStandardSource: meta.srcTr.fromEndpoint,
      toStandardSource: meta.srcTr.toEndpoint,
      fromStandardTarget: meta.tgtTr.fromEndpoint,
      toStandardTarget: meta.tgtTr.toEndpoint,
      phiRaw: rawPhi,
      psiRaw: rawPsi,
    });
    next[edge] = {
      phi: mapToInputStrings(lifted.phiStd, meta.srcTr.pres.generators),
      psi: mapToInputStrings(lifted.psiStd, meta.tgtTr.pres.generators),
    };
  }

  return next;
}

/**
 * Deterministically propagates a verified certificate from `originEdge` to ALL
 * active edges in the commuting diagram (pulling to `raw` if needed, then lifting
 * to every other active edge and verifying each induced certificate deterministically).
 */
function propagateEdgeVerifications(
  originEdge: EdgeId,
  originVerification: ScopedVerification,
  srcSide: SideState,
  tgtSide: SideState,
  sourceOrigin: 'auto' | 'manual'
): {
  verifications: Record<EdgeId, ScopedVerification | null>;
  mapsPatch: Partial<Record<EdgeId, EdgeMapInputs>>;
} {
  const verifications = makeEmptyVerifications();
  const mapsPatch: Partial<Record<EdgeId, EdgeMapInputs>> = {};
  verifications[originEdge] = originVerification;

  if (
    !originVerification.result.valid ||
    !originVerification.result.witnesses ||
    !srcSide.raw ||
    !tgtSide.raw
  ) {
    return { verifications, mapsPatch };
  }

  const originMeta = getEdgeMeta(originEdge, srcSide, tgtSide);
  if (!originMeta) return { verifications, mapsPatch };

  let rawPhi = originVerification.phi;
  let rawPsi = originVerification.psi;
  let rawWit = originVerification.result.witnesses;

  // Step 1: If origin is not raw, pull origin -> raw
  if (originEdge !== 'raw') {
    try {
      const pulled = pullCertificateStandardToRaw({
        rawSource: srcSide.raw,
        stdSource: originMeta.srcTr.pres,
        toStdSource: originMeta.srcTr.toEndpoint,
        fromStdSource: originMeta.srcTr.fromEndpoint,
        sourceStdWitnesses: originMeta.srcTr.witnesses,
        rawTarget: tgtSide.raw,
        stdTarget: originMeta.tgtTr.pres,
        toStdTarget: originMeta.tgtTr.toEndpoint,
        fromStdTarget: originMeta.tgtTr.fromEndpoint,
        targetStdWitnesses: originMeta.tgtTr.witnesses,
        phiStd: originVerification.phi,
        psiStd: originVerification.psi,
        stdWitnesses: originVerification.result.witnesses,
      });

      const verifiedRaw = verifyRawIsomorphismCertificate(
        srcSide.raw,
        tgtSide.raw,
        pulled.phiRaw,
        pulled.psiRaw,
        pulled.rawWitnesses
      );

      verifications.raw = {
        result: verifiedRaw,
        phi: pulled.phiRaw,
        psi: pulled.psiRaw,
        origin: 'induced',
        verifiedBy:
          sourceOrigin === 'auto'
            ? 'proof-kb-pulled-v1'
            : 'manual-conjugate-pulled-v1',
      };
      mapsPatch.raw = {
        phi: mapToInputStrings(pulled.phiRaw, srcSide.raw.generators),
        psi: mapToInputStrings(pulled.psiRaw, tgtSide.raw.generators),
      };
      rawPhi = pulled.phiRaw;
      rawPsi = pulled.psiRaw;
      if (verifiedRaw.valid && verifiedRaw.witnesses) {
        rawWit = verifiedRaw.witnesses;
      } else {
        return { verifications, mapsPatch };
      }
    } catch (err) {
      verifications.raw = {
        result: {
          valid: false,
          status: 'invalid',
          error: `Could not pull certificate: ${err instanceof Error ? err.message : String(err)}`,
        },
        phi: {},
        psi: {},
        origin: 'induced',
        verifiedBy: 'pulled-error',
      };
      return { verifications, mapsPatch };
    }
  }

  // Step 2: Lift raw -> every other active edge
  for (const edge of getActiveEdgesForSides(srcSide, tgtSide)) {
    if (edge === originEdge || edge === 'raw') continue;
    const meta = getEdgeMeta(edge, srcSide, tgtSide);
    if (!meta) continue;
    try {
      const lifted = liftCertificateRawToStandard({
        rawSource: srcSide.raw,
        stdSource: meta.srcTr.pres,
        toStdSource: meta.srcTr.toEndpoint,
        fromStdSource: meta.srcTr.fromEndpoint,
        sourceStdWitnesses: meta.srcTr.witnesses,
        rawTarget: tgtSide.raw,
        stdTarget: meta.tgtTr.pres,
        toStdTarget: meta.tgtTr.toEndpoint,
        fromStdTarget: meta.tgtTr.fromEndpoint,
        targetStdWitnesses: meta.tgtTr.witnesses,
        phiRaw: rawPhi,
        psiRaw: rawPsi,
        rawWitnesses: rawWit,
      });

      const verified =
        meta.srcTr.standard && meta.tgtTr.standard
          ? verifyIsomorphismCertificate(
              meta.srcTr.standard,
              meta.tgtTr.standard,
              lifted.phiStd,
              lifted.psiStd,
              lifted.stdWitnesses
            )
          : verifyRawIsomorphismCertificate(
              meta.srcTr.pres,
              meta.tgtTr.pres,
              lifted.phiStd,
              lifted.psiStd,
              lifted.stdWitnesses
            );

      verifications[edge] = {
        result: verified,
        phi: lifted.phiStd,
        psi: lifted.psiStd,
        origin: 'induced',
        verifiedBy:
          sourceOrigin === 'auto'
            ? 'proof-kb-lifted-v1'
            : 'manual-conjugate-lifted-v1',
      };
      mapsPatch[edge] = {
        phi: mapToInputStrings(lifted.phiStd, meta.srcTr.pres.generators),
        psi: mapToInputStrings(lifted.psiStd, meta.tgtTr.pres.generators),
      };
    } catch (err) {
      verifications[edge] = {
        result: {
          valid: false,
          status: 'invalid',
          error: `Could not lift certificate: ${err instanceof Error ? err.message : String(err)}`,
        },
        phi: {},
        psi: {},
        origin: 'induced',
        verifiedBy: 'lifted-error',
      };
    }
  }

  return { verifications, mapsPatch };
}

// -------------------------------------------------------------------------
// Authentic LaTeX `quiver` / Computer Modern `cm to` SVG Geometry Helpers
// -------------------------------------------------------------------------
function texArrowheadPath(
  tipX: number,
  tipY: number,
  ux: number,
  uy: number
): string {
  const nx = -uy;
  const ny = ux;
  const p1x = tipX - 5.8 * ux + 4.1 * nx;
  const p1y = tipY - 5.8 * uy + 4.1 * ny;
  const c1x = tipX - 3.9 * ux + 1.8 * nx;
  const c1y = tipY - 3.9 * uy + 1.8 * ny;
  const c2x = tipX - 1.7 * ux + 0.18 * nx;
  const c2y = tipY - 1.7 * uy + 0.18 * ny;
  const c3x = tipX - 1.7 * ux - 0.18 * nx;
  const c3y = tipY - 1.7 * uy - 0.18 * ny;
  const c4x = tipX - 3.9 * ux - 1.8 * nx;
  const c4y = tipY - 3.9 * uy - 1.8 * ny;
  const p2x = tipX - 5.8 * ux - 4.1 * nx;
  const p2y = tipY - 5.8 * uy - 4.1 * ny;
  return `M ${p1x.toFixed(2)} ${p1y.toFixed(2)} C ${c1x.toFixed(2)} ${c1y.toFixed(2)} ${c2x.toFixed(2)} ${c2y.toFixed(2)} ${tipX.toFixed(2)} ${tipY.toFixed(2)} C ${c3x.toFixed(2)} ${c3y.toFixed(2)} ${c4x.toFixed(2)} ${c4y.toFixed(2)} ${p2x.toFixed(2)} ${p2y.toFixed(2)}`;
}

function segFromPoints(x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  return { x1, y1, x2, y2, ux: dx / len, uy: dy / len };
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

  const [edgeMaps, setEdgeMaps] = useState<Record<EdgeId, EdgeMapInputs>>(() => {
    const base = makeEmptyAllMaps();
    if (sourceSide.raw && targetSide.raw) {
      base.raw = {
        phi: emptyMapStrings(sourceSide.raw.generators),
        psi: emptyMapStrings(targetSide.raw.generators),
      };
    }
    return base;
  });

  /** Which morphism the user explicitly authored (all others display `induced ≅`). */
  const [sourceEdge, setSourceEdge] = useState<EdgeId | null>(null);
  /** Which morphism is currently open in the top priority mapping panel. */
  const [activeEdge, setActiveEdge] = useState<EdgeId | null>(null);

  const [mode, setMode] = useState<'auto' | 'manual'>('auto');
  const [timeoutMs, setTimeoutMs] = useState(4000);
  const [maxRules, setMaxRules] = useState(2500);
  const [busy, setBusy] = useState(false);

  const [verifications, setVerifications] = useState<
    Record<EdgeId, ScopedVerification | null>
  >(() => makeEmptyVerifications());

  const [manualDrafts, setManualDrafts] = useState<
    Record<EdgeId, Record<string, ManualFactorDraft[]>>
  >(() => makeEmptyManualDrafts());

  const [note, setNote] = useState('');
  const [savedCert, setSavedCert] = useState<IsomorphismCertificate | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<InvariantConflict[]>([]);
  const [copiedJson, setCopiedJson] = useState(false);

  // Swap FLIP animation & priority slide-down refs
  const [swapSeq, setSwapSeq] = useState(0);
  const [swapPulse, setSwapPulse] = useState(false);
  const pendingSwapRef = useRef<SwapRectSnapshot | null>(null);
  const swapTimerRef = useRef<number | null>(null);

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const slideYieldRef = useRef<HTMLDivElement | null>(null);
  const sourceTopRef = useRef<HTMLDivElement | null>(null);
  const targetTopRef = useRef<HTMLDivElement | null>(null);
  const sourceBottomRef = useRef<HTMLDivElement | null>(null);
  const targetBottomRef = useRef<HTMLDivElement | null>(null);
  const targetInputRef = useRef<HTMLInputElement | null>(null);

  const prevActiveEdgeRef = useRef<EdgeId | null>(null);
  const prevInitialSourceRef = useRef(initialSourceId);
  const prevInitialTargetRef = useRef(initialTargetId);

  const [overlayLayout, setOverlayLayout] = useState<OverlayLayout>({
    w: 760,
    h: 160,
    pBox: null,
    qBox: null,
    pStdBox: null,
    qStdBox: null,
  });

  useEffect(() => {
    return () => {
      if (swapTimerRef.current !== null) {
        window.clearTimeout(swapTimerRef.current);
      }
    };
  }, []);

  // Derived topology & active edges
  const showTarget = Boolean(
    sourceSide.raw || targetSide.inputText.trim() !== '' || initialTargetId
  );
  const bothRawReady = Boolean(sourceSide.raw && targetSide.raw);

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

  const activeEdgesList = useMemo(
    () => getActiveEdgesForSides(sourceSide, targetSide),
    [sourceSide, targetSide]
  );

  const sourceStd = sourceSide.stdResult?.standard ?? null;
  const targetStd = targetSide.stdResult?.standard ?? null;
  const bothStdReady = Boolean(sourceStd && targetStd);

  // Measure card bounding boxes inside the full-size tikz-cd canvas
  const measureOverlay = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cRect = canvas.getBoundingClientRect();
    const w = Math.max(300, Math.round(cRect.width));
    const h = Math.max(120, Math.round(cRect.height));

    const boxOf = (el: HTMLDivElement | null): BoxMetrics | null => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        left: r.left - cRect.left,
        right: r.right - cRect.left,
        top: r.top - cRect.top,
        bottom: r.bottom - cRect.top,
        cx: r.left - cRect.left + r.width / 2,
        cy: r.top - cRect.top + r.height / 2,
        w: r.width,
        h: r.height,
      };
    };

    const next: OverlayLayout = {
      w,
      h,
      pBox: boxOf(sourceTopRef.current),
      qBox: boxOf(targetTopRef.current),
      pStdBox: boxOf(sourceBottomRef.current),
      qStdBox: boxOf(targetBottomRef.current),
    };

    setOverlayLayout((prev) => {
      const sameBox = (a: BoxMetrics | null, b: BoxMetrics | null) => {
        if (!a && !b) return true;
        if (!a || !b) return false;
        return (
          Math.abs(a.left - b.left) < 0.5 &&
          Math.abs(a.top - b.top) < 0.5 &&
          Math.abs(a.w - b.w) < 0.5 &&
          Math.abs(a.h - b.h) < 0.5
        );
      };
      if (
        prev.w === next.w &&
        prev.h === next.h &&
        sameBox(prev.pBox, next.pBox) &&
        sameBox(prev.qBox, next.qBox) &&
        sameBox(prev.pStdBox, next.pStdBox) &&
        sameBox(prev.qStdBox, next.qStdBox)
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  useLayoutEffect(() => {
    measureOverlay();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measureOverlay);
    if (canvasRef.current) ro.observe(canvasRef.current);
    if (sourceTopRef.current) ro.observe(sourceTopRef.current);
    if (targetTopRef.current) ro.observe(targetTopRef.current);
    if (sourceBottomRef.current) ro.observe(sourceBottomRef.current);
    if (targetBottomRef.current) ro.observe(targetBottomRef.current);
    return () => ro.disconnect();
  }, [
    showTarget,
    topology,
    sourceSide.isExpandedStd,
    targetSide.isExpandedStd,
    sourceSide.parseError,
    targetSide.parseError,
    measureOverlay,
  ]);

  // Smooth yield animation when the priority mapping panel opens from closed
  useLayoutEffect(() => {
    const wasClosed = prevActiveEdgeRef.current === null;
    prevActiveEdgeRef.current = activeEdge;
    if (!wasClosed || activeEdge === null) return;
    const el = slideYieldRef.current;
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!el || prefersReduced || typeof el.animate !== 'function') return;
    el.animate(
      [{ transform: 'translateY(-14px)' }, { transform: 'translateY(0px)' }],
      { duration: 260, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
  }, [activeEdge]);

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
            transform: `translate(${dx * 0.5}px, ${dy * 0.5 + arcY}px) scale(1.016)`,
            boxShadow: '0 10px 26px rgba(36, 87, 197, 0.18)',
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
          duration: 450,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        }
      );
    };

    animateSlide(sourceTopRef.current, snap.targetTop, -12);
    animateSlide(targetTopRef.current, snap.sourceTop, 12);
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

    if (srcChanged && initialSourceId) setSourceSide(nextSource);
    if (tgtChanged && initialTargetId) setTargetSide(nextTarget);

    if ((srcChanged && initialSourceId) || (tgtChanged && initialTargetId)) {
      setVerifications(makeEmptyVerifications());
      setManualDrafts(makeEmptyManualDrafts());
      setSavedCert(null);
      setSaveError(null);
      setActiveEdge(null);
      setSourceEdge(null);

      const nextMaps = makeEmptyAllMaps();
      if (nextSource.raw && nextTarget.raw) {
        if (srcChanged && tgtChanged && initialSourceId && initialTargetId) {
          nextMaps.raw = {
            phi: emptyMapStrings(nextSource.raw.generators),
            psi: emptyMapStrings(nextTarget.raw.generators),
          };
        } else {
          nextMaps.raw = {
            phi: reconcileMapInputs(
              edgeMaps.raw.phi,
              nextSource.raw.generators,
              nextTarget.raw.generators
            ),
            psi: reconcileMapInputs(
              edgeMaps.raw.psi,
              nextTarget.raw.generators,
              nextSource.raw.generators
            ),
          };
        }
      }
      setEdgeMaps(nextMaps);
    }
  }, [initialSourceId, initialTargetId]);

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

  // Edge metadata & parsed maps for every edge
  const edgeMetas = useMemo(
    () => ({
      raw: getEdgeMeta('raw', sourceSide, targetSide),
      diagUp: getEdgeMeta('diagUp', sourceSide, targetSide),
      diagDown: getEdgeMeta('diagDown', sourceSide, targetSide),
      std: getEdgeMeta('std', sourceSide, targetSide),
    }),
    [sourceSide, targetSide]
  );

  const parsedEdges = useMemo(() => {
    const out: Record<
      EdgeId,
      { phi: GeneratorMap | null; psi: GeneratorMap | null; error: string | null }
    > = {
      raw: { phi: null, psi: null, error: null },
      diagUp: { phi: null, psi: null, error: null },
      diagDown: { phi: null, psi: null, error: null },
      std: { phi: null, psi: null, error: null },
    };
    for (const e of ALL_EDGES) {
      const meta = edgeMetas[e];
      if (meta) {
        out[e] = parseAndValidateMapPair(
          meta.srcTr.pres,
          meta.tgtTr.pres,
          edgeMaps[e].phi,
          edgeMaps[e].psi
        );
      }
    }
    return out;
  }, [edgeMetas, edgeMaps]);

  const isEdgeComplete = (edge: EdgeId) =>
    Boolean(parsedEdges[edge].phi && parsedEdges[edge].psi);

  const isEdgePartial = (edge: EdgeId) => {
    const meta = edgeMetas[edge];
    if (!meta || isEdgeComplete(edge)) return false;
    return hasAnyMapInput(
      edgeMaps[edge],
      meta.srcTr.pres.generators,
      meta.tgtTr.pres.generators
    );
  };

  const isSourceEdgeComplete = Boolean(sourceEdge && isEdgeComplete(sourceEdge));

  const isEdgeInduced = (edge: EdgeId) =>
    Boolean(isSourceEdgeComplete && sourceEdge !== edge && isEdgeComplete(edge));

  const isAnyEdgeComplete = activeEdgesList.some((e) => isEdgeComplete(e));

  // Which edge directly certifies P_std ≅ Q_std for Atlas linking
  const atlasEdge: EdgeId | null = !bothStdReady
    ? null
    : sourceSide.isExpandedStd && targetSide.isExpandedStd
      ? 'std'
      : sourceSide.isExpandedStd
        ? 'diagUp'
        : targetSide.isExpandedStd
          ? 'diagDown'
          : 'raw';

  const atlasReadyVerification: ScopedVerification | null =
    atlasEdge && verifications[atlasEdge]?.result.valid
      ? verifications[atlasEdge]
      : null;

  const anyVerificationValid = activeEdgesList.some(
    (e) => verifications[e]?.result.valid
  );

  const activeMeta = activeEdge ? edgeMetas[activeEdge] : null;
  const activeParsed = activeEdge
    ? parsedEdges[activeEdge]
    : { phi: null, psi: null, error: null };
  const activeVerification = activeEdge ? verifications[activeEdge] : null;

  const activeObligations = useMemo(() => {
    if (!activeMeta || !activeParsed.phi || !activeParsed.psi) return null;
    try {
      return buildRawIsomorphismObligations(
        activeMeta.srcTr.pres,
        activeMeta.tgtTr.pres,
        activeParsed.phi,
        activeParsed.psi
      );
    } catch {
      return null;
    }
  }, [activeMeta, activeParsed.phi, activeParsed.psi]);

  const activeObligationRows = useMemo(() => {
    if (!activeObligations || !activeMeta) return [];
    const srcPres = activeMeta.srcTr.pres;
    const tgtPres = activeMeta.tgtTr.pres;
    return [
      ...activeObligations.phiRelators.map((o) => ({
        key: `phi_relator:${o.index}`,
        label: `${activeMeta.phiText}(r${intToSubscript(o.index + 1)}) = 1 in ${activeMeta.tgtName}`,
        word: o.word,
        relatorCount: tgtPres.relators.length,
        relators: tgtPres.relators,
        relSym: 's' as const,
        verifiedWitness:
          activeVerification?.result.witnesses?.phiRelatorWitnesses[o.index],
      })),
      ...activeObligations.psiRelators.map((o) => ({
        key: `psi_relator:${o.index}`,
        label: `${activeMeta.psiText}(s${intToSubscript(o.index + 1)}) = 1 in ${activeMeta.srcName}`,
        word: o.word,
        relatorCount: srcPres.relators.length,
        relators: srcPres.relators,
        relSym: 'r' as const,
        verifiedWitness:
          activeVerification?.result.witnesses?.psiRelatorWitnesses[o.index],
      })),
      ...activeObligations.psiPhiIds.map((o) => {
        const genSym = letterToString(o.generator ?? o.index + 1, true);
        return {
          key: `psi_phi_id:${o.index}`,
          label: `${activeMeta.psiText}(${activeMeta.phiText}(${genSym}))·${genSym}⁻¹ = 1 in ${activeMeta.srcName}`,
          word: o.word,
          relatorCount: srcPres.relators.length,
          relators: srcPres.relators,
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
          label: `${activeMeta.phiText}(${activeMeta.psiText}(${genSym}))·${genSym}⁻¹ = 1 in ${activeMeta.tgtName}`,
          word: o.word,
          relatorCount: tgtPres.relators.length,
          relators: tgtPres.relators,
          relSym: 's' as const,
          verifiedWitness:
            activeVerification?.result.witnesses?.phiPsiIdentityWitnesses[
              o.index
            ],
        };
      }),
    ];
  }, [activeObligations, activeMeta, activeVerification]);

  // -------------------------------------------------------------------------
  // Event Handlers
  // -------------------------------------------------------------------------
  const clearVerifications = () => {
    setVerifications(makeEmptyVerifications());
    setSavedCert(null);
    setSaveError(null);
  };

  const handleSideTextChange = (which: 'source' | 'target', text: string) => {
    const nextSide = parseSideState(text);
    const nextSource = which === 'source' ? nextSide : sourceSide;
    const nextTarget = which === 'target' ? nextSide : targetSide;

    if (which === 'source') setSourceSide(nextSide);
    else setTargetSide(nextSide);

    clearVerifications();
    setManualDrafts(makeEmptyManualDrafts());

    const nextActiveList = getActiveEdgesForSides(nextSource, nextTarget);
    if (activeEdge && !nextActiveList.includes(activeEdge)) {
      setActiveEdge(null);
    }

    const nextMaps = makeEmptyAllMaps();
    if (nextSource.raw && nextTarget.raw) {
      nextMaps.raw = {
        phi: reconcileMapInputs(
          edgeMaps.raw.phi,
          nextSource.raw.generators,
          nextTarget.raw.generators
        ),
        psi: reconcileMapInputs(
          edgeMaps.raw.psi,
          nextTarget.raw.generators,
          nextSource.raw.generators
        ),
      };
      for (const e of nextActiveList) {
        if (e === 'raw') continue;
        const meta = getEdgeMeta(e, nextSource, nextTarget);
        if (meta) {
          nextMaps[e] = {
            phi: emptyMapStrings(meta.srcTr.pres.generators),
            psi: emptyMapStrings(meta.tgtTr.pres.generators),
          };
        }
      }

      const rawComplete = Boolean(
        parseAndValidateMapPair(
          nextSource.raw,
          nextTarget.raw,
          nextMaps.raw.phi,
          nextMaps.raw.psi
        ).phi
      );
      if (rawComplete) {
        setEdgeMaps(propagateEdgeMaps('raw', nextMaps, nextSource, nextTarget));
        setSourceEdge('raw');
      } else {
        setEdgeMaps(nextMaps);
        setSourceEdge(
          hasAnyMapInput(
            nextMaps.raw,
            nextSource.raw.generators,
            nextTarget.raw.generators
          )
            ? 'raw'
            : null
        );
      }
    } else {
      setEdgeMaps(nextMaps);
      setActiveEdge(null);
      setSourceEdge(null);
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

    if (which === 'source') setSourceSide(updatedSide);
    else setTargetSide(updatedSide);

    setSavedCert(null);
    setSaveError(null);

    if (nextSource.raw && nextTarget.raw) {
      // Ensure empty entries for newly revealed edges, then propagate from sourceEdge if complete
      let nextMaps: Record<EdgeId, EdgeMapInputs> = {
        raw: { phi: { ...edgeMaps.raw.phi }, psi: { ...edgeMaps.raw.psi } },
        diagUp: {
          phi: { ...edgeMaps.diagUp.phi },
          psi: { ...edgeMaps.diagUp.psi },
        },
        diagDown: {
          phi: { ...edgeMaps.diagDown.phi },
          psi: { ...edgeMaps.diagDown.psi },
        },
        std: { phi: { ...edgeMaps.std.phi }, psi: { ...edgeMaps.std.psi } },
      };
      for (const e of getActiveEdgesForSides(nextSource, nextTarget)) {
        const meta = getEdgeMeta(e, nextSource, nextTarget);
        if (meta && Object.keys(nextMaps[e].phi).length === 0) {
          nextMaps[e] = {
            phi: emptyMapStrings(meta.srcTr.pres.generators),
            psi: emptyMapStrings(meta.tgtTr.pres.generators),
          };
        }
      }

      const originEdge =
        sourceEdge &&
        getActiveEdgesForSides(nextSource, nextTarget).includes(sourceEdge)
          ? sourceEdge
          : null;
      if (originEdge) {
        nextMaps = propagateEdgeMaps(originEdge, nextMaps, nextSource, nextTarget);
      }
      setEdgeMaps(nextMaps);

      // If any previously valid verification exists, automatically lift it across the expanded diagram!
      const validOrigin =
        (originEdge && verifications[originEdge]?.result.valid
          ? originEdge
          : ALL_EDGES.find((e) => verifications[e]?.result.valid)) ?? null;
      if (validOrigin && verifications[validOrigin]) {
        const baseVer = verifications[validOrigin]!;
        const prop = propagateEdgeVerifications(
          validOrigin,
          baseVer,
          nextSource,
          nextTarget,
          baseVer.origin === 'manual' ? 'manual' : 'auto'
        );
        setVerifications(prop.verifications);
        if (Object.keys(prop.mapsPatch).length > 0) {
          setEdgeMaps((prev) => ({ ...prev, ...prop.mapsPatch }));
        }
      }
    }
  };

  const handleMapInputChange = (
    edge: EdgeId,
    dir: 'phi' | 'psi',
    gen: number,
    value: string
  ) => {
    const meta = edgeMetas[edge];
    if (!meta) return;

    const updatedEdge: EdgeMapInputs = {
      phi: dir === 'phi' ? { ...edgeMaps[edge].phi, [gen]: value } : edgeMaps[edge].phi,
      psi: dir === 'psi' ? { ...edgeMaps[edge].psi, [gen]: value } : edgeMaps[edge].psi,
    };

    clearVerifications();

    const parsed = parseAndValidateMapPair(
      meta.srcTr.pres,
      meta.tgtTr.pres,
      updatedEdge.phi,
      updatedEdge.psi
    );

    if (parsed.phi && parsed.psi) {
      const base = { ...edgeMaps, [edge]: updatedEdge };
      setEdgeMaps(propagateEdgeMaps(edge, base, sourceSide, targetSide));
      setSourceEdge(edge);
    } else {
      // Clear other edges when the edited edge is no longer complete
      const cleared = makeEmptyAllMaps();
      for (const e of activeEdgesList) {
        if (e === edge) {
          cleared[e] = updatedEdge;
        } else {
          const m = edgeMetas[e];
          if (m) {
            cleared[e] = {
              phi: emptyMapStrings(m.srcTr.pres.generators),
              psi: emptyMapStrings(m.tgtTr.pres.generators),
            };
          }
        }
      }
      setEdgeMaps(cleared);
      setSourceEdge(
        hasAnyMapInput(
          updatedEdge,
          meta.srcTr.pres.generators,
          meta.tgtTr.pres.generators
        )
          ? edge
          : null
      );
    }
  };

  const handleOpenEdge = (edge: EdgeId) => {
    if (!activeEdgesList.includes(edge)) return;
    setActiveEdge(edge);
  };

  const handleSwapSourceTarget = () => {
    if (!sourceSide.inputText && !targetSide.inputText) return;

    pendingSwapRef.current = {
      sourceTop: sourceTopRef.current?.getBoundingClientRect() ?? null,
      targetTop: targetTopRef.current?.getBoundingClientRect() ?? null,
      sourceBottom: sourceBottomRef.current?.getBoundingClientRect() ?? null,
      targetBottom: targetBottomRef.current?.getBoundingClientRect() ?? null,
    };

    setSourceSide(targetSide);
    setTargetSide(sourceSide);

    const invInputs = (m: EdgeMapInputs): EdgeMapInputs => ({
      phi: m.psi,
      psi: m.phi,
    });
    setEdgeMaps((prev) => ({
      raw: invInputs(prev.raw),
      std: invInputs(prev.std),
      diagUp: invInputs(prev.diagDown),
      diagDown: invInputs(prev.diagUp),
    }));

    setManualDrafts((prev) => ({
      raw: swapManualDraftKeys(prev.raw),
      std: swapManualDraftKeys(prev.std),
      diagUp: swapManualDraftKeys(prev.diagDown),
      diagDown: swapManualDraftKeys(prev.diagUp),
    }));

    setVerifications((prev) => ({
      raw: invertScopedVerification(prev.raw),
      std: invertScopedVerification(prev.std),
      diagUp: invertScopedVerification(prev.diagDown),
      diagDown: invertScopedVerification(prev.diagUp),
    }));

    setActiveEdge((prev) => swapEdgeId(prev));
    setSourceEdge((prev) => swapEdgeId(prev));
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
    if (!activeEdge || !activeMeta || !activeParsed.phi || !activeParsed.psi) {
      return;
    }
    const edge = activeEdge;
    setBusy(true);
    setSavedCert(null);
    setSaveError(null);
    setVerifications(makeEmptyVerifications());

    try {
      const res =
        activeMeta.srcTr.standard && activeMeta.tgtTr.standard
          ? await getMathEngine().verifyIsomorphism(
              activeMeta.srcTr.standard,
              activeMeta.tgtTr.standard,
              activeParsed.phi,
              activeParsed.psi,
              undefined,
              { timeoutMs, maxRules }
            )
          : await verifyRawIsomorphismWithWorker(
              activeMeta.srcTr.pres,
              activeMeta.tgtTr.pres,
              activeParsed.phi,
              activeParsed.psi,
              undefined,
              { timeoutMs, maxRules }
            );

      const directVer: ScopedVerification = {
        result: res,
        phi: activeParsed.phi,
        psi: activeParsed.psi,
        origin: 'auto',
        verifiedBy: 'proof-kb-v1',
      };

      const prop = propagateEdgeVerifications(
        edge,
        directVer,
        sourceSide,
        targetSide,
        'auto'
      );
      setVerifications(prop.verifications);
      if (Object.keys(prop.mapsPatch).length > 0) {
        setEdgeMaps((prev) => ({ ...prev, ...prop.mapsPatch }));
      }
      if (!sourceEdge) setSourceEdge(edge);
    } catch (err) {
      setVerifications({
        ...makeEmptyVerifications(),
        [edge]: {
          result: {
            valid: false,
            status: 'timeout',
            error: err instanceof Error ? err.message : String(err),
          },
          phi: activeParsed.phi,
          psi: activeParsed.psi,
          origin: 'auto',
          verifiedBy: 'proof-kb-v1',
        },
      });
    } finally {
      setBusy(false);
    }
  };

  const handleManualVerify = () => {
    if (
      !activeEdge ||
      !activeMeta ||
      !activeParsed.phi ||
      !activeParsed.psi ||
      !activeObligations
    ) {
      return;
    }
    const edge = activeEdge;
    setSavedCert(null);
    setSaveError(null);
    setVerifications(makeEmptyVerifications());

    const activeDrafts = manualDrafts[edge];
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

    try {
      const bundle: IsomorphismWitnessBundle = {
        phiRelatorWitnesses: buildList(
          'phi_relator',
          activeObligations.phiRelators.length
        ),
        psiRelatorWitnesses: buildList(
          'psi_relator',
          activeObligations.psiRelators.length
        ),
        psiPhiIdentityWitnesses: buildList(
          'psi_phi_id',
          activeObligations.psiPhiIds.length
        ),
        phiPsiIdentityWitnesses: buildList(
          'phi_psi_id',
          activeObligations.phiPsiIds.length
        ),
      };

      const res =
        activeMeta.srcTr.standard && activeMeta.tgtTr.standard
          ? verifyIsomorphismCertificate(
              activeMeta.srcTr.standard,
              activeMeta.tgtTr.standard,
              activeParsed.phi,
              activeParsed.psi,
              bundle
            )
          : verifyRawIsomorphismCertificate(
              activeMeta.srcTr.pres,
              activeMeta.tgtTr.pres,
              activeParsed.phi,
              activeParsed.psi,
              bundle
            );

      const directVer: ScopedVerification = {
        result: res,
        phi: activeParsed.phi,
        psi: activeParsed.psi,
        origin: 'manual',
        verifiedBy: 'manual-conjugate-v1',
      };

      const prop = propagateEdgeVerifications(
        edge,
        directVer,
        sourceSide,
        targetSide,
        'manual'
      );
      setVerifications(prop.verifications);
      if (Object.keys(prop.mapsPatch).length > 0) {
        setEdgeMaps((prev) => ({ ...prev, ...prop.mapsPatch }));
      }
      if (!sourceEdge) setSourceEdge(edge);
    } catch (err) {
      setVerifications({
        ...makeEmptyVerifications(),
        [edge]: {
          result: {
            valid: false,
            status: 'invalid',
            error: err instanceof Error ? err.message : String(err),
          },
          phi: activeParsed.phi,
          psi: activeParsed.psi,
          origin: 'manual',
          verifiedBy: 'manual-conjugate-v1',
        },
      });
    }
  };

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

  const addFactor = (key: string) => {
    if (!activeEdge) return;
    setManualDrafts((prev) => ({
      ...prev,
      [activeEdge]: {
        ...prev[activeEdge],
        [key]: [
          ...(prev[activeEdge][key] ?? []),
          { conjugator: '', relatorIndex: 0, sign: 1 },
        ],
      },
    }));
  };

  const updateFactor = (
    key: string,
    idx: number,
    patch: Partial<ManualFactorDraft>
  ) => {
    if (!activeEdge) return;
    setManualDrafts((prev) => {
      const list = (prev[activeEdge][key] ?? []).slice();
      list[idx] = { ...list[idx], ...patch };
      return {
        ...prev,
        [activeEdge]: { ...prev[activeEdge], [key]: list },
      };
    });
  };

  const removeFactor = (key: string, idx: number) => {
    if (!activeEdge) return;
    setManualDrafts((prev) => ({
      ...prev,
      [activeEdge]: {
        ...prev[activeEdge],
        [key]: (prev[activeEdge][key] ?? []).filter((_, i) => i !== idx),
      },
    }));
  };

  // -------------------------------------------------------------------------
  // Render Helpers: Step Ticks, Corner Cards, Atlas Link Bar, SVG Overlay
  // -------------------------------------------------------------------------
  const steps = [
    { n: 1, label: 'Source', done: Boolean(sourceSide.raw) },
    { n: 2, label: 'Target', done: Boolean(targetSide.raw) },
    { n: 3, label: 'Mapping', done: isAnyEdgeComplete },
    { n: 4, label: 'Verify & Link', done: Boolean(atlasReadyVerification) },
  ];

  const renderRawCorner = (which: 'source' | 'target') => {
    const isSource = which === 'source';
    const side = isSource ? sourceSide : targetSide;
    const locked = isSource && lockSource;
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
        <div
          className="flex-between"
          style={{ marginBottom: '0.35rem', gap: '0.4rem' }}
        >
          <span className="comm-corner-label">
            {isSource ? 'Source' : 'Target'}{' '}
            <span className="tex-math tex-italic">{isSource ? 'P' : 'Q'}</span>
          </span>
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
          <div
            className="display-math-box"
            dangerouslySetInnerHTML={{
              __html: renderStandardPresentationMathML(side.stdResult.standard),
            }}
          />
        ) : (
          <>
            <input
              ref={isSource ? undefined : targetInputRef}
              className="input"
              style={{ fontSize: '0.84rem', padding: '0.4rem 0.58rem' }}
              value={side.inputText}
              onChange={(e) => handleSideTextChange(which, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && isSource && side.raw) {
                  e.preventDefault();
                  targetInputRef.current?.focus();
                }
              }}
              placeholder={placeholder}
              spellCheck={false}
              aria-label={isSource ? 'Source P' : 'Target Q'}
            />
            {side.parseError && (
              <div
                style={{
                  marginTop: '0.3rem',
                  fontSize: '0.76rem',
                  color: side.inputText.includes('|')
                    ? 'var(--danger)'
                    : 'var(--text-muted)',
                }}
              >
                {side.parseError}
              </div>
            )}
            <div className="display-math-box" style={{ marginTop: '0.3rem' }}>
              {side.raw ? (
                <div
                  dangerouslySetInnerHTML={{
                    __html: renderRawPresentationMathML(
                      side.raw,
                      side.inputText
                    ),
                  }}
                />
              ) : !side.inputText.trim() ? (
                <span className="muted" style={{ fontSize: '0.76rem' }}>
                  Format: <code>gens | relators</code>
                </span>
              ) : null}
            </div>
            {showStandardizeBtn && (
              <div style={{ marginTop: '0.45rem' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => handleStandardizeSide(which)}
                >
                  Standardize{' '}
                  <span className="tex-math tex-italic">
                    {isSource ? 'P' : 'Q'}
                  </span>
                </button>
              </div>
            )}
          </>
        )}
      </div>
    );
  };

  const renderStdCorner = (which: 'source' | 'target') => {
    const isSource = which === 'source';
    const side = isSource ? sourceSide : targetSide;
    if (!side.isExpandedStd || !side.stdResult) return null;
    const ref = isSource ? sourceBottomRef : targetBottomRef;

    return (
      <div ref={ref} className="comm-corner comm-corner-std-ready comm-reveal">
        <div
          className="flex-between"
          style={{ marginBottom: '0.3rem', gap: '0.4rem' }}
        >
          <span className="comm-corner-label">
            Standard{' '}
            <span className="tex-math">
              <span className="tex-italic">{isSource ? 'P' : 'Q'}</span>
              <sub>std</sub>
            </span>
          </span>
          <a
            href={buildGroupHref(side.stdResult.standard.id)}
            style={{ fontSize: '0.75rem', fontFamily: 'var(--mono)' }}
          >
            {side.stdResult.standard.id} ↗
          </a>
        </div>
        <div
          className="display-math-box"
          dangerouslySetInnerHTML={{
            __html: renderStandardPresentationMathML(side.stdResult.standard),
          }}
        />
      </div>
    );
  };

  const renderAtlasLinkBar = () => {
    if (atlasReadyVerification && sourceStd && targetStd) {
      return (
        <div className="comm-link-bar">
          <div className="flex-between" style={{ gap: '0.65rem' }}>
            <div
              className="flex-row"
              style={{ gap: '0.5rem', fontSize: '0.86rem' }}
            >
              <strong style={{ color: 'var(--success)' }}>
                Ready to link in Atlas:
              </strong>
              <span className="math-id">{sourceStd.id}</span>
              <span className="tex-math">≅</span>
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
                      width: 210,
                      fontFamily: 'var(--sans)',
                      fontSize: '0.84rem',
                      padding: '0.34rem 0.58rem',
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
      );
    }

    if (anyVerificationValid && !bothStdReady) {
      return (
        <div className="comm-link-bar">
          <div
            className="flex-between"
            style={{ gap: '0.65rem', fontSize: '0.84rem' }}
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
            <div className="flex-row" style={{ gap: '0.45rem' }}>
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
      );
    }

    return null;
  };

  // Unified LaTeX (tikz-cd) SVG Arrow Renderer
  const renderTikzIsoArrow = (opts: {
    edge: EdgeId;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    ux: number;
    uy: number;
    labelT?: number;
    crossingOver?: boolean;
  }) => {
    const {
      edge,
      x1,
      y1,
      x2,
      y2,
      ux,
      uy,
      labelT = 0.5,
      crossingOver = false,
    } = opts;
    const meta = edgeMetas[edge];
    if (!meta) return null;

    const active = activeEdge === edge;
    const complete = isEdgeComplete(edge);
    const partial = isEdgePartial(edge);
    const induced = isEdgeInduced(edge);
    const verified = Boolean(verifications[edge]?.result.valid && complete);

    const stateCls = verified
      ? 'is-verified'
      : induced
        ? 'is-induced'
        : complete
          ? 'is-defined'
          : partial
            ? 'is-partial'
            : 'is-undefined';

    const dashArray =
      !complete && !verified ? (partial ? '5 2.8' : '4 3.2') : undefined;
    const strokeW = complete || verified ? 1.18 : 1.08;

    const lx = x1 + (x2 - x1) * labelT;
    const ly = y1 + (y2 - y1) * labelT;

    let labelEl: ReactNode;
    if (!complete && !partial) {
      const boxW = 114;
      const boxH = 22;
      labelEl = (
        <>
          <rect
            className="tikz-label-bg"
            x={lx - boxW / 2}
            y={ly - boxH / 2}
            width={boxW}
            height={boxH}
            rx={4}
            strokeWidth={1}
          />
          <text
            x={lx}
            y={ly + 4.5}
            textAnchor="middle"
            fontSize={12.5}
            fill="currentColor"
            className="tex-math"
          >
            Click to define ≅
          </text>
        </>
      );
    } else if (induced) {
      // Concise borderless `induced ≅` cutout — green when verified, no extra checkmark
      const boxW = 78;
      const boxH = 22;
      labelEl = (
        <>
          <rect
            className="tikz-label-bg"
            x={lx - boxW / 2}
            y={ly - boxH / 2}
            width={boxW}
            height={boxH}
            rx={4}
            strokeWidth={1}
          />
          <text
            x={lx}
            y={ly + 4.5}
            textAnchor="middle"
            fontSize={12.5}
            fill="currentColor"
            className="tex-math"
          >
            induced ≅
          </text>
        </>
      );
    } else {
      // Explicitly authored morphism: borderless 2-line generator map summary (green when verified, no checkmark)
      const phiRaw = `${meta.phiText}: ${formatInputStringsSummary(
        edgeMaps[edge].phi,
        meta.srcTr.pres.generators,
        wordStyle
      )}`;
      const psiRaw = `${meta.psiText}: ${formatInputStringsSummary(
        edgeMaps[edge].psi,
        meta.tgtTr.pres.generators,
        wordStyle
      )}`;
      const phiTxt = truncateText(phiRaw, 26);
      const psiTxt = truncateText(psiRaw, 26);
      const maxChars = Math.max(phiTxt.length, psiTxt.length);
      const boxW = Math.min(206, Math.max(118, maxChars * 6.5 + 20));
      const boxH = 38;
      labelEl = (
        <>
          <rect
            className="tikz-label-bg"
            x={lx - boxW / 2}
            y={ly - boxH / 2}
            width={boxW}
            height={boxH}
            rx={4}
            strokeWidth={1}
          />
          <text
            x={lx}
            y={ly - 4}
            textAnchor="middle"
            fontSize={12.5}
            fill="currentColor"
            className="tex-math"
          >
            {phiTxt}
          </text>
          <text
            x={lx}
            y={ly + 13}
            textAnchor="middle"
            fontSize={12.5}
            fill="currentColor"
            className="tex-math"
            opacity={0.86}
          >
            {psiTxt}
          </text>
        </>
      );
    }

    return (
      <g
        key={edge}
        role="button"
        tabIndex={0}
        aria-label={`Define or inspect mapping ${meta.isoText}`}
        className={`tikz-edge ${stateCls} ${active ? 'is-active' : ''}`}
        onClick={() => handleOpenEdge(edge)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleOpenEdge(edge);
          }
        }}
      >
        {crossingOver && (
          <line
            x1={x1 + (x2 - x1) * 0.44}
            y1={y1 + (y2 - y1) * 0.44}
            x2={x1 + (x2 - x1) * 0.56}
            y2={y1 + (y2 - y1) * 0.56}
            stroke="var(--surface)"
            strokeWidth={6.5}
            strokeLinecap="round"
          />
        )}
        <line
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke="transparent"
          strokeWidth={24}
        />
        <line
          className="tikz-shaft"
          x1={x1 + 0.9 * ux}
          y1={y1 + 0.9 * uy}
          x2={x2 - 0.9 * ux}
          y2={y2 - 0.9 * uy}
          stroke="currentColor"
          strokeWidth={strokeW}
          strokeDasharray={dashArray}
          strokeLinecap="round"
        />
        <path
          className="tikz-shaft"
          d={texArrowheadPath(x2, y2, ux, uy)}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeW}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          className="tikz-shaft"
          d={texArrowheadPath(x1, y1, -ux, -uy)}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeW}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {labelEl}
      </g>
    );
  };

  const renderVerticalTikzArrow = (
    key: string,
    x: number,
    y1: number,
    y2: number,
    subLabel: 'P' | 'Q',
    fullHint: string
  ) => {
    const my = (y1 + y2) / 2;
    const isLeft = subLabel === 'P';
    const tx = isLeft ? x - 12 : x + 12;
    const anchor = isLeft ? 'end' : 'start';
    const shortHint = truncateText(fullHint, 16);
    const sw = 1.18;
    return (
      <g key={key}>
        <title>{`α_${subLabel}: ${fullHint}`}</title>
        <line
          x1={x}
          y1={y1 + 0.9}
          x2={x}
          y2={y2 - 0.9}
          stroke="var(--text)"
          strokeWidth={sw}
          strokeLinecap="round"
        />
        <path
          d={texArrowheadPath(x, y2, 0, 1)}
          fill="none"
          stroke="var(--text)"
          strokeWidth={sw}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d={texArrowheadPath(x, y1, 0, -1)}
          fill="none"
          stroke="var(--text)"
          strokeWidth={sw}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <text
          x={tx}
          y={my - (shortHint ? 2 : -4)}
          textAnchor={anchor}
          fontSize={13.5}
          fill="var(--text)"
          className="tex-math"
        >
          α
          <tspan dy={3} fontSize={11.5}>
            {subLabel}
          </tspan>
        </text>
        {shortHint && (
          <text
            x={tx}
            y={my + 16}
            textAnchor={anchor}
            fontSize={12}
            fill="var(--text-muted)"
            className="tex-math"
          >
            {shortHint}
          </text>
        )}
      </g>
    );
  };

  const renderSvgOverlay = () => {
    const { w, h, pBox, qBox, pStdBox, qStdBox } = overlayLayout;
    if (!pBox) return null;

    const items: ReactNode[] = [];

    // Vertical standardization arrows α_P and α_Q (drawn as soon as either side is expanded)
    if (pStdBox && sourceSide.stdResult && sourceSide.raw) {
      const hint = formatMapSummary(
        sourceSide.stdResult.toStandard,
        sourceSide.raw.generators,
        wordStyle
      );
      items.push(
        renderVerticalTikzArrow(
          'vert-p',
          pBox.cx,
          pBox.bottom + 8,
          pStdBox.top - 8,
          'P',
          hint
        )
      );
    }
    if (qBox && qStdBox && targetSide.stdResult && targetSide.raw) {
      const hint = formatMapSummary(
        targetSide.stdResult.toStandard,
        targetSide.raw.generators,
        wordStyle
      );
      items.push(
        renderVerticalTikzArrow(
          'vert-q',
          qBox.cx,
          qBox.bottom + 8,
          qStdBox.top - 8,
          'Q',
          hint
        )
      );
    }

    if (qBox) {
      const padX = 14;
      const xLeft = Math.max(pBox.right, pStdBox ? pStdBox.right : 0) + padX;
      const xRight =
        Math.min(qBox.left, qStdBox ? qStdBox.left : Infinity) - padX;
      if (xRight - xLeft >= 40) {
        const yTop = (pBox.cy + qBox.cy) / 2;
        const yDiagTop = Math.min(pBox.bottom, qBox.bottom) - 12;

        const yBot =
          pStdBox && qStdBox
            ? (pStdBox.cy + qStdBox.cy) / 2
            : pStdBox
              ? pStdBox.cy
              : qStdBox
                ? qStdBox.cy
                : yTop;
        const yDiagBot =
          pStdBox && qStdBox
            ? Math.max(pStdBox.top, qStdBox.top) + 12
            : pStdBox
              ? pStdBox.top + 12
              : qStdBox
                ? qStdBox.top + 12
                : yDiagTop;

        // Top horizontal edge P ≅ Q (or fine dashed placeholder while Q is incomplete)
        if (bothRawReady) {
          const seg = segFromPoints(xLeft, yTop, xRight, yTop);
          items.push(renderTikzIsoArrow({ edge: 'raw', ...seg, labelT: 0.5 }));
        } else {
          items.push(
            <line
              key="pending-top"
              x1={xLeft}
              y1={yTop}
              x2={xRight}
              y2={yTop}
              stroke="var(--border-strong)"
              strokeWidth={1.08}
              strokeDasharray="4 3.2"
            />
          );
        }

        // Single diagonal (triangle) OR bottom + aligned midpoint-crossing X diagonals (square)
        if (topology === 'left-triangle' && pStdBox) {
          const segUp = segFromPoints(xLeft, yDiagBot, xRight, yDiagTop);
          items.push(
            renderTikzIsoArrow({ edge: 'diagUp', ...segUp, labelT: 0.5 })
          );
        } else if (topology === 'right-triangle' && qStdBox) {
          const segDown = segFromPoints(xLeft, yDiagTop, xRight, yDiagBot);
          items.push(
            renderTikzIsoArrow({ edge: 'diagDown', ...segDown, labelT: 0.5 })
          );
        } else if (topology === 'square' && pStdBox && qStdBox) {
          const segBot = segFromPoints(xLeft, yBot, xRight, yBot);
          items.push(
            renderTikzIsoArrow({ edge: 'std', ...segBot, labelT: 0.5 })
          );

          const segDown = segFromPoints(xLeft, yDiagTop, xRight, yDiagBot);
          const segUp = segFromPoints(xLeft, yDiagBot, xRight, yDiagTop);
          const upOnTop = activeEdge !== 'diagDown';

          if (upOnTop) {
            items.push(
              renderTikzIsoArrow({ edge: 'diagDown', ...segDown, labelT: 0.27 })
            );
            items.push(
              renderTikzIsoArrow({
                edge: 'diagUp',
                ...segUp,
                labelT: 0.27,
                crossingOver: true,
              })
            );
          } else {
            items.push(
              renderTikzIsoArrow({ edge: 'diagUp', ...segUp, labelT: 0.27 })
            );
            items.push(
              renderTikzIsoArrow({
                edge: 'diagDown',
                ...segDown,
                labelT: 0.27,
                crossingOver: true,
              })
            );
          }
        }
      }
    }

    if (items.length === 0) return null;

    return (
      <svg
        className="tikz-overlay-svg"
        viewBox={`0 0 ${w} ${h}`}
        aria-label="Commutative diagram arrows"
      >
        {items}
      </svg>
    );
  };

  // Priority Mapping & Verification Stage (slides down from above)
  const renderPriorityStage = () => {
    if (!activeEdge || !activeMeta) return null;
    const induced = isEdgeInduced(activeEdge);
    const srcMeta = induced && sourceEdge ? edgeMetas[sourceEdge] : null;
    const curInputs = edgeMaps[activeEdge];
    const activeDrafts = manualDrafts[activeEdge];
    const canVerifyActive = Boolean(activeParsed.phi && activeParsed.psi);

    return (
      <div className="comm-priority-stage comm-slide-down">
        <div
          className="flex-between"
          style={{ marginBottom: '0.7rem', gap: '0.5rem' }}
        >
          <div className="flex-row" style={{ gap: '0.45rem', fontSize: '0.84rem' }}>
            <span style={{ fontWeight: 650 }}>Mapping</span>
            <span className="tex-math" style={{ fontWeight: 650, fontSize: '0.96rem' }}>
              {activeMeta.srcHtml} ≅ {activeMeta.tgtHtml}
            </span>
            {induced && srcMeta ? (
              <span className="muted" style={{ fontSize: '0.78rem' }}>
                · induced from{' '}
                <span className="tex-math">
                  {srcMeta.srcHtml} ≅ {srcMeta.tgtHtml}
                </span>{' '}
                (editing switches authorship here)
              </span>
            ) : activeEdgesList.length > 1 ? (
              <span className="muted" style={{ fontSize: '0.78rem' }}>
                · click another arrow in the diagram to switch
              </span>
            ) : null}
          </div>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setActiveEdge(null)}
          >
            Done
          </button>
        </div>

        <div className="comm-priority-maps">
          <div
            className={`comm-priority-map-card comm-map-phi ${
              swapPulse ? 'is-swap-pulse' : ''
            }`}
          >
            <div
              className="flex-between"
              style={{ marginBottom: '0.45rem', fontSize: '0.82rem' }}
            >
              <span
                className="tex-math"
                style={{ fontWeight: 650, fontSize: '0.94rem' }}
              >
                {activeMeta.phiHtml} : {activeMeta.srcHtml} → {activeMeta.tgtHtml}
              </span>
              <span className="muted" style={{ fontSize: '0.76rem' }}>
                forward
              </span>
            </div>
            <div className="comm-map-entries">
              {activeMeta.srcTr.pres.generators.length === 0 ? (
                <span className="muted" style={{ fontSize: '0.8rem' }}>
                  trivial
                </span>
              ) : (
                activeMeta.srcTr.pres.generators.map((g, idx) => (
                  <label
                    key={`${activeEdge}-phi-${g}`}
                    className="comm-gen-pair"
                  >
                    <span className="comm-gen-label tex-math tex-italic">
                      {letterToString(g, true)} ↦
                    </span>
                    <input
                      className="comm-gen-input"
                      autoFocus={idx === 0 && !canVerifyActive}
                      value={curInputs.phi[g] ?? ''}
                      onChange={(e) =>
                        handleMapInputChange(
                          activeEdge,
                          'phi',
                          g,
                          e.target.value
                        )
                      }
                      spellCheck={false}
                    />
                  </label>
                ))
              )}
            </div>
          </div>

          <div
            className={`comm-priority-map-card comm-map-psi ${
              swapPulse ? 'is-swap-pulse' : ''
            }`}
          >
            <div
              className="flex-between"
              style={{ marginBottom: '0.45rem', fontSize: '0.82rem' }}
            >
              <span
                className="tex-math"
                style={{ fontWeight: 650, fontSize: '0.94rem' }}
              >
                {activeMeta.psiHtml} : {activeMeta.tgtHtml} → {activeMeta.srcHtml}
              </span>
              <span className="muted" style={{ fontSize: '0.76rem' }}>
                inverse
              </span>
            </div>
            <div className="comm-map-entries">
              {activeMeta.tgtTr.pres.generators.length === 0 ? (
                <span className="muted" style={{ fontSize: '0.8rem' }}>
                  trivial
                </span>
              ) : (
                activeMeta.tgtTr.pres.generators.map((g) => (
                  <label
                    key={`${activeEdge}-psi-${g}`}
                    className="comm-gen-pair"
                  >
                    <span className="comm-gen-label tex-math tex-italic">
                      {letterToString(g, true)} ↦
                    </span>
                    <input
                      className="comm-gen-input"
                      value={curInputs.psi[g] ?? ''}
                      onChange={(e) =>
                        handleMapInputChange(
                          activeEdge,
                          'psi',
                          g,
                          e.target.value
                        )
                      }
                      spellCheck={false}
                    />
                  </label>
                ))
              )}
            </div>
          </div>
        </div>

        {activeParsed.error && (
          <div
            style={{
              marginTop: '0.45rem',
              fontSize: '0.8rem',
              color: 'var(--danger)',
            }}
          >
            {activeParsed.error}
          </div>
        )}

        {/* Delayed Verification Controls: ONLY revealed once mapping is completely entered */}
        {canVerifyActive && (
          <div className="comm-priority-verify comm-reveal">
            <div
              className="flex-between"
              style={{ gap: '0.6rem', marginBottom: mode === 'manual' ? '0.65rem' : 0 }}
            >
              <div className="flex-row" style={{ gap: '0.6rem' }}>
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

                {mode === 'auto' && (
                  <>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busy}
                      onClick={handleAutoVerify}
                    >
                      {busy ? (
                        'Searching for witness...'
                      ) : (
                        <>
                          Verify (
                          <span className="tex-math">
                            {activeMeta.srcHtml} ≅ {activeMeta.tgtHtml}
                          </span>
                          )
                        </>
                      )}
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
                  </>
                )}
              </div>

              {mode === 'auto' && (
                <div className="flex-row" style={{ gap: '0.55rem' }}>
                  <label className="muted" style={{ fontSize: '0.78rem' }}>
                    Timeout (ms):{' '}
                    <input
                      type="number"
                      className="input"
                      style={{
                        width: 78,
                        display: 'inline-block',
                        padding: '0.24rem 0.4rem',
                        fontSize: '0.8rem',
                      }}
                      value={timeoutMs}
                      min={500}
                      max={30000}
                      step={500}
                      onChange={(e) =>
                        setTimeoutMs(Number(e.target.value) || 4000)
                      }
                    />
                  </label>
                  <label className="muted" style={{ fontSize: '0.78rem' }}>
                    Max rules:{' '}
                    <input
                      type="number"
                      className="input"
                      style={{
                        width: 78,
                        display: 'inline-block',
                        padding: '0.24rem 0.4rem',
                        fontSize: '0.8rem',
                      }}
                      value={maxRules}
                      min={100}
                      max={20000}
                      step={500}
                      onChange={(e) =>
                        setMaxRules(Number(e.target.value) || 2500)
                      }
                    />
                  </label>
                </div>
              )}
            </div>

            {mode === 'manual' && (
              <div>
                <p
                  className="muted"
                  style={{ marginTop: 0, fontSize: '0.82rem' }}
                >
                  For each obligation word <code>w</code> on{' '}
                  <strong className="tex-math">
                    {activeMeta.srcHtml} ≅ {activeMeta.tgtHtml}
                  </strong>
                  , specify conjugate factors <code>uᵢ · rⱼ^εᵢ · uᵢ⁻¹</code>{' '}
                  whose free-group product equals <code>w</code>. Empty words (
                  <code>ε</code>) require 0 factors.
                </p>
                {activeObligationRows.map((row) => {
                  const factors = activeDrafts[row.key] ?? [];
                  return (
                    <div
                      key={row.key}
                      style={{
                        border: '1px solid var(--border)',
                        borderRadius: 8,
                        padding: '0.6rem',
                        marginBottom: '0.45rem',
                        background: 'var(--surface)',
                      }}
                    >
                      <div
                        className="flex-between"
                        style={{ marginBottom: '0.3rem' }}
                      >
                        <div style={{ fontSize: '0.84rem' }}>
                          <strong>{row.label}</strong>:{' '}
                          <span
                            className="math-expr"
                            style={{ fontSize: '0.84rem' }}
                          >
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
                        <div className="muted" style={{ fontSize: '0.78rem' }}>
                          {row.word.length === 0
                            ? 'Already trivial in the free group (0 factors needed).'
                            : 'No factors yet.'}
                        </div>
                      ) : (
                        factors.map((f, fIdx) => (
                          <div
                            key={fIdx}
                            className="flex-row"
                            style={{ marginTop: '0.3rem' }}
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
                                  sign:
                                    Number(e.target.value) === -1 ? -1 : 1,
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
                  marginTop: '0.75rem',
                  marginBottom: 0,
                  padding: '0.65rem 0.85rem',
                }}
              >
                {activeVerification.result.valid ? (
                  <div>
                    <strong>
                      {activeVerification.origin === 'induced'
                        ? `Certificate Lifted & Verified (${activeMeta.isoText})`
                        : `Certificate Verified (${activeMeta.isoText})`}
                    </strong>{' '}
                    — all {activeObligationRows.length} conjugate-product
                    identities passed deterministic free-group verification.
                    {activeObligationRows.length > 0 && (
                      <details style={{ marginTop: '0.4rem' }}>
                        <summary>
                          Inspect {activeObligationRows.length} verified
                          witnesses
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
                      <div
                        style={{ marginTop: '0.3rem', fontFamily: 'var(--mono)' }}
                      >
                        Expected:{' '}
                        {wordToAscii(
                          activeVerification.result.failedObligation
                            .expectedWord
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

            {renderAtlasLinkBar()}
          </div>
        )}
      </div>
    );
  };

  const hasBottomRow = sourceSide.isExpandedStd || targetSide.isExpandedStd;
  const rowGapPx = !hasBottomRow ? 0 : topology === 'square' ? 176 : 128;

  return (
    <div className="comm-square-shell">
      {/* Top Step Progression Bar & Swap Button */}
      <div className="comm-square-toolbar">
        <div className="comm-step-ticks" aria-label="Linking progress">
          {steps.map((s, idx) => (
            <span key={s.n} className="comm-step-item-wrap">
              <span
                className={`comm-step-item ${s.done ? 'is-done' : ''}`}
              >
                <span className="comm-step-badge">
                  {s.done ? '✓' : s.n}
                </span>
                <span>{s.label}</span>
              </span>
              {idx < steps.length - 1 && (
                <span className="comm-step-sep" aria-hidden="true">
                  ›
                </span>
              )}
            </span>
          ))}
        </div>

        {showTarget && !lockSource && (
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
        )}
      </div>

      {/* Priority Mapping & Verification Stage (slides down from above) */}
      {renderPriorityStage()}

      {/* Persistent Left-Anchored Full-Size quiver Diagram Stage (Option C: zero focus loss) */}
      <div ref={slideYieldRef} className="comm-square-canvas">
        <div ref={canvasRef} className="tikz-canvas">
          {renderSvgOverlay()}
          <div className="tikz-grid" style={{ rowGap: `${rowGapPx}px` }}>
            <div style={{ gridColumn: 1, gridRow: 1 }}>
              {renderRawCorner('source')}
            </div>
            {showTarget && (
              <div style={{ gridColumn: 3, gridRow: 1 }}>
                {renderRawCorner('target')}
              </div>
            )}
            {sourceSide.isExpandedStd && (
              <div style={{ gridColumn: 1, gridRow: 2 }}>
                {renderStdCorner('source')}
              </div>
            )}
            {targetSide.isExpandedStd && (
              <div style={{ gridColumn: 3, gridRow: 2 }}>
                {renderStdCorner('target')}
              </div>
            )}
          </div>
        </div>
      </div>

      {conflicts.length > 0 && (
        <div style={{ padding: '0 1.2rem 1rem' }}>
          <ConflictWarningBanner conflicts={conflicts} />
        </div>
      )}

      {/* Keep Atlas Link Bar accessible if the user closed the priority panel after verifying */}
      {activeEdge === null && (atlasReadyVerification || anyVerificationValid) && (
        <div className="comm-verify-strip comm-reveal">
          {renderAtlasLinkBar()}
        </div>
      )}
    </div>
  );
}
