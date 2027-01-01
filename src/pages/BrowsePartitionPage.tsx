import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PartitionPictogram,
  formatPartitionTuple,
} from '../components/PartitionPictogram';
import { lookupGroupCatalog, type GroupCatalogEntry } from '../data/groupCatalog';
import {
  getFeasiblePartitionsForLengthRank,
  getNextFeasibleBucket,
  getSelectablePartitionsForLengthRank,
  getValidRanksForLength,
  isPartitionFeasible,
  isPartitionKnownEmpty,
  parseMultiplicities,
} from '../math/enumeration/enumerate';
import { intToSubscript } from '../math/representation/alphabet';
import type {
  InvariantRecord,
  StandardPresentation,
} from '../math/representation/contracts';
import {
  decodeStandardId,
  formatStandardPresentation,
} from '../math/representation/standardId';
import type { BrowseClassIndex, PropertyVerdict } from '../storage/graphStore';
import {
  comparePartitionsGlobal,
  compareStandardIdGlobalOrder,
  getFlatPartition,
} from '../storage/staticJsonStore';
import {
  buildClassHref,
  buildGroupHref,
  buildPropertyHref,
  navigateTo,
} from '../state/router';
import { useWorkbench } from '../state/workbenchContext';
import {
  compileBrowseFilter,
  matchesBrowseFilter,
  resolveJumpPresentationInput,
  type BrowseFilterSpec,
  type PropertyFilterClause,
} from '../workers/browseFilter';
import {
  cancelActiveMathWorker,
  enumerateFilteredChunk,
  locateInPartition,
  tryLoadPrecomputedBucket,
} from '../workers/workerClient';

const CHUNK_SIZE = 50;
const WORKER_SCAN_STEP = 500;
const MAX_SKIP_SCAN_BUDGET = 25000;
const JUMP_LENGTHS = [0, ...Array.from({ length: 19 }, (_, i) => i + 2)]; // 0, 2..20
const MAX_DRAWER_MEMBERS = 16;

type BrowseScope = 'reps' | 'all';
type PresForm = 'raw' | 'textbook';
type JumpMode = 'bucket' | 'presentation' | 'skip';
type SubsetCode =
  | 'true'
  | 'true_unknown'
  | 'false'
  | 'false_unknown'
  | 'unknown'
  | 'known';

interface PropertyOption {
  key: string;
  label: string;
  core: boolean;
}

const CORE_BOOL_PROPS: readonly PropertyOption[] = [
  { key: 'finite', label: 'Finite', core: true },
  { key: 'abelian', label: 'Abelian', core: true },
  { key: 'free', label: 'Free', core: true },
  { key: 'nilpotent', label: 'Nilpotent', core: true },
  { key: 'solvable', label: 'Solvable', core: true },
  { key: 'perfect', label: 'Perfect', core: true },
  { key: 'trivial', label: 'Trivial', core: true },
];

const EXTENDED_BOOL_PROPS: readonly PropertyOption[] = [
  { key: 'simple', label: 'Simple', core: false },
  { key: 'torsion_free', label: 'Torsion-free', core: false },
  { key: 'hyperbolic', label: 'Hyperbolic', core: false },
  { key: 'cat0', label: 'CAT(0)', core: false },
  { key: 'residually_finite', label: 'Residually finite', core: false },
  { key: 'amenable', label: 'Amenable', core: false },
  { key: 'linear', label: 'Linear', core: false },
  { key: 'hopfian', label: 'Hopfian', core: false },
  { key: 'has_finite_index_subgroup', label: 'Proper finite-index subgroup', core: false },
  { key: 'finite_exponent', label: 'Finite exponent', core: false },
];

const ALL_FILTER_PROPS: readonly PropertyOption[] = [
  ...CORE_BOOL_PROPS,
  ...EXTENDED_BOOL_PROPS,
];

const FILTER_PROP_BY_KEY = new Map<string, PropertyOption>(
  ALL_FILTER_PROPS.map((p) => [p.key, p])
);

interface SubsetOption {
  code: SubsetCode;
  label: string;
  allowed: PropertyVerdict[];
  dividerBefore?: boolean;
}

// Explicit-subset modes: singletons on top of each separated group (no menu hints)
const SUBSET_OPTIONS: readonly SubsetOption[] = [
  { code: 'true', label: 'True', allowed: ['ProvenTrue'] },
  {
    code: 'true_unknown',
    label: 'True, Unknown',
    allowed: ['ProvenTrue', 'Unknown'],
  },
  {
    code: 'false',
    label: 'False',
    allowed: ['ProvenFalse'],
    dividerBefore: true,
  },
  {
    code: 'false_unknown',
    label: 'False, Unknown',
    allowed: ['ProvenFalse', 'Unknown'],
  },
  {
    code: 'unknown',
    label: 'Unknown',
    allowed: ['Unknown'],
    dividerBefore: true,
  },
  {
    code: 'known',
    label: 'True, False',
    allowed: ['ProvenTrue', 'ProvenFalse'],
  },
];

const SUBSET_BY_CODE = new Map<SubsetCode, SubsetOption>(
  SUBSET_OPTIONS.map((o) => [o.code, o])
);

interface ColumnDef {
  key: string;
  label: string;
  kind: 'bool' | 'value' | 'meta';
}

const BOOL_COLUMNS: readonly ColumnDef[] = CORE_BOOL_PROPS.map((p) => ({
  key: p.key,
  label: p.label,
  kind: 'bool',
}));

const EXTRA_COLUMNS: readonly ColumnDef[] = [
  { key: 'abelianization', label: 'G/[G,G]', kind: 'value' },
  { key: 'order', label: '|G|', kind: 'value' },
  { key: 'id', label: 'ID', kind: 'meta' },
];

const INVARIANT_COLUMNS: readonly ColumnDef[] = [
  ...BOOL_COLUMNS,
  { key: 'abelianization', label: 'G/[G,G]', kind: 'value' },
  { key: 'order', label: '|G|', kind: 'value' },
];

interface ConcreteBucket {
  length: number;
  rank: number;
  partition: number[];
}

interface JumpTarget {
  /** Concrete starting bucket (L >= 2), or null when anchored at the beginning (L = 0). */
  bucket: ConcreteBucket | null;
  /** Optional starting offset within `bucket` (used when locating a specific presentation). */
  initialBucketOffset: number;
  /** Number of matching presentations/classes to skip forward from the anchor. */
  skipCount: number;
  /** Highlighted presentation ID (from presentation/ID jump or ?locate= route param). */
  locateTargetId: string | null;
}

interface JumpNotice {
  kind: 'info' | 'error';
  text: string;
  entryLinkId?: string;
  switchToAllId?: string;
}

interface BrowseRow {
  rowKey: string;
  displayNumber: number;
  isRelativeNumber: boolean;
  presentation: StandardPresentation;
  /** Canonical class representative ID (used for alias, textbook form, members, invariants). */
  repId: string;
  catalog: GroupCatalogEntry | null;
  memberIds: readonly string[];
}

interface StreamCursor {
  extraIndex: number;
  totalLength: number;
  rank: number;
  partition: number[];
  offsetInBucket: number;
  /** Count of unfiltered presentations/classes seen so far in this stream. */
  unfilteredSeen: number;
  isRelativeNumber: boolean;
  exhausted: boolean;
}

interface StreamProgress {
  phase: 'skip' | 'scan';
  rank: number;
  partition: number[];
  scanned: number;
  matched: number;
  skipDone?: number;
  skipTotal?: number;
  elapsedMs: number;
}

export interface BrowsePartitionPageProps {
  maxgen?: number;
  partition?: number[];
  locateId?: string;
}

function formatPartitionKey(parts: readonly number[]): string {
  return parts.length === 0 ? '∅' : parts.join('+');
}

function parsePartitionKey(key: string): number[] {
  if (!key || key === '∅') return [];
  return key
    .split('+')
    .map((x) => Number.parseInt(x, 10))
    .filter((x) => Number.isFinite(x) && x > 0);
}

function compareBucketTuple(
  a: { totalLength: number; rank: number; partition: readonly number[] },
  b: { totalLength: number; rank: number; partition: readonly number[] }
): number {
  if (a.totalLength !== b.totalLength) return a.totalLength - b.totalLength;
  if (a.rank !== b.rank) return a.rank - b.rank;
  return comparePartitionsGlobal(a.partition, b.partition);
}

function extractOrderDisplay(finiteRec: InvariantRecord | undefined): string {
  if (!finiteRec || finiteRec.status === 'Unknown') return '?';
  if (finiteRec.status === 'ProvenFalse') return '∞';
  const raw = finiteRec.value?.trim() ?? '';
  const match = raw.match(/^\d+/);
  return match ? match[0] : raw || 'finite';
}

function extractFreeRankNote(freeRec: InvariantRecord | undefined): string | null {
  if (!freeRec || freeRec.status !== 'ProvenTrue' || !freeRec.value) return null;
  const m = freeRec.value.match(/Rank\s+(\d+)/i);
  if (!m) return null;
  const r = Number.parseInt(m[1], 10);
  if (!Number.isFinite(r)) return null;
  return `F${intToSubscript(r)}`;
}

function renderAliasNode(catalog: GroupCatalogEntry | null): React.ReactNode {
  if (!catalog) return null;
  if (catalog.aliasSubscript) {
    return (
      <>
        {catalog.aliasSubscript.base}
        <sub>{catalog.aliasSubscript.sub}</sub>
        {catalog.aliasSubscript.suffix ?? ''}
      </>
    );
  }
  return catalog.alias;
}

function renderVerdictBadge(
  propKey: string,
  byProp: ReadonlyMap<string, InvariantRecord>
): React.ReactNode {
  const rec = byProp.get(propKey);
  const status: PropertyVerdict = rec?.status ?? 'Unknown';
  if (status === 'ProvenTrue') {
    const freeNote = propKey === 'free' ? extractFreeRankNote(rec) : null;
    return (
      <span className="badge badge-true" title={rec?.value ?? 'ProvenTrue'}>
        {freeNote ? `True (${freeNote})` : 'True'}
      </span>
    );
  }
  if (status === 'ProvenFalse') {
    return (
      <span className="badge badge-false" title={rec?.value ?? 'ProvenFalse'}>
        False
      </span>
    );
  }
  return (
    <span className="badge badge-warn" title="Unknown (open)">
      Unknown
    </span>
  );
}

function renderTrackedCell(
  col: ColumnDef,
  byProp: ReadonlyMap<string, InvariantRecord>
): React.ReactNode {
  if (col.kind === 'bool') {
    return renderVerdictBadge(col.key, byProp);
  }
  if (col.key === 'abelianization') {
    const val = byProp.get('abelianization')?.value ?? '—';
    return <span className="browse-ab-text">{val}</span>;
  }
  if (col.key === 'order') {
    return (
      <span className="browse-ab-text">
        {extractOrderDisplay(byProp.get('finite'))}
      </span>
    );
  }
  return null;
}

function deriveInitialJumpTarget(
  maxgen: number | undefined,
  partition: readonly number[] | undefined,
  locateId: string | undefined
): JumpTarget {
  if (maxgen === undefined || partition === undefined) {
    return {
      bucket: null,
      initialBucketOffset: 0,
      skipCount: 0,
      locateTargetId: locateId ?? null,
    };
  }
  const normalized = parseMultiplicities(partition).flatMap(([len, count]) =>
    Array<number>(count).fill(len)
  );
  const rawLen = normalized.reduce((s, x) => s + x, 0);
  if (rawLen === 0) {
    return {
      bucket: null,
      initialBucketOffset: 0,
      skipCount: 0,
      locateTargetId: locateId ?? null,
    };
  }
  if (rawLen >= 2 && isPartitionFeasible(maxgen, normalized)) {
    return {
      bucket: { length: rawLen, rank: maxgen, partition: normalized },
      initialBucketOffset: 0,
      skipCount: 0,
      locateTargetId: locateId ?? null,
    };
  }
  const safeLen = Math.max(2, rawLen, 2 * maxgen);
  const validRanks = getValidRanksForLength(safeLen);
  const safeRank = validRanks.includes(maxgen)
    ? maxgen
    : validRanks[validRanks.length - 1] ?? 1;
  const parts = getSelectablePartitionsForLengthRank(safeLen, safeRank);
  return {
    bucket: {
      length: safeLen,
      rank: safeRank,
      partition: parts[0] ?? [safeLen],
    },
    initialBucketOffset: 0,
    skipCount: 0,
    locateTargetId: locateId ?? null,
  };
}

function resolveAnchorConnectedBucket(bucket: ConcreteBucket | null): {
  totalLength: number;
  rank: number;
  partition: number[];
} {
  if (!bucket) {
    return { totalLength: 2, rank: 1, partition: [2] };
  }
  if (isPartitionFeasible(bucket.rank, bucket.partition)) {
    return {
      totalLength: bucket.length,
      rank: bucket.rank,
      partition: bucket.partition,
    };
  }
  // Free-product anchor whose (L, r, partition) is not a feasible connected bucket:
  // find the first feasible connected bucket >= (L, r, partition) so drainExtrasUpTo
  // emits the free product immediately before it.
  const validRanks = getValidRanksForLength(bucket.length);
  for (const r of validRanks) {
    if (r < bucket.rank) continue;
    const parts = getFeasiblePartitionsForLengthRank(bucket.length, r);
    for (const p of parts) {
      if (
        r > bucket.rank ||
        comparePartitionsGlobal(p, bucket.partition) >= 0
      ) {
        return { totalLength: bucket.length, rank: r, partition: p };
      }
    }
  }
  const nextLen = bucket.length + 1;
  const nextRanks = getValidRanksForLength(nextLen);
  const r = nextRanks[0] ?? 1;
  const parts = getFeasiblePartitionsForLengthRank(nextLen, r);
  return { totalLength: nextLen, rank: r, partition: parts[0] ?? [nextLen] };
}

function extraPassesBucketAnchor(
  sp: StandardPresentation,
  part: readonly number[],
  bucket: ConcreteBucket | null
): boolean {
  if (!bucket) return true;
  return (
    compareBucketTuple(
      { totalLength: sp.totalLength, rank: sp.rank, partition: part },
      {
        totalLength: bucket.length,
        rank: bucket.rank,
        partition: bucket.partition,
      }
    ) >= 0
  );
}

function buildBrowseRow(
  cp: StandardPresentation,
  displayNumber: number,
  isRelativeNumber: boolean,
  scope: BrowseScope,
  browseIndex: BrowseClassIndex
): BrowseRow {
  const repId = browseIndex.repByMemberId.get(cp.id) ?? cp.id;
  const memberIds = browseIndex.membersByRepId.get(repId) ?? [cp.id];
  const catalog = lookupGroupCatalog(
    repId,
    (id) => browseIndex.repByMemberId.get(id) ?? id
  );
  return {
    rowKey: `${scope}:${cp.id}`,
    displayNumber,
    isRelativeNumber,
    presentation: cp,
    repId,
    catalog,
    memberIds,
  };
}

export function BrowsePartitionPage({
  maxgen,
  partition,
  locateId,
}: BrowsePartitionPageProps) {
  const { store, storeReady, wordStyle, graphVersion } = useWorkbench();

  const routeJumpKey = `${maxgen ?? ''}|${partition ? partition.join('-') : ''}`;

  // If arriving via ?locate=..., start in All Presentations so non-rep targets are visible
  const [scope, setScope] = useState<BrowseScope>(() =>
    locateId ? 'all' : 'reps'
  );
  const [includeFreeProducts, setIncludeFreeProducts] = useState(true);
  const [showAliases, setShowAliases] = useState(true);
  const [presForm, setPresForm] = useState<PresForm>('raw');

  // Filter state (Add-Filter Rows; completely decoupled from Columns)
  const [activeFilters, setActiveFilters] = useState<Record<string, SubsetCode>>({});
  const [filterOrder, setFilterOrder] = useState<string[]>([]);

  // Tracked columns (empty by default: zero unrequested invariants; ID is opt-in)
  const [tracked, setTracked] = useState<Set<string>>(() => new Set());

  // Jump-to state: concrete bucket + skip-ahead + locate presentation/ID
  const [jumpTarget, setJumpTarget] = useState<JumpTarget>(() =>
    deriveInitialJumpTarget(maxgen, partition, locateId)
  );
  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpMode, setJumpMode] = useState<JumpMode>('bucket');
  const [presQuery, setPresQuery] = useState('');
  const [skipInput, setSkipInput] = useState('100');
  const [jumpNotice, setJumpNotice] = useState<JumpNotice | null>(null);
  const [locating, setLocating] = useState(false);

  // Sync jump when route hash explicitly changes (e.g. clicking Browse nav link or HomePage Jump)
  useEffect(() => {
    const initial = deriveInitialJumpTarget(maxgen, partition, locateId);
    setJumpTarget(initial);
    setJumpNotice(null);
    if (locateId) setScope('all');

    if (locateId && initial.bucket) {
      let active = true;
      locateInPartition(
        { maxgen: initial.bucket.rank, partition: initial.bucket.partition },
        locateId
      ).then((loc) => {
        if (!active || loc.index === null) return;
        const offset = Math.max(0, loc.index - 2);
        if (offset > 0) {
          setJumpTarget((prev) =>
            prev.locateTargetId === locateId
              ? { ...prev, initialBucketOffset: offset }
              : prev
          );
        }
      });
      return () => {
        active = false;
      };
    }
    return undefined;
  }, [routeJumpKey, locateId]);

  // Single open menu / knowl popover state (eliminates native <select> bugs & overlapping menus)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());

  // Streaming rows state (true infinite scrolling with live auto-scan)
  const [rows, setRows] = useState<BrowseRow[]>([]);
  const [totalScanned, setTotalScanned] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [pausedByCancel, setPausedByCancel] = useState(false);
  const [lastBatchStopNote, setLastBatchStopNote] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [streamProgress, setStreamProgress] = useState<StreamProgress | null>(null);
  const [guardrailNotice, setGuardrailNotice] = useState<string | null>(null);

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const requestSeqRef = useRef(0);
  const cancelSignalRef = useRef<{ cancelled: boolean }>({ cancelled: false });
  const liveBatchStatsRef = useRef<{ scanned: number; matched: number }>({
    scanned: 0,
    matched: 0,
  });

  const browseIndex = useMemo(
    () => store.getBrowseClassIndex(),
    [store, storeReady, graphVersion]
  );

  // Close open dropdown or knowl popover on outside click or Escape
  useEffect(() => {
    if (!openMenuId) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('.browse-menu-wrap, .fp-control')) return;
      setOpenMenuId(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuId(null);
    };
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenuId]);

  const hasAnyFilter = filterOrder.length > 0;
  const hasAnyTracked = tracked.size > 0;
  const hasJump =
    jumpTarget.bucket !== null ||
    jumpTarget.skipCount > 0 ||
    jumpTarget.locateTargetId !== null;

  // Non-bucketed presentations (length 0: 0, 1; plus known free products if enabled)
  const extraCandidates = useMemo(() => {
    const ids: string[] = ['0', '1'];
    if (includeFreeProducts) {
      const fpIds =
        scope === 'reps'
          ? browseIndex.knownFreeProductRepIds
          : browseIndex.knownFreeProductIds;
      for (const id of fpIds) ids.push(id);
    }
    const sorted = Array.from(new Set(ids)).sort(compareStandardIdGlobalOrder);
    return sorted
      .map((id) => {
        const sp = decodeStandardId(id);
        const part = getFlatPartition(id);
        return { sp, part };
      })
      .filter(({ sp, part }) =>
        extraPassesBucketAnchor(sp, part, jumpTarget.bucket)
      );
  }, [scope, includeFreeProducts, browseIndex, jumpTarget.bucket]);

  // Build active worker filter specification
  const activeFilterSpec = useMemo<BrowseFilterSpec>(() => {
    const clauses: PropertyFilterClause[] = filterOrder.map((prop) => {
      const code = activeFilters[prop] ?? 'true';
      const opt = SUBSET_BY_CODE.get(code)!;
      return { property: prop, allowed: opt.allowed };
    });

    const skipIds: string[] = [];
    if (scope === 'reps') {
      if (includeFreeProducts) {
        for (const [memberId, repId] of browseIndex.repByMemberId.entries()) {
          if (memberId !== repId) skipIds.push(memberId);
        }
      } else {
        for (const [
          memberId,
          connRepId,
        ] of browseIndex.connectedRepByMemberId.entries()) {
          if (memberId !== connRepId) skipIds.push(memberId);
        }
      }
    }

    const knownVerdictsByProp =
      clauses.length > 0
        ? browseIndex.getKnownVerdictsForProperties(clauses.map((c) => c.property))
        : undefined;

    return {
      mode: 'property_subsets',
      propertyFilters: clauses,
      knownVerdictsByProp,
      skipIds,
    };
  }, [filterOrder, activeFilters, scope, includeFreeProducts, browseIndex]);

  const compiledFilter = useMemo(
    () => compileBrowseFilter(activeFilterSpec),
    [activeFilterSpec]
  );

  const cursorRef = useRef<StreamCursor>({
    extraIndex: 0,
    totalLength: 2,
    rank: 1,
    partition: [2],
    offsetInBucket: 0,
    unfilteredSeen: 0,
    isRelativeNumber: false,
    exhausted: false,
  });

  const loadNextBatch = useCallback(
    async (reset: boolean) => {
      if (!storeReady) return;
      const seq = ++requestSeqRef.current;
      cancelSignalRef.current.cancelled = true;
      const localSignal = { cancelled: false };
      cancelSignalRef.current = localSignal;

      setLoading(true);
      setPausedByCancel(false);
      setLastBatchStopNote(null);
      setGuardrailNotice(null);
      liveBatchStatsRef.current = { scanned: 0, matched: 0 };

      const t0 = performance.now();
      let cursor: StreamCursor;
      if (reset) {
        setRows([]);
        setTotalScanned(0);
        const startBucket = resolveAnchorConnectedBucket(jumpTarget.bucket);
        cursor = {
          extraIndex: 0,
          totalLength: startBucket.totalLength,
          rank: startBucket.rank,
          partition: startBucket.partition,
          offsetInBucket: jumpTarget.initialBucketOffset,
          unfilteredSeen: 0,
          isRelativeNumber:
            jumpTarget.bucket !== null || jumpTarget.initialBucketOffset > 0,
          exhausted: false,
        };
        cursorRef.current = cursor;
      } else {
        cursor = { ...cursorRef.current };
      }

      let collected = 0;
      let scannedInBatch = 0;

      const emitRowsLive = (newRows: BrowseRow[]) => {
        if (newRows.length === 0) return;
        setRows((prev) => [...prev, ...newRows]);
      };

      const advanceToNextBucket = (c: StreamCursor): StreamCursor => {
        const next = getNextFeasibleBucket({
          totalLength: c.totalLength,
          rank: c.rank,
          partition: c.partition,
        });
        if (!next) {
          return { ...c, exhausted: true };
        }
        return {
          ...c,
          totalLength: next.totalLength,
          rank: next.rank,
          partition: next.partition,
          offsetInBucket: 0,
          exhausted: false,
        };
      };

      const drainExtrasUpTo = (
        target: { totalLength: number; rank: number; partition: readonly number[] },
        inclusive: boolean,
        skipRemainingRef?: { value: number }
      ) => {
        const extraMatched: BrowseRow[] = [];
        let extraScanned = 0;
        while (cursor.extraIndex < extraCandidates.length) {
          if (skipRemainingRef) {
            if (skipRemainingRef.value <= 0) break;
          } else if (collected >= CHUNK_SIZE) {
            break;
          }
          const cand = extraCandidates[cursor.extraIndex];
          const cmp = compareBucketTuple(
            {
              totalLength: cand.sp.totalLength,
              rank: cand.sp.rank,
              partition: cand.part,
            },
            target
          );
          if (inclusive ? cmp > 0 : cmp >= 0) break;

          cursor.extraIndex++;
          const isSkippedMember = compiledFilter.skipSet?.has(cand.sp.id) ?? false;
          if (!isSkippedMember) {
            cursor.unfilteredSeen++;
          }
          scannedInBatch++;
          extraScanned++;
          const res = matchesBrowseFilter(cand.sp, compiledFilter);
          if (res.pass) {
            if (skipRemainingRef) {
              skipRemainingRef.value--;
            } else {
              extraMatched.push(
                buildBrowseRow(
                  cand.sp,
                  cursor.unfilteredSeen,
                  cursor.isRelativeNumber,
                  scope,
                  browseIndex
                )
              );
              collected++;
            }
          }
        }
        if (extraMatched.length > 0) {
          emitRowsLive(extraMatched);
        }
        if (extraScanned > 0) {
          setTotalScanned((prev) => prev + extraScanned);
          liveBatchStatsRef.current = { scanned: scannedInBatch, matched: collected };
        }
      };

      try {
        // Phase A: Skip forward by jumpTarget.skipCount matching items on reset
        if (reset && jumpTarget.skipCount > 0) {
          const skipRemaining = { value: jumpTarget.skipCount };
          let skipScanned = 0;

          while (
            !cursor.exhausted &&
            skipRemaining.value > 0 &&
            skipScanned < MAX_SKIP_SCAN_BUDGET
          ) {
            if (localSignal.cancelled || seq !== requestSeqRef.current) return;

            drainExtrasUpTo(
              {
                totalLength: cursor.totalLength,
                rank: cursor.rank,
                partition: cursor.partition,
              },
              cursor.offsetInBucket === 0,
              skipRemaining
            );
            if (skipRemaining.value <= 0) break;

            if (
              cursor.offsetInBucket === 0 &&
              cursor.partition.length > 0 &&
              isPartitionKnownEmpty(cursor.rank, cursor.partition)
            ) {
              cursor = advanceToNextBucket(cursor);
              cursorRef.current = cursor;
              continue;
            }

            // Fast path: unfiltered skip over precomputed bucket (instant!)
            if (!hasAnyFilter) {
              const precomputed = await tryLoadPrecomputedBucket({
                maxgen: cursor.rank,
                partition: cursor.partition,
              });
              if (seq !== requestSeqRef.current || localSignal.cancelled) return;
              if (precomputed) {
                const skipSet = compiledFilter.skipSet;
                if (!skipSet) {
                  const avail = precomputed.length - cursor.offsetInBucket;
                  if (skipRemaining.value >= avail) {
                    skipRemaining.value -= avail;
                    cursor.unfilteredSeen += avail;
                    cursor = advanceToNextBucket(cursor);
                    cursorRef.current = cursor;
                    continue;
                  }
                  cursor.offsetInBucket += skipRemaining.value;
                  cursor.unfilteredSeen += skipRemaining.value;
                  skipRemaining.value = 0;
                  cursorRef.current = cursor;
                  break;
                } else {
                  let i = cursor.offsetInBucket;
                  while (i < precomputed.length && skipRemaining.value > 0) {
                    if (!skipSet.has(precomputed[i])) {
                      cursor.unfilteredSeen++;
                      skipRemaining.value--;
                    }
                    i++;
                  }
                  if (skipRemaining.value === 0 && i < precomputed.length) {
                    cursor.offsetInBucket = i;
                    cursorRef.current = cursor;
                    break;
                  }
                  cursor = advanceToNextBucket(cursor);
                  cursorRef.current = cursor;
                  continue;
                }
              }
            }

            // General path: filtered or non-precomputed bucket skip via worker/chunk
            const activeRank = cursor.rank;
            const activePartition = cursor.partition;
            const skippedBefore = jumpTarget.skipCount - skipRemaining.value;
            setStreamProgress({
              phase: 'skip',
              rank: activeRank,
              partition: activePartition,
              scanned: skipScanned,
              matched: skippedBefore,
              skipDone: skippedBefore,
              skipTotal: jumpTarget.skipCount,
              elapsedMs: performance.now() - t0,
            });

            const budgetLeft = Math.max(1, MAX_SKIP_SCAN_BUDGET - skipScanned);
            const res = await enumerateFilteredChunk(
              { maxgen: cursor.rank, partition: cursor.partition },
              cursor.offsetInBucket,
              Math.min(skipRemaining.value, 500),
              activeFilterSpec,
              Math.min(budgetLeft, 4000),
              (ev) => {
                if (seq !== requestSeqRef.current) return;
                setStreamProgress({
                  phase: 'skip',
                  rank: activeRank,
                  partition: activePartition,
                  scanned: skipScanned + ev.scannedCount,
                  matched: skippedBefore + ev.matchedCount,
                  skipDone: skippedBefore + ev.matchedCount,
                  skipTotal: jumpTarget.skipCount,
                  elapsedMs: performance.now() - t0,
                });
              },
              localSignal
            );
            if (seq !== requestSeqRef.current || localSignal.cancelled) return;

            if (res.blockedByGuardrail) {
              setGuardrailNotice(
                res.guardrailReason ?? 'Interactive limit reached while skipping.'
              );
              cursor = { ...cursor, exhausted: true };
              cursorRef.current = cursor;
              break;
            }

            skipRemaining.value -= res.items.length;
            cursor.unfilteredSeen += res.nonSkippedCount;
            skipScanned += res.scannedCount;
            scannedInBatch += res.scannedCount;

            if (res.hasMore) {
              cursor = { ...cursor, offsetInBucket: res.nextCursorIndex };
              cursorRef.current = cursor;
            } else {
              cursor = advanceToNextBucket(cursor);
              cursorRef.current = cursor;
            }
          }

          if (skipRemaining.value > 0 && !cursor.exhausted) {
            const done = jumpTarget.skipCount - skipRemaining.value;
            setGuardrailNotice(
              `Skipped ${done.toLocaleString()} of ${jumpTarget.skipCount.toLocaleString()} (scan budget reached).`
            );
          }
        }

        // Phase B: Auto-scan continuously until CHUNK_SIZE rows collected, exhausted, or Cancel
        while (!cursor.exhausted && collected < CHUNK_SIZE) {
          if (localSignal.cancelled || seq !== requestSeqRef.current) return;

          drainExtrasUpTo(
            {
              totalLength: cursor.totalLength,
              rank: cursor.rank,
              partition: cursor.partition,
            },
            cursor.offsetInBucket === 0
          );
          if (collected >= CHUNK_SIZE) break;

          if (
            cursor.offsetInBucket === 0 &&
            cursor.partition.length > 0 &&
            isPartitionKnownEmpty(cursor.rank, cursor.partition)
          ) {
            cursor = advanceToNextBucket(cursor);
            cursorRef.current = cursor;
            continue;
          }

          setStreamProgress({
            phase: 'scan',
            rank: cursor.rank,
            partition: cursor.partition,
            scanned: scannedInBatch,
            matched: collected,
            elapsedMs: performance.now() - t0,
          });

          const activeRank = cursor.rank;
          const activePartition = cursor.partition;
          const scannedBefore = scannedInBatch;
          const matchedBefore = collected;

          const res = await enumerateFilteredChunk(
            { maxgen: cursor.rank, partition: cursor.partition },
            cursor.offsetInBucket,
            CHUNK_SIZE - collected,
            activeFilterSpec,
            WORKER_SCAN_STEP,
            (ev) => {
              if (seq !== requestSeqRef.current || localSignal.cancelled) return;
              const liveScanned = scannedBefore + ev.scannedCount;
              const liveMatched = matchedBefore + ev.matchedCount;
              liveBatchStatsRef.current = {
                scanned: liveScanned,
                matched: liveMatched,
              };
              setStreamProgress({
                phase: 'scan',
                rank: activeRank,
                partition: activePartition,
                scanned: liveScanned,
                matched: liveMatched,
                elapsedMs: performance.now() - t0,
              });
            },
            localSignal
          );

          if (seq !== requestSeqRef.current || localSignal.cancelled) return;

          if (res.blockedByGuardrail) {
            setGuardrailNotice(res.guardrailReason ?? 'Interactive limit reached.');
            cursor = { ...cursor, exhausted: true };
            cursorRef.current = cursor;
            break;
          }

          const baseUnfiltered = cursor.unfilteredSeen;
          const chunkRows: BrowseRow[] = [];
          for (const item of res.items) {
            const relPos = baseUnfiltered + item.nonSkippedOffset + 1;
            chunkRows.push(
              buildBrowseRow(
                item.presentation,
                relPos,
                cursor.isRelativeNumber,
                scope,
                browseIndex
              )
            );
            collected++;
          }
          emitRowsLive(chunkRows);

          cursor.unfilteredSeen += res.nonSkippedCount;
          scannedInBatch += res.scannedCount;
          liveBatchStatsRef.current = {
            scanned: scannedInBatch,
            matched: collected,
          };
          setTotalScanned((prev) => prev + res.scannedCount);

          if (res.hasMore) {
            cursor = { ...cursor, offsetInBucket: res.nextCursorIndex };
            cursorRef.current = cursor;
          } else {
            cursor = advanceToNextBucket(cursor);
            cursorRef.current = cursor;
          }
        }

        if (seq !== requestSeqRef.current || localSignal.cancelled) return;

        cursorRef.current = cursor;
        setHasMore(!cursor.exhausted);
        if (collected === 0 && scannedInBatch > 0) {
          const plural = scope === 'reps' ? 'classes' : 'presentations';
          setLastBatchStopNote(
            `Searched ${scannedInBatch.toLocaleString()} — no new ${plural} found.`
          );
        }
      } catch {
        // Cancelled by user or filter/scope change
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
          setStreamProgress(null);
        }
      }
    },
    [
      storeReady,
      jumpTarget,
      extraCandidates,
      compiledFilter,
      activeFilterSpec,
      scope,
      browseIndex,
      hasAnyFilter,
    ]
  );

  // Reset & stream first batch whenever scope, free-products, filters, jump, or store changes
  useEffect(() => {
    if (!storeReady) return;
    setRows([]);
    setTotalScanned(0);
    setHasMore(true);
    setPausedByCancel(false);
    setLastBatchStopNote(null);
    setExpandedKeys(new Set());
    void loadNextBatch(true);
    return () => {
      requestSeqRef.current++;
      cancelSignalRef.current.cancelled = true;
      cancelActiveMathWorker();
    };
  }, [storeReady, loadNextBatch]);

  // Infinite scroll via IntersectionObserver (paused only if user explicitly pressed Cancel)
  useEffect(() => {
    if (!hasMore || loading || pausedByCancel) return;
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void loadNextBatch(false);
        }
      },
      { rootMargin: '300px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasMore, loading, pausedByCancel, loadNextBatch]);

  // Concrete bucket picker choices (NO "Any": always valid concrete values)
  const bucketPickerState = useMemo(() => {
    const length = jumpTarget.bucket?.length ?? 0;
    const validRanks = length === 0 ? [0] : getValidRanksForLength(length);
    const rank =
      length === 0
        ? 0
        : jumpTarget.bucket && validRanks.includes(jumpTarget.bucket.rank)
          ? jumpTarget.bucket.rank
          : validRanks[0] ?? 1;
    const rawParts =
      length === 0 ? [] : getSelectablePartitionsForLengthRank(length, rank);
    const partKeys = rawParts.map((p) => formatPartitionKey(p));
    const currentPartKey =
      length === 0
        ? '∅'
        : jumpTarget.bucket
          ? formatPartitionKey(jumpTarget.bucket.partition)
          : partKeys[0] ?? String(length);
    if (length > 0 && !partKeys.includes(currentPartKey)) {
      partKeys.push(currentPartKey);
    }
    const lengths = JUMP_LENGTHS.includes(length)
      ? JUMP_LENGTHS
      : [...JUMP_LENGTHS, length].sort((a, b) => a - b);

    return {
      length,
      rank,
      partitionKey: currentPartKey,
      lengths,
      ranks: validRanks,
      partitions: partKeys,
    };
  }, [jumpTarget.bucket]);

  const formatJumpSummary = () => {
    const parts: string[] = [];
    if (jumpTarget.locateTargetId) {
      parts.push(jumpTarget.locateTargetId);
    } else if (jumpTarget.bucket) {
      parts.push(
        `L ${jumpTarget.bucket.length} · r ${jumpTarget.bucket.rank} · (${formatPartitionKey(
          jumpTarget.bucket.partition
        )})`
      );
    }
    if (jumpTarget.skipCount > 0) {
      parts.push(`+${jumpTarget.skipCount.toLocaleString()}`);
    }
    return parts.join(' ');
  };

  // --- Control Handlers ---
  const handleAddFilter = (propKey: string) => {
    setActiveFilters((prev) => ({ ...prev, [propKey]: 'true' }));
    setFilterOrder((prev) => (prev.includes(propKey) ? prev : [...prev, propKey]));
    setOpenMenuId(`prop:${propKey}`);
  };

  const handlePickFilterCode = (propKey: string, code: SubsetCode) => {
    setActiveFilters((prev) => ({ ...prev, [propKey]: code }));
    setOpenMenuId(null);
  };

  const handleRemoveFilter = (propKey: string) => {
    setActiveFilters((prev) => {
      const next = { ...prev };
      delete next[propKey];
      return next;
    });
    setFilterOrder((prev) => prev.filter((k) => k !== propKey));
    setOpenMenuId(null);
  };

  const handleClearFilters = () => {
    setActiveFilters({});
    setFilterOrder([]);
    setOpenMenuId(null);
  };

  const handleToggleColumn = (key: string, checked: boolean) => {
    setTracked((prev) => {
      const next = new Set(prev);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const handleClearColumns = () => {
    setTracked(new Set());
  };

  // Concrete bucket jump (never "Any")
  const handleConcreteBucketPick = (
    field: 'length' | 'rank' | 'partitionKey',
    raw: string
  ) => {
    setOpenMenuId(null);
    setJumpNotice(null);

    if (field === 'length') {
      const nextLen = Number.parseInt(raw, 10);
      if (nextLen === 0) {
        setJumpTarget({
          bucket: null,
          initialBucketOffset: 0,
          skipCount: 0,
          locateTargetId: null,
        });
        return;
      }
      const nextRanks = getValidRanksForLength(nextLen);
      const nextRank = nextRanks.includes(bucketPickerState.rank)
        ? bucketPickerState.rank
        : nextRanks[0] ?? 1;
      const nextParts = getSelectablePartitionsForLengthRank(nextLen, nextRank);
      setJumpTarget({
        bucket: {
          length: nextLen,
          rank: nextRank,
          partition: nextParts[0] ?? [nextLen],
        },
        initialBucketOffset: 0,
        skipCount: 0,
        locateTargetId: null,
      });
      return;
    }

    if (field === 'rank') {
      const nextRank = Number.parseInt(raw, 10);
      const len = bucketPickerState.length;
      if (len === 0) return;
      const nextParts = getSelectablePartitionsForLengthRank(len, nextRank);
      setJumpTarget({
        bucket: {
          length: len,
          rank: nextRank,
          partition: nextParts[0] ?? [len],
        },
        initialBucketOffset: 0,
        skipCount: 0,
        locateTargetId: null,
      });
      return;
    }

    // partitionKey
    const len = bucketPickerState.length;
    if (len === 0) return;
    const nextPart = parsePartitionKey(raw);
    setJumpTarget({
      bucket: {
        length: len,
        rank: bucketPickerState.rank,
        partition: nextPart,
      },
      initialBucketOffset: 0,
      skipCount: 0,
      locateTargetId: null,
    });
  };

  // Jump to a specific presentation or standard ID
  const handleLocatePresentation = async (
    rawInput: string,
    forceAllScope = false
  ) => {
    setOpenMenuId(null);
    setJumpNotice(null);

    let std: StandardPresentation;
    try {
      std = resolveJumpPresentationInput(rawInput);
    } catch (err) {
      setJumpNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
      return;
    }

    const effectiveScope: BrowseScope = forceAllScope ? 'all' : scope;
    if (forceAllScope && scope !== 'all') {
      setScope('all');
    }

    // Determine the visible target ID in the active scope & free-products setting
    let targetId = std.id;
    let infoNote: JumpNotice | null = null;

    if (effectiveScope === 'reps') {
      if (includeFreeProducts) {
        const repId = browseIndex.repByMemberId.get(std.id) ?? std.id;
        if (repId !== std.id) {
          const cat = lookupGroupCatalog(
            repId,
            (id) => browseIndex.repByMemberId.get(id) ?? id
          );
          infoNote = {
            kind: 'info',
            text: `${std.id} belongs to class ${
              cat ? `${cat.alias} (${repId})` : repId
            } — jumped to representative.`,
            switchToAllId: std.id,
          };
          targetId = repId;
        }
      } else {
        const connRep = browseIndex.connectedRepByMemberId.get(std.id);
        if (connRep && connRep !== std.id) {
          const repId = browseIndex.repByMemberId.get(std.id) ?? std.id;
          const cat = lookupGroupCatalog(
            repId,
            (id) => browseIndex.repByMemberId.get(id) ?? id
          );
          infoNote = {
            kind: 'info',
            text: `${std.id} maps to connected representative ${connRep}${
              cat ? ` (${cat.alias})` : ''
            }.`,
          };
          targetId = connRep;
        } else if (std.id.includes('~')) {
          // Check if the free-product class has a connected representative via its members
          const repId = browseIndex.repByMemberId.get(std.id) ?? std.id;
          const members = browseIndex.membersByRepId.get(repId) ?? [];
          const firstConnected = members.find((m) => !m.includes('~'));
          const fallback = firstConnected
            ? browseIndex.connectedRepByMemberId.get(firstConnected)
            : undefined;
          if (fallback) {
            const cat = lookupGroupCatalog(
              repId,
              (id) => browseIndex.repByMemberId.get(id) ?? id
            );
            infoNote = {
              kind: 'info',
              text: `Free products are hidden — jumped to connected representative ${fallback}${
                cat ? ` (${cat.alias})` : ''
              }.`,
            };
            targetId = fallback;
          } else {
            setJumpNotice({
              kind: 'error',
              text: `${std.id} is a free product and "Include free products" is off.`,
              entryLinkId: std.id,
            });
            return;
          }
        }
      }
    } else if (std.id.includes('~') && !includeFreeProducts) {
      setJumpNotice({
        kind: 'error',
        text: `${std.id} is a free product and "Include free products" is off.`,
        entryLinkId: std.id,
      });
      return;
    }

    const targetSp = decodeStandardId(targetId);

    // Non-enumerated free product check: only free products in GraphStore appear in Browse
    if (targetId.includes('~')) {
      const knownFps =
        effectiveScope === 'reps'
          ? browseIndex.knownFreeProductRepIds
          : browseIndex.knownFreeProductIds;
      if (!knownFps.includes(targetId)) {
        setJumpNotice({
          kind: 'error',
          text: `${targetId} is a non-enumerated free product not in the Browse stream.`,
          entryLinkId: targetId,
        });
        return;
      }
      if (targetSp.totalLength === 0) {
        setJumpTarget({
          bucket: null,
          initialBucketOffset: 0,
          skipCount: 0,
          locateTargetId: targetId,
        });
      } else {
        setJumpTarget({
          bucket: {
            length: targetSp.totalLength,
            rank: targetSp.rank,
            partition: getFlatPartition(targetId),
          },
          initialBucketOffset: 0,
          skipCount: 0,
          locateTargetId: targetId,
        });
      }
      setJumpNotice(infoNote);
      return;
    }

    // Length 0 connected/trivial (0 or 1)
    if (targetSp.totalLength === 0) {
      setJumpTarget({
        bucket: null,
        initialBucketOffset: 0,
        skipCount: 0,
        locateTargetId: targetId,
      });
      setJumpNotice(infoNote);
      return;
    }

    // Connected presentation with L >= 2: locate exact offset inside its bucket
    const targetPart = getFlatPartition(targetId);
    setLocating(true);
    try {
      const loc = await locateInPartition(
        { maxgen: targetSp.rank, partition: targetPart },
        targetId
      );
      if (loc.index !== null) {
        setJumpTarget({
          bucket: {
            length: targetSp.totalLength,
            rank: targetSp.rank,
            partition: targetPart,
          },
          initialBucketOffset: Math.max(0, loc.index - 2),
          skipCount: 0,
          locateTargetId: targetId,
        });
        setJumpNotice(infoNote);
      } else {
        setJumpTarget({
          bucket: {
            length: targetSp.totalLength,
            rank: targetSp.rank,
            partition: targetPart,
          },
          initialBucketOffset: 0,
          skipCount: 0,
          locateTargetId: targetId,
        });
        setJumpNotice({
          kind: 'info',
          text:
            loc.source === 'blocked'
              ? `${targetId} exceeds the interactive browse limit.`
              : `Jumped to bucket (L ${targetSp.totalLength}, r ${targetSp.rank}, ${formatPartitionKey(
                  targetPart
                )}) — ${targetId} lies beyond the first 5,000 items in this bucket.`,
          entryLinkId: targetId,
        });
      }
    } finally {
      setLocating(false);
    }
  };

  // Skip the next X presentations/classes forward from the current jump position
  const handleSkipAhead = () => {
    const parsed = Number.parseInt(skipInput.trim(), 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      setJumpNotice({
        kind: 'error',
        text: 'Enter a positive integer to skip forward.',
      });
      return;
    }
    setOpenMenuId(null);
    setJumpNotice(null);
    setJumpTarget((prev) => ({
      ...prev,
      skipCount: prev.skipCount + parsed,
      locateTargetId: null,
    }));
  };

  const handleResetJump = () => {
    setJumpTarget({
      bucket: null,
      initialBucketOffset: 0,
      skipCount: 0,
      locateTargetId: null,
    });
    setJumpNotice(null);
    setOpenMenuId(null);
    if (maxgen !== undefined || partition !== undefined || locateId !== undefined) {
      navigateTo('#/browse');
    }
  };

  const handleCancelScan = () => {
    requestSeqRef.current++;
    cancelSignalRef.current.cancelled = true;
    cancelActiveMathWorker();
    const { scanned, matched } = liveBatchStatsRef.current;
    setLoading(false);
    setPausedByCancel(true);
    setStreamProgress(null);
    if (scanned > 0 && matched === 0) {
      const plural = scope === 'reps' ? 'classes' : 'presentations';
      setLastBatchStopNote(
        `Stopped — ${scanned.toLocaleString()} searched, no new ${plural} found.`
      );
    }
  };

  const toggleRowExpanded = (rowKey: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) next.delete(rowKey);
      else next.add(rowKey);
      return next;
    });
  };

  // --- Computed Display Helpers ---
  const showIdCol = tracked.has('id');
  const trackedInvCols = useMemo(
    () => INVARIANT_COLUMNS.filter((c) => tracked.has(c.key)),
    [tracked]
  );

  // Lazily look up invariants ONLY for rows that need them (tracked column or expanded drawer)
  const rowInvariantMapCache = useMemo(() => {
    const cache = new Map<string, Map<string, InvariantRecord>>();
    if (trackedInvCols.length === 0 && expandedKeys.size === 0) return cache;
    for (const row of rows) {
      if (trackedInvCols.length === 0 && !expandedKeys.has(row.rowKey)) continue;
      if (cache.has(row.repId)) continue;
      const recs = browseIndex.getInvariantsSync(row.repId);
      const map = new Map<string, InvariantRecord>();
      for (const r of recs) map.set(r.property, r);
      cache.set(row.repId, map);
    }
    return cache;
  }, [rows, trackedInvCols.length, expandedKeys, browseIndex]);

  const unusedCoreProps = CORE_BOOL_PROPS.filter((p) => !filterOrder.includes(p.key));
  const unusedExtendedProps = EXTENDED_BOOL_PROPS.filter(
    (p) => !filterOrder.includes(p.key)
  );
  const hasUnusedProps =
    unusedCoreProps.length > 0 || unusedExtendedProps.length > 0;

  const showTrivialWarning =
    scope === 'reps' && filterOrder.includes('trivial');

  const unitLabel =
    scope === 'reps'
      ? rows.length === 1
        ? 'class'
        : 'classes'
      : rows.length === 1
        ? 'presentation'
        : 'presentations';

  const jumpToggleLabel = jumpOpen
    ? 'Jump to… ▾'
    : hasJump
      ? `Jump: ${formatJumpSummary()} ▸`
      : 'Jump to… ▸';

  const totalColSpan =
    2 + (showIdCol ? 1 : 0) + (showAliases ? 1 : 0) + trackedInvCols.length;

  const fpKnowlOpen = openMenuId === 'knowl:fp';

  const renderConcreteDropdown = (
    field: 'length' | 'rank' | 'partitionKey',
    label: string,
    currentVal: string | number,
    options: readonly (string | number)[],
    disabled = false
  ) => {
    const menuId = `jump:${field}`;
    const isOpen = openMenuId === menuId && !disabled;
    const isPartition = field === 'partitionKey';

    return (
      <div className="jump-field">
        <span>{label}</span>
        <div className="browse-menu-wrap">
          <button
            type="button"
            disabled={disabled}
            className={`browse-menu-trigger browse-menu-trigger-sm ${
              isPartition ? 'browse-menu-trigger-part' : ''
            } ${jumpTarget.bucket !== null ? 'is-active' : ''} ${
              isOpen ? 'is-open' : ''
            }`}
            aria-haspopup="listbox"
            aria-expanded={isOpen}
            onClick={(e) => {
              e.stopPropagation();
              if (disabled) return;
              setOpenMenuId((prev) => (prev === menuId ? null : menuId));
            }}
          >
            {isPartition ? (
              <PartitionPictogram
                partition={parsePartitionKey(String(currentVal))}
                cellSize={6}
                gap={1.8}
              />
            ) : (
              <span>{String(currentVal)}</span>
            )}
            <span className="browse-menu-caret" aria-hidden="true">
              {isOpen ? '▴' : '▾'}
            </span>
          </button>
          {isOpen && (
            <div
              className="browse-menu-popover browse-menu-popover-sm"
              role="listbox"
              aria-label={`Jump to ${label}`}
            >
              {options.map((opt) => {
                const selected = String(currentVal) === String(opt);
                if (isPartition) {
                  const parts = parsePartitionKey(String(opt));
                  const tuple = formatPartitionTuple(parts);
                  return (
                    <button
                      key={String(opt)}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      title={`Partition ${tuple}`}
                      className={`browse-menu-opt browse-menu-opt-part ${
                        selected ? 'is-selected' : ''
                      }`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleConcreteBucketPick(field, String(opt));
                      }}
                    >
                      <PartitionPictogram partition={parts} cellSize={6} gap={1.8} />
                      <span className="browse-opt-part-tuple">{tuple}</span>
                    </button>
                  );
                }
                return (
                  <button
                    key={String(opt)}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={`browse-menu-opt browse-menu-opt-mono ${
                      selected ? 'is-selected' : ''
                    }`}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleConcreteBucketPick(field, String(opt));
                    }}
                  >
                    {String(opt)}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="browse-page">
      {/* Top Panel: Toolbar + Filter */}
      <section className="card browse-top-panel" aria-label="Browse controls">
        <div className="browse-toolbar-top">
          <h1 className="browse-page-title">Browse</h1>
          <div className="browse-toolbar-controls">
            <div className="scope-pills" role="group" aria-label="Browse scope">
              <button
                type="button"
                className={`scope-pill ${scope === 'reps' ? 'active' : ''}`}
                onClick={() => {
                  if (scope === 'reps') return;
                  setScope('reps');
                  setOpenMenuId(null);
                  setJumpNotice(null);
                }}
              >
                Class Representatives
              </button>
              <button
                type="button"
                className={`scope-pill ${scope === 'all' ? 'active' : ''}`}
                onClick={() => {
                  if (scope === 'all') return;
                  setScope('all');
                  setOpenMenuId(null);
                  setJumpNotice(null);
                }}
              >
                All Presentations
              </button>
            </div>

            <div className={`fp-control ${includeFreeProducts ? 'active' : ''}`}>
              <button
                type="button"
                className="fp-toggle-main"
                aria-pressed={includeFreeProducts}
                onClick={() => {
                  setIncludeFreeProducts((v) => !v);
                  setOpenMenuId(null);
                  setJumpNotice(null);
                }}
              >
                Include free products
              </button>
              <button
                type="button"
                className={`knowl-btn ${fpKnowlOpen ? 'is-open' : ''}`}
                aria-expanded={fpKnowlOpen}
                aria-label="Explain Include free products"
                title="What does this toggle do?"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenMenuId((prev) => (prev === 'knowl:fp' ? null : 'knowl:fp'));
                }}
              >
                ?
              </button>
              {fpKnowlOpen && (
                <div
                  className="knowl-popover"
                  role="dialog"
                  aria-label="About non-enumerated free products"
                >
                  <p>
                    Standard enumeration generates only <strong>connected</strong>{' '}
                    presentations.
                  </p>
                  <p>
                    When on, non-enumerated free products (such as F₂, D<sub>∞</sub>,
                    and PSL₂(ℤ)) are included. When off, only connected presentations
                    are shown, and free-product classes fall back to their shortest
                    connected representative.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Filter Section */}
        <div className="browse-filter-section">
          <div className="browse-section-header">
            <span className="browse-eyebrow">Filter</span>
            {hasAnyFilter && (
              <button
                type="button"
                className="browse-link-btn browse-link-btn-muted"
                onClick={handleClearFilters}
              >
                Clear
              </button>
            )}
          </div>

          <div className="builder-wrap">
            {filterOrder.length > 0 && (
              <div className="builder-rows">
                {filterOrder.map((propKey) => {
                  const prop = FILTER_PROP_BY_KEY.get(propKey);
                  if (!prop) return null;
                  const code = activeFilters[propKey] ?? 'true';
                  const currentOpt = SUBSET_BY_CODE.get(code)!;
                  const menuId = `prop:${propKey}`;
                  const isOpen = openMenuId === menuId;

                  return (
                    <div key={propKey} className="builder-row">
                      <span className="builder-prop">{prop.label}</span>
                      <div className="browse-menu-wrap">
                        <button
                          type="button"
                          className={`browse-menu-trigger is-active ${
                            isOpen ? 'is-open' : ''
                          }`}
                          aria-haspopup="listbox"
                          aria-expanded={isOpen}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuId((prev) => (prev === menuId ? null : menuId));
                          }}
                        >
                          <span>{currentOpt.label}</span>
                          <span className="browse-menu-caret" aria-hidden="true">
                            {isOpen ? '▴' : '▾'}
                          </span>
                        </button>
                        {isOpen && (
                          <div
                            className="browse-menu-popover"
                            role="listbox"
                            aria-label={`${prop.label} filter options`}
                          >
                            {SUBSET_OPTIONS.map((opt, idx) => (
                              <React.Fragment key={opt.code}>
                                {idx > 0 && opt.dividerBefore && (
                                  <div className="browse-menu-divider" />
                                )}
                                <button
                                  type="button"
                                  role="option"
                                  aria-selected={opt.code === code}
                                  className={`browse-menu-opt ${
                                    opt.code === code ? 'is-selected' : ''
                                  }`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handlePickFilterCode(propKey, opt.code);
                                  }}
                                >
                                  {opt.label}
                                </button>
                              </React.Fragment>
                            ))}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        className="builder-remove"
                        title={`Remove ${prop.label} filter`}
                        aria-label={`Remove ${prop.label} filter`}
                        onClick={() => handleRemoveFilter(propKey)}
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="builder-add-bar">
              {hasUnusedProps ? (
                <div className="browse-menu-wrap">
                  <button
                    type="button"
                    className={`browse-menu-trigger browse-menu-trigger-add ${
                      openMenuId === 'add' ? 'is-open' : ''
                    }`}
                    aria-haspopup="listbox"
                    aria-expanded={openMenuId === 'add'}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenMenuId((prev) => (prev === 'add' ? null : 'add'));
                    }}
                  >
                    <span>+ Add property</span>
                    <span className="browse-menu-caret" aria-hidden="true">
                      {openMenuId === 'add' ? '▴' : '▾'}
                    </span>
                  </button>
                  {openMenuId === 'add' && (
                    <div
                      className="browse-menu-popover browse-menu-popover-scroll"
                      role="listbox"
                      aria-label="Add property filter"
                    >
                      {unusedCoreProps.map((p) => (
                        <button
                          key={p.key}
                          type="button"
                          role="option"
                          className="browse-menu-opt"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAddFilter(p.key);
                          }}
                        >
                          {p.label}
                        </button>
                      ))}
                      {unusedCoreProps.length > 0 && unusedExtendedProps.length > 0 && (
                        <div className="browse-menu-divider" />
                      )}
                      {unusedExtendedProps.map((p) => (
                        <button
                          key={p.key}
                          type="button"
                          role="option"
                          className="browse-menu-opt"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAddFilter(p.key);
                          }}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <span className="muted" style={{ fontSize: '0.8rem' }}>
                  All properties added
                </span>
              )}

              {filterOrder.length === 0 && (
                <span className="muted" style={{ fontSize: '0.82rem' }}>
                  No active filters
                </span>
              )}
            </div>
          </div>
        </div>

        {showTrivialWarning && (
          <div className="browse-inline-warning" role="note">
            Only one isomorphism class is trivial ({'{1}'}, ID <code>0</code>) in
            Class Representatives mode.
          </div>
        )}
      </section>

      {/* Table Panel: Columns bar + Subbar + Jump strip + Reference Table */}
      <section className="browse-table-panel" aria-label="Browse results">
        {/* Table-Attached Columns Bar */}
        <div className="table-columns-bar">
          <div className="columns-group">
            <span className="browse-eyebrow" style={{ marginRight: '0.15rem' }}>
              Columns
            </span>
            {BOOL_COLUMNS.map((c) => (
              <label key={c.key} className="browse-check-item">
                <input
                  type="checkbox"
                  checked={tracked.has(c.key)}
                  onChange={(e) => handleToggleColumn(c.key, e.target.checked)}
                />
                <span>{c.label}</span>
              </label>
            ))}
            <span className="columns-sep" aria-hidden="true" />
            {EXTRA_COLUMNS.map((c) => (
              <label key={c.key} className="browse-check-item">
                <input
                  type="checkbox"
                  checked={tracked.has(c.key)}
                  onChange={(e) => handleToggleColumn(c.key, e.target.checked)}
                />
                <span>{c.label}</span>
              </label>
            ))}
            {!showAliases && (
              <label className="browse-check-item">
                <input
                  type="checkbox"
                  checked={false}
                  onChange={(e) => setShowAliases(e.target.checked)}
                />
                <span>Alias</span>
              </label>
            )}
          </div>
          {hasAnyTracked && (
            <button
              type="button"
              className="browse-link-btn browse-link-btn-muted"
              onClick={handleClearColumns}
            >
              Clear
            </button>
          )}
        </div>

        {/* Quiet Subbar: Results count + Collapsible Jump to… */}
        <div className="table-subbar">
          <div>
            Showing <strong>{rows.length.toLocaleString()}</strong>
            {hasMore ? '+' : ''} {unitLabel}
            {hasAnyFilter && totalScanned > 0 && (
              <span> ({totalScanned.toLocaleString()} searched)</span>
            )}
          </div>
          <div className="subbar-right">
            {loading && (
              <>
                {streamProgress && (
                  <span className="muted">
                    {streamProgress.phase === 'skip'
                      ? `Skipping ${(streamProgress.skipDone ?? 0).toLocaleString()} / ${(
                          streamProgress.skipTotal ?? 0
                        ).toLocaleString()}`
                      : streamProgress.matched === 0 && streamProgress.scanned > 0
                        ? `${streamProgress.scanned.toLocaleString()} searched · 0 new`
                        : `${streamProgress.scanned.toLocaleString()} searched`}
                  </span>
                )}
                <button
                  type="button"
                  className="browse-link-btn browse-link-btn-danger"
                  onClick={handleCancelScan}
                >
                  Cancel
                </button>
              </>
            )}
            {hasJump && (
              <button
                type="button"
                className="browse-link-btn browse-link-btn-muted"
                onClick={handleResetJump}
              >
                Reset jump
              </button>
            )}
            <button
              type="button"
              className="browse-link-btn"
              aria-expanded={jumpOpen}
              onClick={() => {
                setJumpOpen((v) => !v);
                setOpenMenuId(null);
              }}
            >
              {jumpToggleLabel}
            </button>
          </div>
        </div>

        {/* Collapsible Jump-To Strip: Segmented Bucket | Presentation | Skip */}
        {jumpOpen && (
          <div className="jump-strip" aria-label="Jump to bucket, presentation, or skip forward">
            <div className="jump-bar">
              <div className="jump-mode-pills" role="tablist" aria-label="Jump method">
                <button
                  type="button"
                  role="tab"
                  aria-selected={jumpMode === 'bucket'}
                  className={`jump-mode-pill ${jumpMode === 'bucket' ? 'active' : ''}`}
                  onClick={() => {
                    setJumpMode('bucket');
                    setOpenMenuId(null);
                    setJumpNotice(null);
                  }}
                >
                  Bucket
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={jumpMode === 'presentation'}
                  className={`jump-mode-pill ${
                    jumpMode === 'presentation' ? 'active' : ''
                  }`}
                  onClick={() => {
                    setJumpMode('presentation');
                    setOpenMenuId(null);
                    setJumpNotice(null);
                  }}
                >
                  Presentation
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={jumpMode === 'skip'}
                  className={`jump-mode-pill ${jumpMode === 'skip' ? 'active' : ''}`}
                  onClick={() => {
                    setJumpMode('skip');
                    setOpenMenuId(null);
                    setJumpNotice(null);
                  }}
                >
                  Skip
                </button>
              </div>

              {jumpMode === 'bucket' && (
                <div className="jump-panel-controls">
                  {renderConcreteDropdown(
                    'length',
                    'Total length',
                    bucketPickerState.length,
                    bucketPickerState.lengths
                  )}
                  {renderConcreteDropdown(
                    'rank',
                    'Rank',
                    bucketPickerState.rank,
                    bucketPickerState.ranks,
                    bucketPickerState.length === 0
                  )}
                  {renderConcreteDropdown(
                    'partitionKey',
                    'Partition',
                    bucketPickerState.partitionKey,
                    bucketPickerState.partitions,
                    bucketPickerState.length === 0
                  )}
                </div>
              )}

              {jumpMode === 'presentation' && (
                <form
                  className="jump-inline-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleLocatePresentation(presQuery);
                  }}
                >
                  <input
                    id="browsePresJumpInput"
                    type="text"
                    className="jump-input jump-input-pres"
                    value={presQuery}
                    onChange={(e) => setPresQuery(e.target.value)}
                    placeholder="ID or presentation (e.g. 2_abaBAB or a, b | aba = bab)"
                    aria-label="Standard ID or presentation"
                    spellCheck={false}
                  />
                  <button
                    type="submit"
                    className="btn btn-sm jump-go-btn"
                    disabled={locating || presQuery.trim().length === 0}
                  >
                    {locating ? 'Locating…' : 'Go'}
                  </button>
                </form>
              )}

              {jumpMode === 'skip' && (
                <form
                  className="jump-inline-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSkipAhead();
                  }}
                >
                  <label className="jump-field" htmlFor="browseSkipInput">
                    <span>Skip next</span>
                    <input
                      id="browseSkipInput"
                      type="number"
                      min={1}
                      step={1}
                      className="jump-input jump-input-num"
                      value={skipInput}
                      onChange={(e) => setSkipInput(e.target.value)}
                    />
                    <span>{unitLabel}</span>
                  </label>
                  <button type="submit" className="btn btn-sm jump-go-btn">
                    Skip
                  </button>
                </form>
              )}
            </div>

            {jumpNotice && (
              <div
                className={`jump-notice ${
                  jumpNotice.kind === 'error' ? 'jump-notice-error' : ''
                }`}
                role={jumpNotice.kind === 'error' ? 'alert' : 'note'}
              >
                <span>{jumpNotice.text}</span>
                {jumpNotice.switchToAllId && (
                  <>
                    {' '}
                    <button
                      type="button"
                      className="browse-link-btn"
                      onClick={() =>
                        void handleLocatePresentation(jumpNotice.switchToAllId!, true)
                      }
                    >
                      Show in All Presentations
                    </button>
                  </>
                )}
                {jumpNotice.entryLinkId && (
                  <>
                    {' '}
                    <a href={buildGroupHref(jumpNotice.entryLinkId)}>
                      Open entry →
                    </a>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* Reference Table */}
        {!loading && rows.length === 0 ? (
          <div className="browse-empty-state">
            No matching {unitLabel} found
            {totalScanned > 0
              ? ` (${totalScanned.toLocaleString()} searched).`
              : hasMore
                ? ' yet — load more to continue scanning.'
                : '.'}
          </div>
        ) : (
          <div className="browse-table-scroll">
            <table className="ref-table">
              <thead>
                <tr>
                  <th className="col-num">#</th>
                  {showIdCol && <th className="col-id">ID</th>}
                  {showAliases && (
                    <th className="col-alias">
                      <button
                        type="button"
                        className="th-hide-btn"
                        title="Click to hide Alias column"
                        onClick={() => setShowAliases(false)}
                      >
                        <span>Alias</span>
                        <span className="th-hide-x" aria-hidden="true">
                          ×
                        </span>
                      </button>
                    </th>
                  )}
                  <th className="col-pres">
                    {scope === 'reps' ? (
                      <span className="th-pres-wrap">
                        <span>Presentation</span>
                        <button
                          type="button"
                          className={`pres-flip-btn ${
                            presForm === 'textbook' ? 'is-textbook' : ''
                          }`}
                          title="Click to switch between raw and textbook forms"
                          onClick={() =>
                            setPresForm((f) => (f === 'raw' ? 'textbook' : 'raw'))
                          }
                        >
                          {presForm === 'raw' ? 'Raw' : 'Textbook'}
                        </button>
                      </span>
                    ) : (
                      'Presentation'
                    )}
                  </th>
                  {trackedInvCols.map((c) => (
                    <th
                      key={c.key}
                      className={c.kind === 'bool' ? 'col-bool' : 'col-val'}
                    >
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const expanded = expandedKeys.has(row.rowKey);
                  const isLocated =
                    jumpTarget.locateTargetId === row.presentation.id;
                  const canonical = formatStandardPresentation(
                    row.presentation,
                    wordStyle
                  );
                  const displayPres =
                    scope === 'reps' &&
                    presForm === 'textbook' &&
                    row.catalog?.textbook
                      ? row.catalog.textbook
                      : canonical;
                  const byProp = rowInvariantMapCache.get(row.repId);

                  return (
                    <React.Fragment key={row.rowKey}>
                      <tr
                        className={`data-row ${expanded ? 'is-expanded' : ''} ${
                          isLocated ? 'is-located' : ''
                        }`}
                        aria-expanded={expanded}
                        onClick={() => toggleRowExpanded(row.rowKey)}
                      >
                        <td className="col-num math-id">
                          <span className="row-chevron" aria-hidden="true">
                            ▸
                          </span>
                          {row.isRelativeNumber
                            ? `+${row.displayNumber}`
                            : row.displayNumber}
                        </td>
                        {showIdCol && (
                          <td className="col-id math-id">{row.presentation.id}</td>
                        )}
                        {showAliases && (
                          <td className="col-alias browse-alias-text">
                            {renderAliasNode(row.catalog)}
                          </td>
                        )}
                        <td className="col-pres browse-math-pres">{displayPres}</td>
                        {trackedInvCols.map((c) => (
                          <td
                            key={c.key}
                            className={c.kind === 'bool' ? 'col-bool' : 'col-val'}
                          >
                            {byProp ? renderTrackedCell(c, byProp) : '—'}
                          </td>
                        ))}
                      </tr>

                      {expanded && (
                        <tr className="drawer-row">
                          <td colSpan={totalColSpan}>
                            <div
                              className="drawer-inner"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="drawer-grid">
                                <div>
                                  <div className="drawer-kv-label">
                                    Canonical form
                                  </div>
                                  <div className="browse-math-pres">
                                    <a href={buildGroupHref(row.presentation.id)}>
                                      {canonical}
                                    </a>
                                  </div>
                                  <div
                                    className="muted"
                                    style={{ fontSize: '0.78rem', marginTop: '0.16rem' }}
                                  >
                                    ID{' '}
                                    <a
                                      href={buildGroupHref(row.presentation.id)}
                                      className="math-id"
                                    >
                                      {row.presentation.id}
                                    </a>{' '}
                                    · rank {row.presentation.rank} · length{' '}
                                    {row.presentation.totalLength}
                                  </div>
                                </div>
                                <div>
                                  <div className="drawer-kv-label">Textbook form</div>
                                  <div className="browse-math-pres">
                                    {row.catalog?.textbook ? (
                                      row.catalog.textbook
                                    ) : (
                                      <span className="muted">Same as canonical</span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div>
                                <div className="drawer-kv-label">
                                  Merged presentations ({row.memberIds.length})
                                  {row.memberIds.length > 1 && (
                                    <>
                                      {' · '}
                                      <a
                                        href={buildClassHref(row.repId)}
                                        style={{
                                          textTransform: 'none',
                                          letterSpacing: 0,
                                          fontWeight: 550,
                                        }}
                                      >
                                        Class page →
                                      </a>
                                    </>
                                  )}
                                </div>
                                <div className="member-list-inline">
                                  {row.memberIds
                                    .slice(0, MAX_DRAWER_MEMBERS)
                                    .map((mid) => (
                                      <a
                                        key={mid}
                                        href={buildGroupHref(mid)}
                                        className={`member-item ${
                                          mid === row.presentation.id ? 'is-current' : ''
                                        }`}
                                      >
                                        {mid}
                                      </a>
                                    ))}
                                  {row.memberIds.length > MAX_DRAWER_MEMBERS && (
                                    <a
                                      href={buildClassHref(row.repId)}
                                      className="muted"
                                    >
                                      …and{' '}
                                      {row.memberIds.length - MAX_DRAWER_MEMBERS} more
                                    </a>
                                  )}
                                </div>
                              </div>

                              <details className="drawer-details">
                                <summary>Computed invariants</summary>
                                <table className="inv-mini-table">
                                  <tbody>
                                    {INVARIANT_COLUMNS.map((col) => (
                                      <tr key={col.key}>
                                        <th>
                                          {col.key !== 'order' ? (
                                            <a
                                              href={buildPropertyHref(col.key)}
                                              className="knowledge-link"
                                            >
                                              {col.label}
                                            </a>
                                          ) : (
                                            col.label
                                          )}
                                        </th>
                                        <td>
                                          {byProp
                                            ? renderTrackedCell(col, byProp)
                                            : '—'}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </details>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {guardrailNotice && (
          <div className="browse-stream-footer">
            <span className="muted">{guardrailNotice}</span>
          </div>
        )}

        {!loading && lastBatchStopNote && (
          <div className="browse-stream-footer">
            <span className="muted">{lastBatchStopNote}</span>
          </div>
        )}

        {loading && (
          <div className="browse-stream-footer">
            <span className="muted">
              {streamProgress
                ? streamProgress.phase === 'skip'
                  ? `Skipping forward (${(
                      streamProgress.skipDone ?? 0
                    ).toLocaleString()} / ${(
                      streamProgress.skipTotal ?? 0
                    ).toLocaleString()}) at rank ${
                      streamProgress.rank
                    } (${formatPartitionKey(streamProgress.partition)}) · ${(
                      streamProgress.elapsedMs / 1000
                    ).toFixed(1)}s`
                  : `Scanning rank ${streamProgress.rank} (${formatPartitionKey(
                      streamProgress.partition
                    )}) — ${streamProgress.scanned.toLocaleString()} searched · ${
                      streamProgress.matched === 0
                        ? `no new ${scope === 'reps' ? 'classes' : 'presentations'} yet`
                        : `${streamProgress.matched.toLocaleString()} new found`
                    } · ${(streamProgress.elapsedMs / 1000).toFixed(1)}s`
                : 'Loading…'}
            </span>
            <button
              type="button"
              className="browse-link-btn browse-link-btn-danger"
              onClick={handleCancelScan}
            >
              Cancel
            </button>
          </div>
        )}

        {hasMore && !loading && (
          <div ref={sentinelRef} className="browse-load-more">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void loadNextBatch(false)}
            >
              {pausedByCancel ? 'Resume scanning' : 'Load More'}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
