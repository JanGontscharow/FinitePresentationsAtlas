import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  type BrowseFilterSpec,
  type PropertyFilterClause,
} from '../workers/browseFilter';
import {
  cancelActiveMathWorker,
  enumerateFilteredChunk,
} from '../workers/workerClient';

const CHUNK_SIZE = 50;
const MAX_SCAN_PER_BATCH = 2500;
const JUMP_LENGTHS = [0, ...Array.from({ length: 19 }, (_, i) => i + 2)]; // 0, 2..20
const MAX_DRAWER_MEMBERS = 16;

type BrowseScope = 'reps' | 'all';
type PresForm = 'raw' | 'textbook';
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

interface JumpState {
  length: number | null;
  rank: number | null;
  partitionKey: string | null;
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
  rank: number;
  partition: number[];
  scanned: number;
  matched: number;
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

function deriveInitialJump(
  maxgen: number | undefined,
  partition: readonly number[] | undefined
): JumpState {
  if (maxgen === undefined || partition === undefined) {
    return { length: null, rank: null, partitionKey: null };
  }
  const normalized = parseMultiplicities(partition).flatMap(([len, count]) =>
    Array<number>(count).fill(len)
  );
  const rawLen = normalized.reduce((s, x) => s + x, 0);
  if (rawLen === 0) {
    return { length: 0, rank: maxgen, partitionKey: null };
  }
  if (rawLen >= 2 && isPartitionFeasible(maxgen, normalized)) {
    return {
      length: rawLen,
      rank: maxgen,
      partitionKey: formatPartitionKey(normalized),
    };
  }
  const safeLen = Math.max(2, rawLen, 2 * maxgen);
  const validRanks = getValidRanksForLength(safeLen);
  const safeRank = validRanks.includes(maxgen)
    ? maxgen
    : validRanks[validRanks.length - 1] ?? 1;
  const parts = getSelectablePartitionsForLengthRank(safeLen, safeRank);
  return {
    length: safeLen,
    rank: safeRank,
    partitionKey: parts[0] ? formatPartitionKey(parts[0]) : null,
  };
}

function resolveStartConnectedBucket(jump: JumpState): {
  totalLength: number;
  rank: number;
  partition: number[];
} {
  if (jump.length === null && jump.rank === null && jump.partitionKey === null) {
    return { totalLength: 2, rank: 1, partition: [2] };
  }
  if (jump.length === 0) {
    return { totalLength: 2, rank: 1, partition: [2] };
  }
  if (jump.length !== null && jump.length >= 2) {
    const validRanks = getValidRanksForLength(jump.length);
    const startRank =
      jump.rank !== null && validRanks.includes(jump.rank)
        ? jump.rank
        : jump.rank !== null
          ? validRanks.find((r) => r >= jump.rank!) ?? null
          : validRanks[0] ?? 1;
    if (startRank === null) {
      // Requested rank exceeds floor(L/2) for this L -> advance to L+1
      const nextLen = Math.max(jump.length + 1, 2 * (jump.rank ?? 1));
      const nextRanks = getValidRanksForLength(nextLen);
      const r = nextRanks[0] ?? 1;
      const parts = getFeasiblePartitionsForLengthRank(nextLen, r);
      return { totalLength: nextLen, rank: r, partition: parts[0] ?? [nextLen] };
    }
    const parts = getFeasiblePartitionsForLengthRank(jump.length, startRank);
    if (jump.partitionKey !== null && (jump.rank === null || startRank === jump.rank)) {
      const targetPart = parsePartitionKey(jump.partitionKey);
      const match = parts.find(
        (p) => comparePartitionsGlobal(p, targetPart) >= 0
      );
      if (match) {
        return { totalLength: jump.length, rank: startRank, partition: match };
      }
      // Advance to next bucket after last partition of (L, startRank)
      const lastPart = parts[parts.length - 1];
      if (lastPart) {
        const next = getNextFeasibleBucket({
          totalLength: jump.length,
          rank: startRank,
          partition: lastPart,
        });
        if (next) {
          return {
            totalLength: next.totalLength,
            rank: next.rank,
            partition: next.partition,
          };
        }
      }
    }
    return {
      totalLength: jump.length,
      rank: startRank,
      partition: parts[0] ?? [jump.length],
    };
  }

  // jump.length === null && jump.rank !== null
  const r = jump.rank ?? 1;
  const startLen = Math.max(2, 2 * r);
  const parts = getFeasiblePartitionsForLengthRank(startLen, r);
  return { totalLength: startLen, rank: r, partition: parts[0] ?? [startLen] };
}

function entryPassesJump(
  sp: StandardPresentation,
  part: readonly number[],
  jump: JumpState
): boolean {
  if (jump.length === null && jump.rank === null && jump.partitionKey === null) {
    return true;
  }
  if (jump.length !== null) {
    if (sp.totalLength < jump.length) return false;
    if (sp.totalLength > jump.length) return true;
    if (jump.rank !== null) {
      if (sp.rank < jump.rank) return false;
      if (sp.rank > jump.rank) return true;
    }
    if (jump.partitionKey !== null) {
      return comparePartitionsGlobal(part, parsePartitionKey(jump.partitionKey)) >= 0;
    }
    return true;
  }
  if (jump.rank !== null && sp.rank < jump.rank) return false;
  return true;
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
  const catalog = lookupGroupCatalog(repId);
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

  // Jump-to state (initialized from route if arriving from HomePage / GroupEntryPage)
  const [jump, setJump] = useState<JumpState>(() =>
    deriveInitialJump(maxgen, partition)
  );
  const [jumpOpen, setJumpOpen] = useState(false);

  // Sync jump when route hash explicitly changes (e.g. clicking Browse nav link or HomePage Jump)
  useEffect(() => {
    setJump(deriveInitialJump(maxgen, partition));
    if (locateId) setScope('all');
  }, [routeJumpKey, locateId]);

  // Single open menu / knowl popover state (eliminates native <select> bugs & overlapping menus)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());

  // Streaming rows state (true infinite scrolling)
  const [rows, setRows] = useState<BrowseRow[]>([]);
  const [totalScanned, setTotalScanned] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [hitScanBudget, setHitScanBudget] = useState(false);
  const [loading, setLoading] = useState(true);
  const [streamProgress, setStreamProgress] = useState<StreamProgress | null>(null);
  const [guardrailNotice, setGuardrailNotice] = useState<string | null>(null);

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const requestSeqRef = useRef(0);
  const cancelSignalRef = useRef<{ cancelled: boolean }>({ cancelled: false });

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
    jump.length !== null || jump.rank !== null || jump.partitionKey !== null;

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
      .filter(({ sp, part }) => entryPassesJump(sp, part, jump));
  }, [scope, includeFreeProducts, browseIndex, jump]);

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
      setGuardrailNotice(null);

      const t0 = performance.now();
      let cursor: StreamCursor;
      if (reset) {
        const startBucket = resolveStartConnectedBucket(jump);
        cursor = {
          extraIndex: 0,
          totalLength: startBucket.totalLength,
          rank: startBucket.rank,
          partition: startBucket.partition,
          offsetInBucket: 0,
          unfilteredSeen: 0,
          isRelativeNumber: hasJump,
          exhausted: false,
        };
        cursorRef.current = cursor;
      } else {
        cursor = { ...cursorRef.current };
      }

      let collected = 0;
      let scannedInBatch = 0;
      const batchRows: BrowseRow[] = [];

      const advanceToNextBucket = (c: StreamCursor): StreamCursor => {
        let next = getNextFeasibleBucket({
          totalLength: c.totalLength,
          rank: c.rank,
          partition: c.partition,
        });
        // If jumping by rank only (length === null), skip buckets with rank < jump.rank
        while (
          next &&
          jump.length === null &&
          jump.rank !== null &&
          next.rank < jump.rank
        ) {
          next = getNextFeasibleBucket({
            totalLength: next.totalLength,
            rank: next.rank,
            partition: next.partition,
          });
        }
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
        inclusive: boolean
      ) => {
        while (
          cursor.extraIndex < extraCandidates.length &&
          collected < CHUNK_SIZE
        ) {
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
          const res = matchesBrowseFilter(cand.sp, compiledFilter);
          if (res.pass) {
            batchRows.push(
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
      };

      try {
        while (
          !cursor.exhausted &&
          collected < CHUNK_SIZE &&
          scannedInBatch < MAX_SCAN_PER_BATCH
        ) {
          // 1) Drain any length-0 or free-product items strictly preceding this bucket
          // (and when starting at offset 0 of a bucket, also drain matching-bucket free products
          // whose standard ID starts with a smaller factor rank such as 1_aa~1_aa < 2_...)
          drainExtrasUpTo(
            {
              totalLength: cursor.totalLength,
              rank: cursor.rank,
              partition: cursor.partition,
            },
            cursor.offsetInBucket === 0
          );
          if (collected >= CHUNK_SIZE || scannedInBatch >= MAX_SCAN_PER_BATCH) break;

          // Skip buckets that fail rank-only jump or are known empty
          if (
            (jump.length === null &&
              jump.rank !== null &&
              cursor.rank < jump.rank) ||
            (cursor.offsetInBucket === 0 &&
              cursor.partition.length > 0 &&
              isPartitionKnownEmpty(cursor.rank, cursor.partition))
          ) {
            cursor = advanceToNextBucket(cursor);
            cursorRef.current = cursor;
            continue;
          }

          if (hasAnyFilter) {
            setStreamProgress({
              rank: cursor.rank,
              partition: cursor.partition,
              scanned: scannedInBatch,
              matched: collected,
              elapsedMs: performance.now() - t0,
            });
          }

          const activeRank = cursor.rank;
          const activePartition = cursor.partition;
          const scannedBefore = scannedInBatch;
          const matchedBefore = collected;
          const remainingScanBudget = Math.max(1, MAX_SCAN_PER_BATCH - scannedInBatch);

          const res = await enumerateFilteredChunk(
            { maxgen: cursor.rank, partition: cursor.partition },
            cursor.offsetInBucket,
            CHUNK_SIZE - collected,
            activeFilterSpec,
            remainingScanBudget,
            (ev) => {
              if (seq !== requestSeqRef.current) return;
              setStreamProgress({
                rank: activeRank,
                partition: activePartition,
                scanned: scannedBefore + ev.scannedCount,
                matched: matchedBefore + ev.matchedCount,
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
          for (const item of res.items) {
            const relPos = baseUnfiltered + item.nonSkippedOffset + 1;
            batchRows.push(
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

          cursor.unfilteredSeen += res.nonSkippedCount;
          scannedInBatch += res.scannedCount;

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
        setRows((prev) => (reset ? batchRows : [...prev, ...batchRows]));
        setTotalScanned((prev) => (reset ? scannedInBatch : prev + scannedInBatch));
        setHitScanBudget(
          !cursor.exhausted &&
            collected < CHUNK_SIZE &&
            scannedInBatch >= MAX_SCAN_PER_BATCH
        );
        setHasMore(!cursor.exhausted);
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
      jump,
      hasJump,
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
    setHitScanBudget(false);
    setExpandedKeys(new Set());
    void loadNextBatch(true);
    return () => {
      requestSeqRef.current++;
      cancelSignalRef.current.cancelled = true;
      cancelActiveMathWorker();
    };
  }, [storeReady, loadNextBatch]);

  // Infinite scroll via IntersectionObserver (paused when a sparse filter hits per-batch scan budget)
  useEffect(() => {
    if (!hasMore || loading || hitScanBudget) return;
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
  }, [hasMore, loading, hitScanBudget, loadNextBatch]);

  // Jump-to dropdown choices (dependent on current length / rank selections)
  const jumpChoices = useMemo(() => {
    const ranks =
      jump.length === null
        ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
        : jump.length === 0
          ? [0, 1, 2]
          : getValidRanksForLength(jump.length);

    const partitionSet = new Map<string, number[]>();
    const candidateLengths =
      jump.length !== null
        ? jump.length >= 2
          ? [jump.length]
          : []
        : [2, 3, 4, 5, 6, 7, 8];

    for (const L of candidateLengths) {
      const validR =
        jump.rank !== null
          ? getValidRanksForLength(L).includes(jump.rank)
            ? [jump.rank]
            : []
          : getValidRanksForLength(L);
      for (const r of validR) {
        for (const p of getSelectablePartitionsForLengthRank(L, r)) {
          const key = formatPartitionKey(p);
          if (!partitionSet.has(key)) partitionSet.set(key, p);
        }
      }
    }

    const partitions = Array.from(partitionSet.entries())
      .sort((a, b) => {
        const sumA = a[1].reduce((s, x) => s + x, 0);
        const sumB = b[1].reduce((s, x) => s + x, 0);
        if (sumA !== sumB) return sumA - sumB;
        return comparePartitionsGlobal(a[1], b[1]);
      })
      .map(([key]) => key);

    return { lengths: JUMP_LENGTHS, ranks, partitions };
  }, [jump.length, jump.rank]);

  const formatJumpSummary = () => {
    const parts: string[] = [];
    if (jump.length !== null) parts.push(`L ≥ ${jump.length}`);
    if (jump.rank !== null) parts.push(`r ${jump.rank}`);
    if (jump.partitionKey !== null) parts.push(`(${jump.partitionKey})`);
    return parts.join(' · ');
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

  const handleJumpPick = (field: 'length' | 'rank' | 'partitionKey', raw: string) => {
    setOpenMenuId(null);
    if (field === 'length') {
      const nextLen = raw === '' ? null : Number.parseInt(raw, 10);
      setJump({ length: nextLen, rank: null, partitionKey: null });
    } else if (field === 'rank') {
      const nextRank = raw === '' ? null : Number.parseInt(raw, 10);
      setJump((prev) => ({ ...prev, rank: nextRank, partitionKey: null }));
    } else {
      const nextPart = raw === '' ? null : raw;
      setJump((prev) => {
        let nextLen = prev.length;
        if (nextPart !== null && nextLen === null) {
          nextLen = parsePartitionKey(nextPart).reduce((s, x) => s + x, 0);
        }
        return { ...prev, length: nextLen, partitionKey: nextPart };
      });
    }
  };

  const handleResetJump = () => {
    setJump({ length: null, rank: null, partitionKey: null });
    setOpenMenuId(null);
    if (maxgen !== undefined || partition !== undefined) {
      navigateTo('#/browse');
    }
  };

  const handleCancelScan = () => {
    requestSeqRef.current++;
    cancelSignalRef.current.cancelled = true;
    cancelActiveMathWorker();
    setLoading(false);
    setStreamProgress(null);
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

  const renderJumpDropdown = (
    field: 'length' | 'rank' | 'partitionKey',
    label: string,
    currentVal: string | number | null,
    options: readonly (string | number)[]
  ) => {
    const menuId = `jump:${field}`;
    const isOpen = openMenuId === menuId;
    const isActive = currentVal !== null;
    const display = currentVal === null ? 'Any' : String(currentVal);

    return (
      <div className="jump-field">
        <span>{label}</span>
        <div className="browse-menu-wrap">
          <button
            type="button"
            className={`browse-menu-trigger browse-menu-trigger-sm ${
              isActive ? 'is-active' : ''
            } ${isOpen ? 'is-open' : ''}`}
            aria-haspopup="listbox"
            aria-expanded={isOpen}
            onClick={(e) => {
              e.stopPropagation();
              setOpenMenuId((prev) => (prev === menuId ? null : menuId));
            }}
          >
            <span>{display}</span>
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
              <button
                type="button"
                role="option"
                aria-selected={!isActive}
                className={`browse-menu-opt browse-menu-opt-mono ${
                  !isActive ? 'is-selected' : ''
                }`}
                onClick={(e) => {
                  e.stopPropagation();
                  handleJumpPick(field, '');
                }}
              >
                Any
              </button>
              {options.map((opt) => {
                const selected = String(currentVal) === String(opt);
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
                      handleJumpPick(field, String(opt));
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
              <span> ({totalScanned.toLocaleString()} scanned)</span>
            )}
          </div>
          <div className="subbar-right">
            {loading && (
              <button
                type="button"
                className="browse-link-btn browse-link-btn-danger"
                onClick={handleCancelScan}
              >
                Cancel
              </button>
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

        {/* Collapsible Jump-To Strip */}
        {jumpOpen && (
          <div
            className="jump-strip"
            aria-label="Skip forward by total length, rank, and partition"
          >
            <span className="browse-eyebrow">Skip forward</span>
            {renderJumpDropdown('length', 'Total length', jump.length, jumpChoices.lengths)}
            {renderJumpDropdown('rank', 'Rank', jump.rank, jumpChoices.ranks)}
            {renderJumpDropdown(
              'partitionKey',
              'Partition',
              jump.partitionKey,
              jumpChoices.partitions
            )}
          </div>
        )}

        {/* Reference Table */}
        {!loading && rows.length === 0 ? (
          <div className="browse-empty-state">
            No matching {unitLabel} found
            {hasMore ? ' yet — load more to continue scanning.' : '.'}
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
                  const isLocated = locateId === row.presentation.id;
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

        {loading && (
          <div className="browse-stream-footer">
            <span className="muted">
              {streamProgress
                ? `Scanning rank ${streamProgress.rank} (${formatPartitionKey(
                    streamProgress.partition
                  )}) — ${streamProgress.scanned.toLocaleString()} scanned · ${streamProgress.matched.toLocaleString()} matched · ${(
                    streamProgress.elapsedMs / 1000
                  ).toFixed(1)}s`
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
              {hitScanBudget ? 'Scan more' : 'Load More'}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
