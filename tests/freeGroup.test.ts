import { describe, expect, it } from 'vitest';
import {
  letterToString,
  stringToLetter,
  wordToAscii,
  wordToDisplay,
} from '../src/math/representation/alphabet';
import {
  compareWordsLenLex,
  cyclicallyReduce,
  freelyReduce,
  invertWord,
  substituteWord,
} from '../src/math/representation/freeGroup';
import {
  parseGeneratorMap,
  parsePresentation,
  parseWord,
} from '../src/math/representation/parser';

describe('Alphabet & Word Encoding', () => {
  it('round-trips letters including rank > 26', () => {
    expect(stringToLetter('a')).toBe(1);
    expect(stringToLetter('z')).toBe(26);
    expect(stringToLetter('A')).toBe(-1);
    expect(stringToLetter('Z')).toBe(-26);
    expect(stringToLetter('a1')).toBe(27);
    expect(stringToLetter('a₁')).toBe(27);
    expect(stringToLetter('A1')).toBe(-27);
    expect(stringToLetter('x12')).toBe(336);
    expect(stringToLetter('Y₃')).toBe(-103);

    for (const n of [1, -1, 26, -26, 27, -27, 52, -52, 336, -103]) {
      expect(stringToLetter(letterToString(n, false))).toBe(n);
      expect(stringToLetter(letterToString(n, true))).toBe(n);
    }
  });

  it('formats words in ASCII and display modes', () => {
    expect(wordToAscii([1, 2, -1, -2])).toBe('abAB');
    expect(wordToAscii([])).toBe('');
    expect(wordToDisplay([])).toBe('ε');
    expect(wordToDisplay([1, 1, -2], 'case')).toBe('a²B');
    expect(wordToDisplay([1, 1, -2], 'inverse')).toBe('a²b⁻¹');
  });
});

describe('Free-Group Primitives', () => {
  it('freely reduces nested cancellations and empty words', () => {
    expect(freelyReduce([])).toEqual([]);
    expect(freelyReduce([1, 2, -2, -1])).toEqual([]);
    expect(freelyReduce([1, 2, -2, -1, 3])).toEqual([3]);
    expect(freelyReduce([1, -1, 2, -2, 3, -3])).toEqual([]);
  });

  it('cyclically reduces words cleanly', () => {
    expect(cyclicallyReduce([1, 2, -1])).toEqual([2]);
    expect(cyclicallyReduce([1, 2, 3, -2, -1])).toEqual([3]);
    expect(cyclicallyReduce([1, 2, 3, -1])).toEqual([2, 3]);
    expect(cyclicallyReduce([1, -1])).toEqual([]);
  });

  it('inverts and substitutes words accurately', () => {
    expect(invertWord([1, 2, -3])).toEqual([3, -2, -1]);
    expect(invertWord(invertWord([1, -2, 3]))).toEqual([1, -2, 3]);
    expect(
      substituteWord([1, 2, -1], { 1: [24], 2: [25] })
    ).toEqual([24, 25, -24]);
  });

  it('orders words with LenLex (a < A < b < B)', () => {
    expect(compareWordsLenLex([1], [-1])).toBeLessThan(0);
    expect(compareWordsLenLex([-1], [2])).toBeLessThan(0);
    expect(compareWordsLenLex([2], [-2])).toBeLessThan(0);
    expect(compareWordsLenLex([2, 2], [1, 1, 1])).toBeLessThan(0);
  });
});

describe('Parsers (matching Julia test/words.jl, presentations.jl, morphism.jl)', () => {
  it('parses words with powers, subscripts, parentheses, and commutators', () => {
    expect(parseWord('abc')).toEqual([1, 2, 3]);
    expect(parseWord('ABC')).toEqual([-1, -2, -3]);
    expect(parseWord('a^3')).toEqual([1, 1, 1]);
    expect(parseWord('a^-2')).toEqual([-1, -1]);
    expect(parseWord('a²')).toEqual([1, 1]);
    expect(parseWord('a⁻³')).toEqual([-1, -1, -1]);
    expect(parseWord('a^2b^-1C')).toEqual([1, 1, -2, -3]);
    expect(parseWord('a^0')).toEqual([]);
    expect(parseWord('a⁰')).toEqual([]);
    expect(parseWord('x12^2Y₃')).toEqual([336, 336, -103]);
    expect(parseWord('B(ab)^3')).toEqual([-2, 1, 2, 1, 2, 1, 2]);
    expect(parseWord('(Ab(ba)^-1)^2c')).toEqual([-1, 2, -1, -2, -1, 2, -1, -2, 3]);
    expect(parseWord('[ab,c]')).toEqual([1, 2, 3, -2, -1, -3]);
    expect(parseWord('[a,[b,c]]')).toEqual([1, 2, 3, -2, -3, -1, 3, 2, -3, -2]);
  });

  it('parses presentations including equations, commutators, and brackets', () => {
    expect(parsePresentation('a, b |')).toEqual({ generators: [1, 2], relators: [] });
    expect(parsePresentation('|')).toEqual({ generators: [], relators: [] });
    expect(parsePresentation('<a, b | aba = bab>')).toEqual({
      generators: [1, 2],
      relators: [[1, 2, 1, -2, -1, -2]],
    });
    expect(parsePresentation('a, b | [a, b], a^2')).toEqual({
      generators: [1, 2],
      relators: [
        [1, 2, -1, -2],
        [1, 1],
      ],
    });
    expect(parsePresentation('| ax, yg')).toEqual({
      generators: [1, 24, 25, 7],
      relators: [
        [1, 24],
        [25, 7],
      ],
    });
  });

  it('parses generator maps with commutators and identity symbols', () => {
    expect(parseGeneratorMap('a -> [x,y], b -> (xy)^2')).toEqual({
      1: [24, 25, -24, -25],
      2: [24, 25, 24, 25],
    });
    expect(parseGeneratorMap('a -> 1, b -> ε, c -> \\varepsilon')).toEqual({
      1: [],
      2: [],
      3: [],
    });
    expect(() => parseGeneratorMap('a -> ')).toThrow();
  });
});
