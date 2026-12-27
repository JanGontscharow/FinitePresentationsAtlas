import type { GeneratorMap, SignedWord } from './contracts';

export const EMPTY_WORD: SignedWord = Object.freeze([]);

export function invertWord(w: SignedWord): number[] {
  const n = w.length;
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    out[i] = -w[n - 1 - i];
  }
  return out;
}

export function concatWords(...words: readonly SignedWord[]): number[] {
  let total = 0;
  for (let i = 0; i < words.length; i++) {
    total += words[i].length;
  }
  const out = new Array<number>(total);
  let pos = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    for (let j = 0; j < w.length; j++) {
      out[pos++] = w[j];
    }
  }
  return out;
}

export function powerWord(w: SignedWord, exp: number): number[] {
  if (exp === 0 || w.length === 0) return [];
  const base = exp > 0 ? w : invertWord(w);
  const count = Math.abs(exp);
  const out = new Array<number>(base.length * count);
  let pos = 0;
  for (let c = 0; c < count; c++) {
    for (let i = 0; i < base.length; i++) {
      out[pos++] = base[i];
    }
  }
  return out;
}

/**
 * Stack-based O(|w|) free reduction cancelling adjacent inverse pairs (x, -x).
 */
export function freelyReduce(w: SignedWord): number[] {
  const out: number[] = [];
  for (let i = 0; i < w.length; i++) {
    const l = w[i];
    if (out.length > 0 && out[out.length - 1] === -l) {
      out.pop();
    } else {
      out.push(l);
    }
  }
  return out;
}

/**
 * O(|w|) cyclic free reduction: freely reduce, then strip cancelling opposite ends.
 */
export function cyclicallyReduce(w: SignedWord): number[] {
  const reduced = freelyReduce(w);
  let lo = 0;
  let hi = reduced.length - 1;
  while (lo < hi && reduced[lo] === -reduced[hi]) {
    lo++;
    hi--;
  }
  if (lo > hi) return [];
  return lo === 0 && hi === reduced.length - 1 ? reduced : reduced.slice(lo, hi + 1);
}

export function wordsEqual(a: SignedWord, b: SignedWord): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * LenLex comparator matching FinitePresentations.jl (`lenlex` and `lt`):
 * Shorter words come first; equal lengths compare by abs(letter) ascending,
 * with positive before negative (a < A < b < B < c < C ...).
 * Returns -1 if v < w, 0 if v == w, +1 if v > w.
 */
export function compareWordsLenLex(v: SignedWord, w: SignedWord): number {
  if (v.length !== w.length) {
    return v.length < w.length ? -1 : 1;
  }
  for (let i = 0; i < v.length; i++) {
    const av = Math.abs(v[i]);
    const aw = Math.abs(w[i]);
    if (av !== aw) {
      return av < aw ? -1 : 1;
    }
    if (v[i] !== w[i]) {
      // Positive (+k) is smaller than negative (-k)
      return v[i] > w[i] ? -1 : 1;
    }
  }
  return 0;
}

export function lenlexLess(v: SignedWord, w: SignedWord): boolean {
  return compareWordsLenLex(v, w) < 0;
}

export function compareWordTuples(
  left: readonly SignedWord[],
  right: readonly SignedWord[]
): number {
  const minLen = Math.min(left.length, right.length);
  for (let i = 0; i < minLen; i++) {
    const cmp = compareWordsLenLex(left[i], right[i]);
    if (cmp !== 0) return cmp;
  }
  if (left.length !== right.length) {
    return left.length < right.length ? -1 : 1;
  }
  return 0;
}

export function tupleLess(
  left: readonly SignedWord[],
  right: readonly SignedWord[]
): boolean {
  return compareWordTuples(left, right) < 0;
}

export function wordTuplesEqual(
  left: readonly SignedWord[],
  right: readonly SignedWord[]
): boolean {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) {
    if (!wordsEqual(left[i], right[i])) return false;
  }
  return true;
}

export function rotateWord(w: SignedWord, startIdx: number): number[] {
  const n = w.length;
  if (n === 0) return [];
  const shift = ((startIdx % n) + n) % n;
  if (shift === 0) return Array.from(w);
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    out[i] = w[(shift + i) % n];
  }
  return out;
}

/**
 * Applies a 0-indexed signed permutation where `perm[g - 1]` is the signed image
 * of positive generator `g` (1..rank).
 */
export function applySignedPermutation(
  w: SignedWord,
  perm: readonly number[]
): number[] {
  const out = new Array<number>(w.length);
  for (let i = 0; i < w.length; i++) {
    const letter = w[i];
    const mapped = perm[Math.abs(letter) - 1];
    out[i] = letter > 0 ? mapped : -mapped;
  }
  return out;
}

/**
 * Substitutes each letter in `w` according to `map` (which maps positive generator
 * indices to target words) and returns the freely reduced image.
 */
export function substituteWord(w: SignedWord, map: GeneratorMap): number[] {
  const out: number[] = [];
  for (let i = 0; i < w.length; i++) {
    const letter = w[i];
    const absGen = Math.abs(letter);
    const img = map[absGen];
    if (img === undefined) {
      throw new Error(`Generator ${absGen} is missing from generator map`);
    }
    if (letter > 0) {
      for (let j = 0; j < img.length; j++) {
        const l = img[j];
        if (out.length > 0 && out[out.length - 1] === -l) {
          out.pop();
        } else {
          out.push(l);
        }
      }
    } else {
      for (let j = img.length - 1; j >= 0; j--) {
        const l = -img[j];
        if (out.length > 0 && out[out.length - 1] === -l) {
          out.pop();
        } else {
          out.push(l);
        }
      }
    }
  }
  return out;
}

/**
 * Left conjugation u * w * u^-1 (matches PLAN.md and FinitePresentations.jl).
 */
export function conjugateWord(w: SignedWord, u: SignedWord): number[] {
  return freelyReduce(concatWords(u, w, invertWord(u)));
}

export function commutatorWord(u: SignedWord, v: SignedWord): number[] {
  return freelyReduce(concatWords(u, v, invertWord(u), invertWord(v)));
}

/**
 * Generates all 2^r * r! elements of the hyperoctahedral group B_r (for small r).
 * Each element is a 0-indexed array of length r mapping generator i+1 -> perm[i].
 */
export function generateHyperoctahedralGroup(rank: number): number[][] {
  if (rank === 0) return [[]];
  const result: number[][] = [];
  const used = new Array<boolean>(rank).fill(false);
  const current = new Array<number>(rank);

  function backtrack(pos: number): void {
    if (pos === rank) {
      result.push(current.slice());
      return;
    }
    for (let g = 1; g <= rank; g++) {
      if (used[g - 1]) continue;
      used[g - 1] = true;
      current[pos] = g;
      backtrack(pos + 1);
      current[pos] = -g;
      backtrack(pos + 1);
      used[g - 1] = false;
    }
  }

  backtrack(0);
  return result;
}
