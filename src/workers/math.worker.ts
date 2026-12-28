import { autoProveIsomorphism } from '../math/autoProver';
import { buildCanonicalPresentation } from '../math/canonicalId';
import type {
  CanonicalComponent,
  CanonicalPresentation,
  EnumerateResult,
  GeneratorMap,
  PartitionSpec,
  VerificationResult,
  VerifyOptions,
} from '../math/contracts';
import {
  checkPartitionGuardrail,
  DEFAULT_GUARDRAIL,
  generateGlobalEnumeration,
  generatePresentationsByTotalLength,
  generatePresentationsOrderly,
  generatePresentationsOrderlyByPartition,
  parseMultiplicities,
} from '../math/enumerate';
import { computeAbelianization } from '../math/invariants';

export type BrowseFilterMode =
  | 'all'
  | 'perfect'
  | 'non_perfect'
  | 'provably_infinite'
  | 'finite_abelianization'
  | 'abelianization_match'
  | 'exclude_known_trivial'
  | 'known_abelian'
  | 'known_finite'
  | 'known_trivial';

export interface BrowseFilterSpec {
  mode: BrowseFilterMode;
  /** Used when mode === 'abelianization_match' (case-insensitive substring or exact match). */
  abelianizationQuery?: string;
  /** Set of canonical IDs matching known-graph filters (passed from GraphStore). */
  knownMatchIds?: string[];
}

export interface FilteredChunkResult {
  items: Array<{ presentation: CanonicalPresentation; index: number; abelianization: string }>;
  nextCursorIndex: number;
  scannedCount: number;
  hasMore: boolean;
  elapsedMs: number;
  blockedByGuardrail: boolean;
  guardrailReason?: string;
}

export type SampleRangeScope =
  | 'global'
  | 'totalLength'
  | 'rankAndLength'
  | 'partition';

export interface RangeSampleResult {
  items: CanonicalPresentation[];
  hasMore: boolean;
  elapsedMs: number;
  blockedByGuardrail: boolean;
  guardrailReason?: string;
}

export type WorkerRequest =
  | {
      id: number;
      type: 'enumerate';
      spec: PartitionSpec;
      offset: number;
      limit: number;
    }
  | {
      id: number;
      type: 'enumerateFiltered';
      spec: PartitionSpec;
      startIndex: number;
      limit: number;
      filter: BrowseFilterSpec;
      maxScanPerChunk?: number;
    }
  | {
      id: number;
      type: 'sampleRange';
      scope?: SampleRangeScope;
      maxgen?: number;
      /** If provided (or scope === 'partition'), sample this exact partition. */
      partition?: number[];
      totalLength?: number;
      startIndex: number;
      count: number;
    }
  | {
      id: number;
      type: 'locate';
      spec: PartitionSpec;
      targetId: string;
      maxScan?: number;
    }
  | {
      id: number;
      type: 'autoProve';
      source: CanonicalPresentation;
      target: CanonicalPresentation;
      phi: GeneratorMap;
      psi: GeneratorMap;
      options?: VerifyOptions;
    };

export type WorkerResponse =
  | { id: number; ok: true; type: 'enumerate'; result: EnumerateResult }
  | { id: number; ok: true; type: 'enumerateFiltered'; result: FilteredChunkResult }
  | { id: number; ok: true; type: 'sampleRange'; result: RangeSampleResult }
  | { id: number; ok: true; type: 'locate'; index: number | null; scanned: number }
  | { id: number; ok: true; type: 'autoProve'; result: VerificationResult }
  | { id: number; ok: false; error: string };

interface CursorState {
  key: string;
  gen: Generator<CanonicalComponent, void, void>;
  buffer: CanonicalPresentation[];
  done: boolean;
}

let cachedCursor: CursorState | null = null;

function specKey(spec: PartitionSpec): string {
  const mult = parseMultiplicities(spec.partition);
  return `part:${spec.maxgen}:${mult.map(([l, c]) => `${l}x${c}`).join(',')}`;
}

function getPartitionCursor(spec: PartitionSpec): CursorState {
  const key = specKey(spec);
  if (cachedCursor && cachedCursor.key === key) {
    return cachedCursor;
  }
  cachedCursor = {
    key,
    gen: generatePresentationsOrderlyByPartition(spec.partition, spec.maxgen),
    buffer: [],
    done: false,
  };
  return cachedCursor;
}

function advanceCursor(cursor: CursorState, targetCount: number): void {
  while (!cursor.done && cursor.buffer.length < targetCount) {
    const next = cursor.gen.next();
    if (next.done) {
      cursor.done = true;
      break;
    }
    cursor.buffer.push(buildCanonicalPresentation([next.value]));
  }
}

function matchesFilter(
  cp: CanonicalPresentation,
  filter: BrowseFilterSpec,
  knownSet: Set<string> | null
): { pass: boolean; abelianization: string } {
  const ab = computeAbelianization(cp);
  switch (filter.mode) {
    case 'all':
      return { pass: true, abelianization: ab.formatted };
    case 'perfect':
      return { pass: ab.isTrivial, abelianization: ab.formatted };
    case 'non_perfect':
      return { pass: !ab.isTrivial, abelianization: ab.formatted };
    case 'provably_infinite':
      return { pass: ab.freeRank > 0, abelianization: ab.formatted };
    case 'finite_abelianization':
      return { pass: ab.freeRank === 0, abelianization: ab.formatted };
    case 'abelianization_match': {
      const q = (filter.abelianizationQuery ?? '').trim().toLowerCase();
      if (!q) return { pass: true, abelianization: ab.formatted };
      return {
        pass: ab.formatted.toLowerCase().includes(q),
        abelianization: ab.formatted,
      };
    }
    case 'exclude_known_trivial':
      return { pass: !(knownSet?.has(cp.id) ?? false), abelianization: ab.formatted };
    case 'known_abelian':
    case 'known_finite':
    case 'known_trivial':
      return { pass: knownSet?.has(cp.id) ?? false, abelianization: ab.formatted };
  }
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    if (req.type === 'enumerate') {
      const check = checkPartitionGuardrail(req.spec);
      if (check.blocked) {
        self.postMessage({
          id: req.id,
          ok: true,
          type: 'enumerate',
          result: {
            items: [],
            hasMore: false,
            estimatedUpperBound: check.estimatedUpperBound,
            blockedByGuardrail: true,
            guardrailReason: check.reason,
          },
        } satisfies WorkerResponse);
        return;
      }

      const cursor = getPartitionCursor(req.spec);
      advanceCursor(cursor, req.offset + req.limit + 1);
      const items = cursor.buffer.slice(req.offset, req.offset + req.limit);
      const hasMore = cursor.buffer.length > req.offset + req.limit;

      self.postMessage({
        id: req.id,
        ok: true,
        type: 'enumerate',
        result: {
          items,
          hasMore,
          estimatedUpperBound: check.estimatedUpperBound,
          blockedByGuardrail: false,
        },
      } satisfies WorkerResponse);
      return;
    }

    if (req.type === 'enumerateFiltered') {
      const t0 = performance.now();
      const check = checkPartitionGuardrail(req.spec);
      if (check.blocked) {
        self.postMessage({
          id: req.id,
          ok: true,
          type: 'enumerateFiltered',
          result: {
            items: [],
            nextCursorIndex: req.startIndex,
            scannedCount: 0,
            hasMore: false,
            elapsedMs: performance.now() - t0,
            blockedByGuardrail: true,
            guardrailReason: check.reason,
          },
        } satisfies WorkerResponse);
        return;
      }

      const cursor = getPartitionCursor(req.spec);
      const knownSet = req.filter.knownMatchIds
        ? new Set(req.filter.knownMatchIds)
        : null;
      const maxScan = req.maxScanPerChunk ?? 4000;

      const items: FilteredChunkResult['items'] = [];
      let idx = req.startIndex;
      let scanned = 0;

      while (items.length < req.limit && scanned < maxScan) {
        advanceCursor(cursor, idx + 1);
        if (idx >= cursor.buffer.length) break;
        const cp = cursor.buffer[idx];
        const m = matchesFilter(cp, req.filter, knownSet);
        if (m.pass) {
          items.push({ presentation: cp, index: idx, abelianization: m.abelianization });
        }
        idx++;
        scanned++;
      }

      // Peek one more item to determine if cursor has remaining unvisited items
      advanceCursor(cursor, idx + 1);
      const hasMore = idx < cursor.buffer.length;

      self.postMessage({
        id: req.id,
        ok: true,
        type: 'enumerateFiltered',
        result: {
          items,
          nextCursorIndex: idx,
          scannedCount: scanned,
          hasMore,
          elapsedMs: performance.now() - t0,
          blockedByGuardrail: false,
        },
      } satisfies WorkerResponse);
      return;
    }

    if (req.type === 'sampleRange') {
      const t0 = performance.now();
      const scope: SampleRangeScope =
        req.scope ?? (req.partition ? 'partition' : 'rankAndLength');

      if (scope === 'partition' || scope === 'rankAndLength') {
        const spec: PartitionSpec = {
          maxgen: req.maxgen ?? 1,
          partition: req.partition ?? [req.totalLength ?? 4],
        };
        const check = checkPartitionGuardrail(spec);
        if (check.blocked) {
          self.postMessage({
            id: req.id,
            ok: true,
            type: 'sampleRange',
            result: {
              items: [],
              hasMore: false,
              elapsedMs: performance.now() - t0,
              blockedByGuardrail: true,
              guardrailReason: check.reason,
            },
          } satisfies WorkerResponse);
          return;
        }
      } else if (scope === 'totalLength') {
        const len = req.totalLength ?? 4;
        if (len > DEFAULT_GUARDRAIL.maxTotalLength) {
          self.postMessage({
            id: req.id,
            ok: true,
            type: 'sampleRange',
            result: {
              items: [],
              hasMore: false,
              elapsedMs: performance.now() - t0,
              blockedByGuardrail: true,
              guardrailReason: `Total length ${len} exceeds the interactive limit (max ${DEFAULT_GUARDRAIL.maxTotalLength}).`,
            },
          } satisfies WorkerResponse);
          return;
        }
      }

      const gen =
        scope === 'global'
          ? generateGlobalEnumeration(2)
          : scope === 'totalLength'
            ? generatePresentationsByTotalLength(req.totalLength ?? 4)
            : scope === 'partition' && req.partition
              ? generatePresentationsOrderlyByPartition(req.partition, req.maxgen ?? 1)
              : generatePresentationsOrderly(req.totalLength ?? 4, req.maxgen ?? 1);

      const items: CanonicalPresentation[] = [];
      let idx = 0;
      let hasMore = false;
      for (const comp of gen) {
        if (idx < req.startIndex) {
          idx++;
          continue;
        }
        if (items.length < req.count) {
          items.push(buildCanonicalPresentation([comp]));
          idx++;
        } else {
          hasMore = true;
          break;
        }
      }

      self.postMessage({
        id: req.id,
        ok: true,
        type: 'sampleRange',
        result: {
          items,
          hasMore,
          elapsedMs: performance.now() - t0,
          blockedByGuardrail: false,
        },
      } satisfies WorkerResponse);
      return;
    }

    if (req.type === 'locate') {
      const check = checkPartitionGuardrail(req.spec);
      if (check.blocked) {
        self.postMessage({
          id: req.id,
          ok: true,
          type: 'locate',
          index: null,
          scanned: 0,
        } satisfies WorkerResponse);
        return;
      }
      const maxScan = req.maxScan ?? 5000;
      const cursor = getPartitionCursor(req.spec);
      let idx = 0;
      while (idx < maxScan) {
        advanceCursor(cursor, idx + 1);
        if (idx >= cursor.buffer.length) break;
        if (cursor.buffer[idx].id === req.targetId) {
          self.postMessage({
            id: req.id,
            ok: true,
            type: 'locate',
            index: idx,
            scanned: idx + 1,
          } satisfies WorkerResponse);
          return;
        }
        idx++;
      }
      self.postMessage({
        id: req.id,
        ok: true,
        type: 'locate',
        index: null,
        scanned: idx,
      } satisfies WorkerResponse);
      return;
    }

    if (req.type === 'autoProve') {
      const result = autoProveIsomorphism(
        req.source,
        req.target,
        req.phi,
        req.psi,
        req.options
      );
      self.postMessage({
        id: req.id,
        ok: true,
        type: 'autoProve',
        result,
      } satisfies WorkerResponse);
      return;
    }
  } catch (err) {
    self.postMessage({
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    } satisfies WorkerResponse);
  }
};
