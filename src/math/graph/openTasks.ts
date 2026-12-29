import type {
  InvariantRecord,
  StandardComponent,
  StandardPresentation,
} from '../representation/contracts';
import {
  buildStandardPresentation,
  decodeStandardId,
} from '../representation/standardId';
import {
  generateGlobalEnumeration,
  generatePresentationsByTotalLength,
} from '../enumeration/enumerate';
import {
  computeAbelianization,
  computeDecidableInvariants,
  detectInvariantConflicts,
} from '../invariants/invariants';
import type { GraphStore } from '../../storage/graphStore';

export interface OpenIsomorphismTask {
  sourceId: string;
  targetId: string;
  sourceComponentId: string;
  targetComponentId: string;
  abelianization: string;
  sourceLength: number;
  targetLength: number;
}

export interface FindOpenTasksOptions {
  /**
   * Optional total relator length filter.
   * When omitted ('auto'), streams global enumeration upward from totalLength = 2
   * so the smallest/simplest open pairs surface first.
   */
  totalLength?: number;
  /** Maximum number of presentations to scan (hard guardrail). Default: 2200. */
  maxPresentations?: number;
  /** Maximum number of open pairs to collect. Default: 120. */
  maxPairs?: number;
  /** Cap pairs involving the same isomorphism class so the pool stays diverse. Default: 6. */
  maxPairsPerClass?: number;
  /** Wall-clock budget in milliseconds. Default: 4000. */
  timeoutMs?: number;
  onProgress?: (scanned: number, pairsFound: number) => void;
  shouldAbort?: () => boolean;
}

export interface FindOpenTasksResult {
  tasks: OpenIsomorphismTask[];
  scannedPresentations: number;
  scannedClasses: number;
  elapsedMs: number;
  hitBudget: boolean;
}

interface DiscoveredClass {
  componentId: string;
  repId: string;
  totalLength: number;
  abelianization: string;
  invariants: InvariantRecord[];
}

function presentationTotalLength(cp: StandardPresentation): number {
  let sum = 0;
  for (const comp of cp.components) {
    for (const r of comp.relators) {
      sum += r.length;
    }
  }
  return sum;
}

/**
 * Finds pairs of standard presentations whose isomorphism status is currently UNKNOWN:
 * - They belong to different known isomorphism classes in `store`, AND
 * - They have zero conflicting proven invariants (`detectInvariantConflicts === []`).
 *
 * Scans incrementally from smallest total relator length upward (or within a specific
 * total length) under explicit presentation, pair, and wall-clock budgets.
 */
export async function findOpenIsomorphismTasks(
  store: GraphStore,
  options?: FindOpenTasksOptions
): Promise<FindOpenTasksResult> {
  const t0 = performance.now();
  const targetLength = options?.totalLength;
  const maxPresentations = options?.maxPresentations ?? 2200;
  const maxPairs = options?.maxPairs ?? 120;
  const maxPairsPerClass = options?.maxPairsPerClass ?? 6;
  const timeoutMs = options?.timeoutMs ?? 4000;

  await store.load();

  const gen: Generator<StandardComponent> =
    targetLength !== undefined
      ? generatePresentationsByTotalLength(targetLength)
      : generateGlobalEnumeration(2);

  const seenComponents = new Set<string>();
  const classesByAb = new Map<string, DiscoveredClass[]>();
  const pairCountByClass = new Map<string, number>();
  const tasks: OpenIsomorphismTask[] = [];

  let scannedPresentations = 0;
  let hitBudget = false;

  for (const rawComp of gen) {
    const cp = buildStandardPresentation([rawComp]);
    if (options?.shouldAbort?.()) {
      throw new Error('Cancelled by user');
    }
    if (scannedPresentations >= maxPresentations) {
      hitBudget = true;
      break;
    }
    if (performance.now() - t0 >= timeoutMs) {
      hitBudget = true;
      break;
    }

    scannedPresentations++;
    const comp = await store.getComponent(cp.id);
    const cid = comp.componentId;

    if (!seenComponents.has(cid)) {
      seenComponents.add(cid);
      const ab = computeAbelianization(cp);
      const invs =
        comp.invariants.length > 0 ? comp.invariants : computeDecidableInvariants(cp);
      let repLen = presentationTotalLength(cp);
      if (comp.standardRepresentativeId !== cp.id) {
        try {
          repLen = presentationTotalLength(
            decodeStandardId(comp.standardRepresentativeId)
          );
        } catch {
          // keep cp length fallback
        }
      }
      const current: DiscoveredClass = {
        componentId: cid,
        repId: comp.standardRepresentativeId,
        totalLength: repLen,
        abelianization: ab.formatted,
        invariants: invs,
      };

      let bucket = classesByAb.get(ab.formatted);
      if (!bucket) {
        bucket = [];
        classesByAb.set(ab.formatted, bucket);
      }

      // Check against previously seen classes in the same abelianization bucket
      for (const prev of bucket) {
        const curUsed = pairCountByClass.get(current.componentId) ?? 0;
        const prevUsed = pairCountByClass.get(prev.componentId) ?? 0;
        if (curUsed >= maxPairsPerClass || prevUsed >= maxPairsPerClass) {
          continue;
        }
        if (detectInvariantConflicts(prev.invariants, current.invariants).length === 0) {
          tasks.push({
            sourceId: prev.repId,
            targetId: current.repId,
            sourceComponentId: prev.componentId,
            targetComponentId: current.componentId,
            abelianization: ab.formatted,
            sourceLength: prev.totalLength,
            targetLength: current.totalLength,
          });
          pairCountByClass.set(prev.componentId, prevUsed + 1);
          pairCountByClass.set(current.componentId, curUsed + 1);
          if (tasks.length >= maxPairs) break;
        }
      }

      bucket.push(current);
      if (tasks.length >= maxPairs) {
        break;
      }
    }

    if (scannedPresentations % 150 === 0) {
      options?.onProgress?.(scannedPresentations, tasks.length);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  return {
    tasks,
    scannedPresentations,
    scannedClasses: seenComponents.size,
    elapsedMs: performance.now() - t0,
    hitBudget,
  };
}
