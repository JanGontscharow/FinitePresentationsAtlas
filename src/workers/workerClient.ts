import {
  autoProveIsomorphism,
  autoProveRawIsomorphism,
} from '../math/isomorphism/autoProver';
import {
  buildStandardPresentation,
  decodeStandardId,
} from '../math/representation/standardId';
import type {
  AtlasMathEngine,
  EnumerateResult,
  GeneratorMap,
  InvariantRecord,
  IsomorphismWitnessBundle,
  PartitionSpec,
  RawPresentation,
  StandardizationResult,
  StandardPresentation,
  VerificationResult,
  VerifyOptions,
} from '../math/representation/contracts';
import {
  checkPartitionGuardrail,
  enumeratePartitionSlice,
  estimateCombinatorialUpperBound,
  generateGlobalEnumeration,
  generatePresentationsByTotalLength,
  generatePresentationsOrderly,
  generatePresentationsOrderlyByPartition,
  getFeasiblePartitionsForLengthRank,
  getValidRanksForLength,
  isPartitionKnownEmpty,
  parseMultiplicities,
} from '../math/enumeration/enumerate';
import {
  computeAbelianization,
  computeDecidableInvariants,
} from '../math/invariants/invariants';
import { standardizePresentation } from '../math/enumeration/standardize';
import {
  verifyIsomorphismCertificate,
  verifyRawIsomorphismCertificate,
} from '../math/isomorphism/verifyCertificate';
import type {
  BrowseFilterSpec,
  FilteredChunkResult,
  RangeSampleResult,
  SampleRangeScope,
  WorkerRequest,
  WorkerResponse,
} from './math.worker';

export type {
  BrowseFilterMode,
  BrowseFilterSpec,
  FilteredChunkResult,
  RangeSampleResult,
  SampleRangeScope,
} from './math.worker';

interface PrecomputedBucketManifest {
  buckets: Record<string, { file: string; count: number }>;
}

let manifestPromise: Promise<PrecomputedBucketManifest | null> | null = null;
const precomputedCache = new Map<string, string[]>();
const bucketCountCache = new Map<string, number>();

export interface WorkerProgressEvent {
  scannedCount: number;
  matchedCount: number;
  elapsedMs: number;
}

export interface GlobalBucketOffsetResult {
  /** Exact 0-based global enumeration offset, or null if prior buckets exceed fast-counting limits. */
  globalOffset: number | null;
  reason?: string;
}

function bucketKey(spec: PartitionSpec): string {
  const parts = parseMultiplicities(spec.partition)
    .flatMap(([len, count]) => Array<number>(count).fill(len));
  return `r${spec.maxgen}_p${parts.length === 0 ? '0' : parts.join('-')}`;
}

function getBaseUrl(): string {
  try {
    const metaEnv = (import.meta as unknown as { env?: { BASE_URL?: string } }).env;
    return metaEnv?.BASE_URL ?? '/';
  } catch {
    return '/';
  }
}

async function loadManifest(): Promise<PrecomputedBucketManifest | null> {
  if (typeof fetch !== 'function') return null;
  if (!manifestPromise) {
    manifestPromise = fetch(`${getBaseUrl()}data/precomputed/manifest.json`)
      .then((r) => (r.ok ? (r.json() as Promise<PrecomputedBucketManifest>) : null))
      .catch(() => null);
  }
  return manifestPromise;
}

export async function tryLoadPrecomputedBucket(
  spec: PartitionSpec
): Promise<string[] | null> {
  const key = bucketKey(spec);
  if (precomputedCache.has(key)) {
    return precomputedCache.get(key)!;
  }
  const manifest = await loadManifest();
  const entry = manifest?.buckets?.[key];
  if (!entry) return null;
  try {
    const res = await fetch(`${getBaseUrl()}data/precomputed/${entry.file}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { ids: string[] };
    precomputedCache.set(key, data.ids);
    return data.ids;
  } catch {
    return null;
  }
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown
  ? Omit<T, K>
  : never;
type WorkerRequestPayload = DistributiveOmit<WorkerRequest, 'id'>;

class MathWorkerClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<
    number,
    {
      resolve: (res: WorkerResponse) => void;
      reject: (err: Error) => void;
      onProgress?: (ev: WorkerProgressEvent) => void;
    }
  >();

  private ensureWorker(): Worker | null {
    if (typeof Worker === 'undefined') return null;
    if (!this.worker) {
      this.worker = new Worker(new URL('./math.worker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
        const msg = e.data;
        const p = this.pending.get(msg.id);
        if (!p) return;
        if (msg.ok && msg.type === 'progress') {
          p.onProgress?.({
            scannedCount: msg.scannedCount,
            matchedCount: msg.matchedCount,
            elapsedMs: msg.elapsedMs,
          });
          return;
        }
        this.pending.delete(msg.id);
        if (msg.ok) p.resolve(msg);
        else p.reject(new Error(msg.error));
      };
      this.worker.onerror = (e) => {
        const err = new Error(e.message || 'Math worker crashed');
        for (const [, p] of this.pending) p.reject(err);
        this.pending.clear();
        this.worker = null;
      };
    }
    return this.worker;
  }

  request(
    payload: WorkerRequestPayload,
    onProgress?: (ev: WorkerProgressEvent) => void
  ): Promise<WorkerResponse> {
    const w = this.ensureWorker();
    if (!w) {
      return Promise.reject(new Error('Web Workers unavailable'));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress });
      w.postMessage({ ...payload, id } as WorkerRequest);
    });
  }

  terminateAndReset(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    for (const [, p] of this.pending) {
      p.reject(new Error('Cancelled by user'));
    }
    this.pending.clear();
  }
}

const workerClient = new MathWorkerClient();

export function cancelActiveMathWorker(): void {
  workerClient.terminateAndReset();
}

function matchesFilterSync(
  cp: StandardPresentation,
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

/**
 * Computes the exact 0-based global enumeration offset of a starting bucket
 * `(totalLength, rank, partition)` by summing precomputed manifest counts
 * (and fast-counting small non-precomputed buckets within a strict budget).
 * Returns `globalOffset: null` for very deep jumps so Browse can fall back
 * cleanly to relative numbering without stalling.
 */
export async function computeGlobalBucketOffset(target: {
  totalLength: number;
  rank: number;
  partition: readonly number[];
}): Promise<GlobalBucketOffsetResult> {
  if (target.totalLength < 2) {
    return { globalOffset: 0 };
  }

  const targetKey = parseMultiplicities(target.partition)
    .flatMap(([len, count]) => Array<number>(count).fill(len))
    .join('-');

  const manifest = await loadManifest();
  let offset = 0;
  let dynamicallyCounted = 0;
  const MAX_DYNAMIC_COUNT_BUDGET = 12000;
  const MAX_UPPER_BOUND_FOR_DYNAMIC = 250000;

  for (let len = 2; len <= target.totalLength; len++) {
    const validRanks = getValidRanksForLength(len);
    for (const r of validRanks) {
      if (len === target.totalLength && r > target.rank) break;
      const parts = getFeasiblePartitionsForLengthRank(len, r);
      for (const part of parts) {
        const pKey = part.join('-');
        if (len === target.totalLength && r === target.rank && pKey === targetKey) {
          return { globalOffset: offset };
        }
        if (isPartitionKnownEmpty(r, part)) continue;

        const spec: PartitionSpec = { maxgen: r, partition: part };
        const bKey = bucketKey(spec);

        const manifestEntry = manifest?.buckets?.[bKey];
        if (manifestEntry) {
          offset += manifestEntry.count;
          continue;
        }

        const cached = bucketCountCache.get(bKey);
        if (cached !== undefined) {
          offset += cached;
          continue;
        }

        // Fast-count small un-manifested buckets (e.g. L=8, r=4) within strict budget
        if (len > 9) {
          return {
            globalOffset: null,
            reason: `Global index is not precomputed past Length 8 (jumped to Length ${target.totalLength}).`,
          };
        }
        const upper = estimateCombinatorialUpperBound(spec);
        const remainingBudget = MAX_DYNAMIC_COUNT_BUDGET - dynamicallyCounted;
        if (upper > MAX_UPPER_BOUND_FOR_DYNAMIC || remainingBudget <= 0) {
          return {
            globalOffset: null,
            reason: `Global index is not precomputed for earlier large buckets before Length ${target.totalLength}.`,
          };
        }

        let count: number | null = null;
        try {
          const resp = await workerClient.request({
            type: 'countBucket',
            spec,
            maxCount: remainingBudget,
          });
          if (resp.ok && resp.type === 'countBucket') {
            count = resp.count;
          }
        } catch {
          // Synchronous fallback when Workers are unavailable (e.g. unit tests)
          let c = 0;
          for (const _ of generatePresentationsOrderlyByPartition(part, r)) {
            c++;
            if (c > remainingBudget) {
              c = -1;
              break;
            }
          }
          count = c >= 0 ? c : null;
        }

        if (count === null) {
          return {
            globalOffset: null,
            reason: `Global index is not precomputed for earlier large buckets before Length ${target.totalLength}.`,
          };
        }
        bucketCountCache.set(bKey, count);
        dynamicallyCounted += count;
        offset += count;
      }
    }
  }

  return { globalOffset: offset };
}

/**
 * Streams a filtered chunk starting from `startIndex`, using precomputed static buckets
 * when available or the Web Worker cursor otherwise.
 */
export async function enumerateFilteredChunk(
  spec: PartitionSpec,
  startIndex: number,
  limit: number,
  filter: BrowseFilterSpec,
  maxScanPerChunk = 4000,
  onProgress?: (ev: WorkerProgressEvent) => void
): Promise<FilteredChunkResult> {
  const t0 = performance.now();
  const precomputed = await tryLoadPrecomputedBucket(spec);
  if (precomputed) {
    const knownSet = filter.knownMatchIds ? new Set(filter.knownMatchIds) : null;
    const items: FilteredChunkResult['items'] = [];
    let idx = startIndex;
    let scanned = 0;
    while (idx < precomputed.length && items.length < limit && scanned < maxScanPerChunk) {
      const cp = decodeStandardId(precomputed[idx]);
      const m = matchesFilterSync(cp, filter, knownSet);
      if (m.pass) {
        items.push({ presentation: cp, index: idx, abelianization: m.abelianization });
      }
      idx++;
      scanned++;
    }
    return {
      items,
      nextCursorIndex: idx,
      scannedCount: scanned,
      hasMore: idx < precomputed.length,
      elapsedMs: performance.now() - t0,
      blockedByGuardrail: false,
    };
  }

  try {
    const resp = await workerClient.request(
      {
        type: 'enumerateFiltered',
        spec,
        startIndex,
        limit,
        filter,
        maxScanPerChunk,
      },
      onProgress
    );
    if (resp.ok && resp.type === 'enumerateFiltered') {
      return resp.result;
    }
  } catch (err) {
    if (err instanceof Error && err.message === 'Cancelled by user') {
      throw err;
    }
    // Fallback synchronously only when Web Workers are unavailable
  }

  const check = checkPartitionGuardrail(spec);
  if (check.blocked) {
    return {
      items: [],
      nextCursorIndex: startIndex,
      scannedCount: 0,
      hasMore: false,
      elapsedMs: performance.now() - t0,
      blockedByGuardrail: true,
      guardrailReason: check.reason,
    };
  }

  const knownSet = filter.knownMatchIds ? new Set(filter.knownMatchIds) : null;
  const items: FilteredChunkResult['items'] = [];
  let idx = 0;
  let scanned = 0;
  let hasMore = false;
  for (const comp of generatePresentationsOrderlyByPartition(spec.partition, spec.maxgen)) {
    if (idx < startIndex) {
      idx++;
      continue;
    }
    if (items.length >= limit || scanned >= maxScanPerChunk) {
      hasMore = true;
      break;
    }
    const cp = buildStandardPresentation([comp]);
    const m = matchesFilterSync(cp, filter, knownSet);
    if (m.pass) {
      items.push({ presentation: cp, index: idx, abelianization: m.abelianization });
    }
    idx++;
    scanned++;
  }

  return {
    items,
    nextCursorIndex: idx,
    scannedCount: scanned,
    hasMore,
    elapsedMs: performance.now() - t0,
    blockedByGuardrail: false,
  };
}

/**
 * Fetches either the first N presentations (`startIndex = 0`) or an explicit range
 * `[startIndex, startIndex + count)` for statistical analysis across:
 * - global enumeration (L -> r -> partition)
 * - a single total length L (all feasible ranks)
 * - total length L + rank r (all feasible partitions)
 * - a single (L, r, partition)
 */
export async function samplePresentationRange(params: {
  scope?: SampleRangeScope;
  maxgen?: number;
  partition?: number[];
  totalLength?: number;
  startIndex: number;
  count: number;
}): Promise<RangeSampleResult> {
  const t0 = performance.now();
  const scope: SampleRangeScope =
    params.scope ?? (params.partition ? 'partition' : 'rankAndLength');

  if (scope === 'partition' && params.partition && params.maxgen) {
    const precomputed = await tryLoadPrecomputedBucket({
      maxgen: params.maxgen,
      partition: params.partition,
    });
    if (precomputed) {
      const slice = precomputed
        .slice(params.startIndex, params.startIndex + params.count)
        .map(decodeStandardId);
      return {
        items: slice,
        hasMore: params.startIndex + params.count < precomputed.length,
        elapsedMs: performance.now() - t0,
        blockedByGuardrail: false,
      };
    }
  }

  try {
    const resp = await workerClient.request({
      type: 'sampleRange',
      ...params,
      scope,
    });
    if (resp.ok && resp.type === 'sampleRange') {
      return resp.result;
    }
  } catch (err) {
    if (err instanceof Error && err.message === 'Cancelled by user') {
      throw err;
    }
    // Fallback synchronously
  }

  const gen =
    scope === 'global'
      ? generateGlobalEnumeration(2)
      : scope === 'totalLength'
        ? generatePresentationsByTotalLength(params.totalLength ?? 4)
        : scope === 'partition' && params.partition
          ? generatePresentationsOrderlyByPartition(params.partition, params.maxgen ?? 1)
          : generatePresentationsOrderly(params.totalLength ?? 4, params.maxgen ?? 1);

  const items: StandardPresentation[] = [];
  let idx = 0;
  let hasMore = false;
  for (const comp of gen) {
    if (idx < params.startIndex) {
      idx++;
      continue;
    }
    if (items.length < params.count) {
      items.push(buildStandardPresentation([comp]));
      idx++;
    } else {
      hasMore = true;
      break;
    }
  }
  return {
    items,
    hasMore,
    elapsedMs: performance.now() - t0,
    blockedByGuardrail: false,
  };
}

export async function locateInPartition(
  spec: PartitionSpec,
  targetId: string
): Promise<{ index: number | null; source: 'precomputed' | 'worker' | 'blocked' }> {
  const precomputed = await tryLoadPrecomputedBucket(spec);
  if (precomputed) {
    const idx = precomputed.indexOf(targetId);
    return { index: idx >= 0 ? idx : null, source: 'precomputed' };
  }
  const check = checkPartitionGuardrail(spec);
  if (check.blocked) return { index: null, source: 'blocked' };

  try {
    const resp = await workerClient.request({
      type: 'locate',
      spec,
      targetId,
      maxScan: 5000,
    });
    if (resp.ok && resp.type === 'locate') {
      return { index: resp.index, source: 'worker' };
    }
  } catch {
    // ignore
  }
  return { index: null, source: 'worker' };
}

export async function verifyRawIsomorphismWithWorker(
  source: RawPresentation,
  target: RawPresentation,
  phi: GeneratorMap,
  psi: GeneratorMap,
  witnesses?: IsomorphismWitnessBundle,
  options?: VerifyOptions
): Promise<VerificationResult> {
  if (witnesses) {
    return verifyRawIsomorphismCertificate(source, target, phi, psi, witnesses);
  }
  try {
    const resp = await workerClient.request({
      type: 'autoProveRaw',
      source,
      target,
      phi,
      psi,
      options,
    });
    if (resp.ok && resp.type === 'autoProveRaw') {
      return resp.result;
    }
  } catch (err) {
    if (err instanceof Error && err.message === 'Cancelled by user') {
      throw err;
    }
    // Fallback synchronously only when Web Workers are unavailable
  }
  return autoProveRawIsomorphism(source, target, phi, psi, options);
}

export const browserMathEngine: AtlasMathEngine = {
  standardize(presentation: RawPresentation): StandardizationResult {
    return standardizePresentation(presentation);
  },

  async enumerate(
    spec: PartitionSpec,
    offset: number,
    limit: number
  ): Promise<EnumerateResult> {
    const precomputed = await tryLoadPrecomputedBucket(spec);
    if (precomputed) {
      const slice = precomputed.slice(offset, offset + limit).map(decodeStandardId);
      return {
        items: slice,
        hasMore: offset + limit < precomputed.length,
        estimatedUpperBound: precomputed.length,
        blockedByGuardrail: false,
      };
    }

    const check = checkPartitionGuardrail(spec);
    if (check.blocked) {
      return {
        items: [],
        hasMore: false,
        estimatedUpperBound: check.estimatedUpperBound,
        blockedByGuardrail: true,
        guardrailReason: check.reason,
      };
    }

    try {
      const resp = await workerClient.request({
        type: 'enumerate',
        spec,
        offset,
        limit,
      });
      if (resp.ok && resp.type === 'enumerate') {
        return resp.result;
      }
    } catch {
      // Fallback
    }
    return enumeratePartitionSlice(spec, offset, limit);
  },

  async verifyIsomorphism(
    source: StandardPresentation,
    target: StandardPresentation,
    phi: GeneratorMap,
    psi: GeneratorMap,
    witnesses?: IsomorphismWitnessBundle,
    options?: VerifyOptions
  ): Promise<VerificationResult> {
    if (witnesses) {
      return verifyIsomorphismCertificate(source, target, phi, psi, witnesses);
    }
    try {
      const resp = await workerClient.request({
        type: 'autoProve',
        source,
        target,
        phi,
        psi,
        options,
      });
      if (resp.ok && resp.type === 'autoProve') {
        return resp.result;
      }
    } catch {
      // Fallback
    }
    return autoProveIsomorphism(source, target, phi, psi, options);
  },

  async computeInvariants(
    presentation: StandardPresentation
  ): Promise<InvariantRecord[]> {
    return computeDecidableInvariants(presentation);
  },
};
