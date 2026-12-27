import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { wordToAscii } from '../src/math/alphabet';
import {
  checkPartitionGuardrail,
  enumeratePartitionSlice,
  generatePresentationsOrderly,
  isPartitionFeasible,
} from '../src/math/enumerate';
import { normalizePresentation } from '../src/math/normalize';
import { rep } from '../src/math/representativeRelator';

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

  it('satisfies rep(w) == w and normalize(p) == [p] for all lengths 2..6, ranks 1..3', () => {
    for (let totalLength = 2; totalLength <= 6; totalLength++) {
      for (let rank = 1; rank <= 3; rank++) {
        for (const comp of generatePresentationsOrderly(totalLength, rank)) {
          for (const w of comp.relators) {
            expect(rep(w)).toEqual(w);
          }
          const gens = Array.from({ length: comp.rank }, (_, i) => i + 1);
          const norm = normalizePresentation({ generators: gens, relators: comp.relators });
          expect(norm.canonical.components).toEqual([comp]);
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
});
