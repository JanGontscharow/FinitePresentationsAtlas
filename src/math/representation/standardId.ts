import { wordToAscii, wordToDisplay, letterToString } from './alphabet';
import type {
  RawPresentation,
  SignedWord,
  StandardComponent,
  StandardPresentation,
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

export function buildStandardComponent(
  rank: number,
  relators: SignedWord[]
): StandardComponent {
  const totalLength = relators.reduce((sum, r) => sum + r.length, 0);
  const partition = computePartitionMultiplicities(relators);
  const id = encodeComponentId(rank, relators);
  return { id, rank, totalLength, partition, relators };
}

export function buildStandardPresentation(
  components: StandardComponent[]
): StandardPresentation {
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

export function decodeComponentId(componentId: string): StandardComponent {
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
  return buildStandardComponent(rank, relators);
}

/**
 * Losslessly parses a standard Atlas ID ("0", "1", "2_abAB", "1_aa~1_aa")
 * back into a StandardPresentation without needing any database lookup.
 */
export function decodeStandardId(id: string): StandardPresentation {
  const trimmed = id.trim();
  if (trimmed === '0') {
    return buildStandardPresentation([]);
  }
  if (trimmed === '') {
    throw new Error('Standard ID cannot be empty');
  }
  const compIds = trimmed.split('~');
  const components = compIds.map(decodeComponentId);
  return buildStandardPresentation(components);
}

/**
 * Flattens a StandardPresentation (single or multi-component free product)
 * into a single RawPresentation over generators 1..sp.rank by offsetting each
 * component's generators disjointly.
 */
export function flattenStandardPresentation(
  sp: StandardPresentation
): RawPresentation {
  const generators: number[] = [];
  const relators: SignedWord[] = [];
  let offset = 0;

  for (const comp of sp.components) {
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

export function formatRawPresentation(
  raw: RawPresentation,
  wordStyle: 'case' | 'inverse' = 'case'
): string {
  if (raw.generators.length === 0 && raw.relators.length === 0) return '⟨ | ⟩';
  const gens = raw.generators.map((g) => letterToString(g, true)).join(', ');
  const rels = raw.relators.map((r) => wordToDisplay(r, wordStyle)).join(', ');
  return `⟨${gens} | ${rels}⟩`;
}

export function formatStandardPresentation(
  sp: StandardPresentation,
  wordStyle: 'case' | 'inverse' = 'case'
): string {
  if (sp.isTrivial) return '⟨ | ⟩';
  return formatRawPresentation(flattenStandardPresentation(sp), wordStyle);
}
