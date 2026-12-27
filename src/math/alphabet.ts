import type { SignedWord } from './contracts';

const SUBSCRIPTS = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉'] as const;
const SUPERSCRIPTS = ['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹'] as const;

const SUBSCRIPT_TO_DIGIT: Record<string, number> = Object.fromEntries(
  SUBSCRIPTS.map((c, i) => [c, i])
);
const SUPERSCRIPT_TO_DIGIT: Record<string, number> = Object.fromEntries(
  SUPERSCRIPTS.map((c, i) => [c, i])
);

export function isAsciiLetter(c: string): boolean {
  const code = c.charCodeAt(0);
  return (code >= 97 && code <= 122) || (code >= 65 && code <= 90);
}

export function isSubscriptDigit(c: string): boolean {
  return c in SUBSCRIPT_TO_DIGIT;
}

export function isSuperscriptDigit(c: string): boolean {
  return c in SUPERSCRIPT_TO_DIGIT;
}

export function intToSubscript(n: number): string {
  if (!Number.isInteger(n)) throw new Error(`Expected integer, got ${n}`);
  if (n === 0) return SUBSCRIPTS[0];
  const prefix = n < 0 ? '₋' : '';
  return (
    prefix +
    String(Math.abs(n))
      .split('')
      .map((d) => SUBSCRIPTS[Number(d)])
      .join('')
  );
}

export function intToSuperscript(n: number): string {
  if (!Number.isInteger(n)) throw new Error(`Expected integer, got ${n}`);
  if (n === 0) return SUPERSCRIPTS[0];
  const prefix = n < 0 ? '⁻' : '';
  return (
    prefix +
    String(Math.abs(n))
      .split('')
      .map((d) => SUPERSCRIPTS[Number(d)])
      .join('')
  );
}

export function subscriptToInt(s: string): number {
  if (s.length === 0) throw new Error('Subscript must not be empty');
  const chars = Array.from(s);
  let idx = 0;
  let isNeg = false;
  if (chars[0] === '₋') {
    isNeg = true;
    idx = 1;
  }
  if (idx >= chars.length) throw new Error('Subscript must contain digits');
  let num = 0;
  for (; idx < chars.length; idx++) {
    const d = SUBSCRIPT_TO_DIGIT[chars[idx]];
    if (d === undefined) {
      throw new Error(`Character '${chars[idx]}' is not a valid subscript digit`);
    }
    num = num * 10 + d;
  }
  return isNeg ? -num : num;
}

export function superscriptToInt(s: string): number {
  if (s.length === 0) throw new Error('Superscript must not be empty');
  const chars = Array.from(s);
  let idx = 0;
  let isNeg = false;
  if (chars[0] === '⁻') {
    isNeg = true;
    idx = 1;
  }
  if (idx >= chars.length) throw new Error('Superscript must contain digits');
  let num = 0;
  for (; idx < chars.length; idx++) {
    const d = SUPERSCRIPT_TO_DIGIT[chars[idx]];
    if (d === undefined) {
      throw new Error(`Character '${chars[idx]}' is not a valid superscript digit`);
    }
    num = num * 10 + d;
  }
  return isNeg ? -num : num;
}

/**
 * Maps 'a'-'z' to [1, 26] and 'A'-'Z' to [-1, -26].
 */
export function charToInt(c: string): number {
  if (c.length !== 1) throw new Error(`Expected single character, got '${c}'`);
  const code = c.charCodeAt(0);
  if (code >= 97 && code <= 122) {
    return code - 97 + 1;
  }
  if (code >= 65 && code <= 90) {
    return -(code - 65 + 1);
  }
  throw new Error(`Character '${c}' must be a-z or A-Z`);
}

/**
 * Maps 'a'-'z' to [1, 26], 'a1'-'z1' / 'a₁'-'z₁' to [27, 52], etc.,
 * and uppercase 'A'-'Z', 'A1'-'Z1' / 'A₁'-'Z₁' to negative inverses.
 */
export function stringToLetter(s: string): number {
  const chars = Array.from(s);
  if (chars.length === 0) throw new Error('Letter string must not be empty');
  if (chars.length === 1) return charToInt(chars[0]);

  const base = chars[0];
  if (!isAsciiLetter(base)) {
    throw new Error(`Generator '${s}' must start with a-z or A-Z`);
  }
  const suffix = chars.slice(1).join('');
  const idx = /^\d+$/.test(suffix) ? Number.parseInt(suffix, 10) : subscriptToInt(suffix);
  if (idx < 1) {
    throw new Error(`Subscript index in '${s}' must be >= 1`);
  }
  const lowerCode = base.toLowerCase().charCodeAt(0);
  const absLetter = lowerCode - 97 + 1;
  const value = absLetter + 26 * idx;
  return base === base.toLowerCase() ? value : -value;
}

/**
 * Maps non-zero integer letter to ASCII ('a', 'A', 'a1', 'A1') or Unicode subscript ('a₁', 'A₁').
 */
export function letterToString(n: number, unicodeSubscript = false): string {
  const absN = Math.abs(n);
  if (!Number.isInteger(n) || absN < 1) {
    throw new Error(`Letter index must be a non-zero integer, got ${n}`);
  }
  const block = Math.floor((absN - 1) / 26);
  const offset = (absN - 1) % 26;
  const baseCode = n > 0 ? 97 : 65;
  const letter = String.fromCharCode(baseCode + offset);
  if (block === 0) return letter;
  return unicodeSubscript ? `${letter}${intToSubscript(block)}` : `${letter}${block}`;
}

/**
 * Compact URL-safe ASCII encoding of a word (no exponents): e.g. [1, 2, -1, -2] -> "abAB".
 */
export function wordToAscii(w: SignedWord): string {
  if (w.length === 0) return '';
  let out = '';
  for (let i = 0; i < w.length; i++) {
    out += letterToString(w[i], false);
  }
  return out;
}

/**
 * Human-readable display of a word using run-length superscripts (e.g. a²b⁻¹ or a²B).
 */
export function wordToDisplay(
  w: SignedWord,
  style: 'case' | 'inverse' = 'case'
): string {
  if (w.length === 0) return 'ε';
  const runs: Array<[number, number]> = [];
  let cur = w[0];
  let count = 1;
  for (let i = 1; i < w.length; i++) {
    if (w[i] === cur) {
      count++;
    } else {
      runs.push([cur, count]);
      cur = w[i];
      count = 1;
    }
  }
  runs.push([cur, count]);

  return runs
    .map(([letter, run]) => {
      if (style === 'inverse') {
        const base = letterToString(Math.abs(letter), true);
        const signedRun = letter > 0 ? run : -run;
        return signedRun === 1 ? base : `${base}${intToSuperscript(signedRun)}`;
      }
      const sym = letterToString(letter, true);
      return run === 1 ? sym : `${sym}${intToSuperscript(run)}`;
    })
    .join('');
}
