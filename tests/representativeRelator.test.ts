import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { wordToDisplay } from '../src/math/representation/alphabet';
import { parseWord } from '../src/math/representation/parser';
import {
  generateRepresentativeRelatorsNoAbbr,
  rep,
} from '../src/math/enumeration/representativeRelator';

describe('Representative Relators (Golden Parity with FinitePresentations.jl)', () => {
  it('matches all 536 entries of representative_relators_noabbr.txt for genCount=3, len=2..6', () => {
    const filePath = resolve(
      process.cwd(),
      'scripts/julia-cross-check/representative_relators_noabbr.txt'
    );
    const expectedLines = readFileSync(filePath, 'utf8')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    // Group expected words by their expanded word length
    const expectedByLen = new Map<number, string[]>();
    for (const line of expectedLines) {
      const w = parseWord(line);
      let list = expectedByLen.get(w.length);
      if (!list) {
        list = [];
        expectedByLen.set(w.length, list);
      }
      list.push(line);
    }

    const allGenerated: string[] = [];
    for (const len of Array.from(expectedByLen.keys()).sort((a, b) => a - b)) {
      const generated = generateRepresentativeRelatorsNoAbbr(len, 3);
      const formatted = generated.map((w) => wordToDisplay(w, 'case'));
      expect(formatted).toEqual(expectedByLen.get(len));
      for (const w of generated) {
        expect(rep(w)).toEqual(w);
      }
      allGenerated.push(...formatted);
    }

    expect(allGenerated).toEqual(expectedLines);
  });
});
