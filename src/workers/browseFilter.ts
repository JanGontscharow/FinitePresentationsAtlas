import { standardizePresentation } from '../math/enumeration/standardize';
import {
  computeAbelianization,
  computeDecidableInvariants,
} from '../math/invariants/invariants';
import type {
  InvariantRecord,
  StandardPresentation,
} from '../math/representation/contracts';
import { parsePresentation } from '../math/representation/parser';
import {
  decodeStandardId,
  flattenStandardPresentation,
} from '../math/representation/standardId';
import type { PropertyVerdict } from '../storage/graphStore';

export type { PropertyVerdict };

export type BrowseFilterMode =
  | 'all'
  | 'property_subsets'
  | 'perfect'
  | 'non_perfect'
  | 'provably_infinite'
  | 'finite_abelianization'
  | 'abelianization_match'
  | 'exclude_known_trivial'
  | 'known_abelian'
  | 'known_finite'
  | 'known_trivial';

export interface PropertyFilterClause {
  property: string;
  /** Allowed invariant statuses (subset of ProvenTrue, ProvenFalse, Unknown). */
  allowed: PropertyVerdict[];
}

export interface BrowseFilterSpec {
  mode: BrowseFilterMode;
  /** Used when mode === 'abelianization_match' (case-insensitive substring or exact match). */
  abelianizationQuery?: string;
  /** Set of standard IDs matching known-graph filters (passed from GraphStore). */
  knownMatchIds?: string[];
  /** Active per-property subset clauses when mode === 'property_subsets'. */
  propertyFilters?: PropertyFilterClause[];
  /** Merged-class verdicts keyed by property -> presentationId -> verdict. */
  knownVerdictsByProp?: Record<string, Record<string, PropertyVerdict>>;
  /** Presentation IDs to skip (e.g. non-representative members in Class Representatives mode). */
  skipIds?: string[];
}

export interface CompiledBrowseFilter {
  filter: BrowseFilterSpec;
  knownSet: Set<string> | null;
  skipSet: Set<string> | null;
}

export function compileBrowseFilter(filter: BrowseFilterSpec): CompiledBrowseFilter {
  return {
    filter,
    knownSet: filter.knownMatchIds ? new Set(filter.knownMatchIds) : null,
    skipSet:
      filter.skipIds && filter.skipIds.length > 0 ? new Set(filter.skipIds) : null,
  };
}

const STANDARD_ID_PATTERN =
  /^[0-9]+(_[A-Za-z0-9]+)*(~[0-9]+(_[A-Za-z0-9]+)*)*$/;

/**
 * Resolves either a standard Atlas ID (e.g. "0", "1~1", "2_abaBAB", "1_aa~1_aa")
 * or a free-form group presentation (e.g. "a, b | aba = bab") into its canonical
 * StandardPresentation.
 */
export function resolveJumpPresentationInput(raw: string): StandardPresentation {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Enter a standard ID or presentation.');
  }
  if (STANDARD_ID_PATTERN.test(trimmed)) {
    const decoded = decodeStandardId(trimmed);
    return standardizePresentation(flattenStandardPresentation(decoded)).standard;
  }
  const parsed = parsePresentation(trimmed);
  return standardizePresentation(parsed).standard;
}

/**
 * Evaluates a BrowseFilterSpec against a single StandardPresentation.
 * In `property_subsets` mode with no active clauses, skips invariant computation
 * entirely (O(1) skipSet check only) so default browsing stays instantaneous.
 */
export function matchesBrowseFilter(
  cp: StandardPresentation,
  compiled: CompiledBrowseFilter
): { pass: boolean; abelianization: string } {
  const { filter, knownSet, skipSet } = compiled;

  if (skipSet && skipSet.has(cp.id)) {
    return { pass: false, abelianization: '' };
  }

  if (filter.mode === 'property_subsets') {
    const clauses = filter.propertyFilters;
    if (!clauses || clauses.length === 0) {
      return { pass: true, abelianization: '' };
    }

    let cachedInvs: Map<string, InvariantRecord> | null = null;
    let cachedAb: ReturnType<typeof computeAbelianization> | null = null;

    for (const clause of clauses) {
      let verdict: PropertyVerdict | undefined =
        filter.knownVerdictsByProp?.[clause.property]?.[cp.id];

      if (verdict === undefined) {
        if (clause.property === 'perfect') {
          if (!cachedAb) cachedAb = computeAbelianization(cp);
          verdict = cachedAb.isTrivial ? 'ProvenTrue' : 'ProvenFalse';
        } else {
          if (!cachedInvs) {
            cachedInvs = new Map<string, InvariantRecord>();
            for (const rec of computeDecidableInvariants(cp)) {
              cachedInvs.set(rec.property, rec);
            }
          }
          verdict = cachedInvs.get(clause.property)?.status ?? 'Unknown';
        }
      }

      if (!clause.allowed.includes(verdict)) {
        return { pass: false, abelianization: cachedAb?.formatted ?? '' };
      }
    }

    return { pass: true, abelianization: cachedAb?.formatted ?? '' };
  }

  if (filter.mode === 'all') {
    return { pass: true, abelianization: '' };
  }

  const ab = computeAbelianization(cp);
  switch (filter.mode) {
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
