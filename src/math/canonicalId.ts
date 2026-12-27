import { wordToAscii, wordToDisplay, letterToString } from './alphabet';
import type {
  CanonicalComponent,
  CanonicalPresentation,
  RawPresentation,
  SignedWord,
} from './contracts';
import { parseWord } from './parser';

export function computePartitionMultiplicities(
  relators: readonly SignedWord[]
): [number, number][] {
  if (relators.length === 0) return [];
  const counts = new Map<number, number>();
  for (const r of relators) {
    counts.set(r.length, (counts.get(r.length) ?? 0) + 1);
  }
  return Array.from(counts.entries()).sort((a, b) => b[0] - a[0]);
}

export function encodeComponentId(
  rank: number,
  relators: readonly SignedWord[]
): string {
  if (rank < 1) {
    throw new Error(`Connected component rank must be >= 1, got ${rank}`);
  }
  if (relators.length === 0) {
    return String(rank);
  }
  return `${rank}_${relators.map((r) => wordToAscii(r)).join('_')}`;
}

export function buildCanonicalComponent(
  rank: number,
  relators: SignedWord[]
): CanonicalComponent {
  const totalLength = relators.reduce((sum, r) => sum + r.length, 0);
  const partition = computePartitionMultiplicities(relators);
  const id = encodeComponentId(rank, relators);
  return { id, rank, totalLength, partition, relators };
}

export function buildCanonicalPresentation(
  components: CanonicalComponent[]
): CanonicalPresentation {
  const isTrivial = components.length === 0;
  const isConnected = components.length <= 1;
  const id = isTrivial ? '0' : components.map((c) => c.id).join('~');
  const rank = components.reduce((s, c) => s + c.rank, 0);
  const totalLength = components.reduce((s, c) => s + c.totalLength, 0);
  return {
    id,
    isTrivial,
    isConnected,
    components,
    rank,
    totalLength,
  };
}

export function decodeComponentId(componentId: string): CanonicalComponent {
  const trimmed = componentId.trim();
  if (trimmed === '' || trimmed === '0') {
    throw new Error(`Invalid component ID '${componentId}'`);
  }
  const parts = trimmed.split('_');
  const rankStr = parts[0];
  if (!/^\d+$/.test(rankStr)) {
    throw new Error(`Invalid rank in component ID '${componentId}'`);
  }
  const rank = Number.parseInt(rankStr, 10);
  if (rank < 1) {
    throw new Error(`Component rank must be >= 1 in '${componentId}'`);
  }
  const relators: SignedWord[] = [];
  for (let i = 1; i < parts.length; i++) {
    if (parts[i] === '') continue;
    const w = parseWord(parts[i]);
    for (const l of w) {
      if (Math.abs(l) > rank) {
        throw new Error(
          `Relator '${parts[i]}' exceeds rank ${rank} in '${componentId}'`
        );
      }
    }
    relators.push(w);
  }
  return buildCanonicalComponent(rank, relators);
}

/**
 * Losslessly parses a canonical Atlas ID ("0", "1", "2_abAB", "1_aa~1_aa")
 * back into a CanonicalPresentation without needing any database lookup.
 */
export function decodeCanonicalId(id: string): CanonicalPresentation {
  const trimmed = id.trim();
  if (trimmed === '0') {
    return buildCanonicalPresentation([]);
  }
  if (trimmed === '') {
    throw new Error('Canonical ID cannot be empty');
  }
  const compIds = trimmed.split('~');
  const components = compIds.map(decodeComponentId);
  return buildCanonicalPresentation(components);
}

/**
 * Flattens a CanonicalPresentation (single or multi-component free product)
 * into a single RawPresentation over generators 1..cp.rank by offsetting each
 * component's generators disjointly.
 */
export function flattenCanonicalPresentation(
  cp: CanonicalPresentation
): RawPresentation {
  const generators: number[] = [];
  const relators: SignedWord[] = [];
  let offset = 0;

  for (const comp of cp.components) {
    for (let g = 1; g <= comp.rank; g++) {
      generators.push(offset + g);
    }
    for (const rel of comp.relators) {
      if (offset === 0) {
        relators.push(rel);
      } else {
        relators.push(rel.map((l) => (l > 0 ? l + offset : l - offset)));
      }
    }
    offset += comp.rank;
  }

  return { generators, relators };
}

export function formatCanonicalPresentation(
  cp: CanonicalPresentation,
  wordStyle: 'case' | 'inverse' = 'case'
): string {
  if (cp.isTrivial) return '⟨ | ⟩';
  const flat = flattenCanonicalPresentation(cp);
  const gens = flat.generators.map((g) => letterToString(g, true)).join(', ');
  const rels = flat.relators.map((r) => wordToDisplay(r, wordStyle)).join(', ');
  return `⟨${gens} | ${rels}⟩`;
}
