import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { wordToAscii } from '../src/math/representation/alphabet';
import {
  checkPartitionGuardrail,
  enumeratePartitionSlice,
  generateGlobalEnumeration,
  generatePresentationsByTotalLength,
  generatePresentationsOrderly,
  getFeasiblePartitionsForLengthRank,
  getNextFeasibleBucket,
  getSelectablePartitionsForLengthRank,
  getValidRanksForLength,
  isPartitionFeasible,
  isPartitionKnownEmpty,
} from '../src/math/enumeration/enumerate';
import { standardizePresentation } from '../src/math/enumeration/standardize';
import { rep } from '../src/math/enumeration/representativeRelator';

interface GoldenSection {
  length: number;
  rank: number;
  lines: string[];
}

function parseGoldenOrderlyFile(text: string): GoldenSection[] {
  const sections: GoldenSection[] = [];
  let current: GoldenSection | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '') continue;
    const match = /^length:(\d+)\s+rank:(\d+)$/.exec(line);
    if (match) {
      current = {
        length: Number(match[1]),
        rank: Number(match[2]),
        lines: [],
      };
      sections.push(current);
    } else if (current) {
      current.lines.push(line);
    }
  }
  return sections;
}

describe('Orderly Presentation Enumeration (Golden Parity with FinitePresentations.jl)', () => {
  it('matches every single presentation and exact order in presentations_orderly_output.txt', () => {
    const filePath = resolve(
      process.cwd(),
      'scripts/julia-cross-check/presentations_orderly_output.txt'
    );
    const content = readFileSync(filePath, 'utf8');
    const sections = parseGoldenOrderlyFile(content);
    expect(sections.length).toBeGreaterThan(0);

    for (const sec of sections) {
      // Note: the golden file is truncated at line 700 (inside length:8 rank:3),
      // so for the final section we check prefix equality; for all prior sections exact equality!
      const isLast = sec === sections[sections.length - 1];
      const generated: string[] = [];
      for (const comp of generatePresentationsOrderly(sec.length, sec.rank)) {
        generated.push(comp.relators.map((r) => wordToAscii(r)).join(', '));
        if (isLast && generated.length === sec.lines.length) break;
      }

      if (isLast) {
        expect(generated).toEqual(sec.lines);
      } else {
        expect(generated).toEqual(sec.lines);
      }
    }
  });

  it('satisfies rep(w) == w and standardize(p) == [p] for all lengths 2..6, ranks 1..3', () => {
    for (let totalLength = 2; totalLength <= 6; totalLength++) {
      for (let rank = 1; rank <= 3; rank++) {
        for (const comp of generatePresentationsOrderly(totalLength, rank)) {
          for (const w of comp.relators) {
            expect(rep(w)).toEqual(w);
          }
          const gens = Array.from({ length: comp.rank }, (_, i) => i + 1);
          const std = standardizePresentation({ generators: gens, relators: comp.relators });
          expect(std.standard.components).toEqual([comp]);
        }
      }
    }
  });

  it('supports resumable slicing via enumeratePartitionSlice and blocks oversized partitions', () => {
    const full = enumeratePartitionSlice({ maxgen: 2, partition: [6] }, 0, 100);
    expect(full.blockedByGuardrail).toBe(false);
    expect(full.hasMore).toBe(false);
    expect(full.items.length).toBe(17);

    const page1 = enumeratePartitionSlice({ maxgen: 2, partition: [6] }, 0, 5);
    const page2 = enumeratePartitionSlice({ maxgen: 2, partition: [6] }, 5, 5);
    expect(page1.hasMore).toBe(true);
    expect(page2.hasMore).toBe(true);
    expect([...page1.items, ...page2.items].map((x) => x.id)).toEqual(
      full.items.slice(0, 10).map((x) => x.id)
    );

    const blocked = checkPartitionGuardrail({ maxgen: 11, partition: [22] });
    expect(blocked.blocked).toBe(true);

    // High-rank streaming works cleanly without hitting old tight limits
    const rank6 = enumeratePartitionSlice({ maxgen: 6, partition: [12] }, 0, 5);
    expect(rank6.blockedByGuardrail).toBe(false);
    expect(rank6.items.length).toBe(5);
    expect(rank6.items[0].rank).toBe(6);

    // Exact connectivity bound: two length-6 relators cannot connect 6 generators
    expect(isPartitionFeasible(6, [6, 6])).toBe(false);
    expect(isPartitionFeasible(2, [4, 2])).toBe(true);

    const empty = enumeratePartitionSlice({ maxgen: 3, partition: [4] }, 0, 50);
    expect(empty.blockedByGuardrail).toBe(false);
    expect(empty.items).toEqual([]);
  });

  it('orders global enumeration by total length L first, then rank r, then partition, and detects non-trivial empties', () => {
    expect(getValidRanksForLength(2)).toEqual([1]);
    expect(getValidRanksForLength(3)).toEqual([1]);
    expect(getValidRanksForLength(4)).toEqual([1, 2]);
    expect(getValidRanksForLength(6)).toEqual([1, 2, 3]);

    // Non-trivially empty buckets pass feasibility but are known empty for button selectors
    expect(isPartitionFeasible(1, [2, 2])).toBe(true);
    expect(isPartitionKnownEmpty(1, [2, 2])).toBe(true);
    expect(isPartitionFeasible(2, [4, 2, 2, 2])).toBe(true);
    expect(isPartitionKnownEmpty(2, [4, 2, 2, 2])).toBe(true);

    // Selectable partitions exclude empty options while feasible partitions keep non-trivial empties for stream dividers
    expect(getFeasiblePartitionsForLengthRank(4, 1)).toEqual([[4], [2, 2]]);
    expect(getSelectablePartitionsForLengthRank(4, 1)).toEqual([[4]]);

    // Stepping buckets follows L -> r -> partition
    const b1 = getNextFeasibleBucket({ totalLength: 2, rank: 1, partition: [2] });
    expect(b1).toEqual({
      totalLength: 3,
      rank: 1,
      partition: [3],
      changedLength: true,
      changedRank: false,
    });
    const b2 = getNextFeasibleBucket({ totalLength: 4, rank: 1, partition: [4] });
    expect(b2).toEqual({
      totalLength: 4,
      rank: 1,
      partition: [2, 2],
      changedLength: false,
      changedRank: false,
    });
    const b3 = getNextFeasibleBucket({ totalLength: 4, rank: 1, partition: [2, 2] });
    expect(b3).toEqual({
      totalLength: 4,
      rank: 2,
      partition: [4],
      changedLength: false,
      changedRank: true,
    });

    // Global enumeration prefix matches L=2 (1), L=3 (1), L=4 (1 + 4 = 5)
    const firstSeven = [];
    for (const comp of generateGlobalEnumeration(2)) {
      firstSeven.push(comp);
      if (firstSeven.length === 7) break;
    }
    expect(firstSeven.map((c) => c.rank)).toEqual([1, 1, 1, 2, 2, 2, 2]);
    expect(Array.from(generatePresentationsByTotalLength(4)).length).toBe(5);
  });
});
