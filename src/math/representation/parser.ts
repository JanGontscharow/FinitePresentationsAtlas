import {
  isAsciiLetter,
  isSubscriptDigit,
  isSuperscriptDigit,
  stringToLetter,
  superscriptToInt,
} from './alphabet';
import type { GeneratorMap, RawPresentation, SignedWord } from './contracts';
import { concatWords, invertWord } from './freeGroup';

function isWhitespace(c: string): boolean {
  return c === ' ' || c === '\t' || c === '\n' || c === '\r';
}

function isAsciiDigit(c: string): boolean {
  const code = c.charCodeAt(0);
  return code >= 48 && code <= 57;
}

function appendPower(out: number[], atom: number[], exp: number): void {
  if (exp === 0) return;
  if (exp > 0) {
    for (let c = 0; c < exp; c++) {
      for (let i = 0; i < atom.length; i++) out.push(atom[i]);
    }
  } else {
    const inv = invertWord(atom);
    for (let c = 0; c < -exp; c++) {
      for (let i = 0; i < inv.length; i++) out.push(inv[i]);
    }
  }
}

function parseLetterToken(chars: string[], startIdx: number): [string, number] {
  let i = startIdx + 1;
  if (i < chars.length && isAsciiDigit(chars[i])) {
    while (i < chars.length && isAsciiDigit(chars[i])) i++;
  } else if (i < chars.length && isSubscriptDigit(chars[i])) {
    while (i < chars.length && isSubscriptDigit(chars[i])) i++;
  }
  return [chars.slice(startIdx, i).join(''), i];
}

function parseOptionalExponent(chars: string[], startIdx: number): [number, number] {
  let i = startIdx;
  while (i < chars.length && isWhitespace(chars[i])) i++;
  if (i >= chars.length) return [1, i];

  if (chars[i] === '^') {
    i++;
    if (i >= chars.length) throw new Error("Expected integer exponent after '^'");
    let sign = 1;
    if (chars[i] === '-') {
      sign = -1;
      i++;
    } else if (chars[i] === '+') {
      i++;
    }
    const numStart = i;
    while (i < chars.length && isAsciiDigit(chars[i])) i++;
    if (i === numStart) throw new Error("Expected integer exponent after '^'");
    const val = Number.parseInt(chars.slice(numStart, i).join(''), 10);
    return [sign * val, i];
  }

  if (chars[i] === '⁻' || isSuperscriptDigit(chars[i])) {
    const supStart = i;
    i++;
    while (i < chars.length && isSuperscriptDigit(chars[i])) i++;
    return [superscriptToInt(chars.slice(supStart, i).join('')), i];
  }

  return [1, i];
}

function parseAtom(chars: string[], i: number): [number[], number] {
  const c = chars[i];

  if (c === '(') {
    const [group, next] = parseProduct(chars, i + 1, [')']);
    if (next >= chars.length || chars[next] !== ')') {
      throw new Error("Missing closing ')' in word expression");
    }
    return [group, next + 1];
  }

  if (c === '[') {
    const [left, afterLeft] = parseProduct(chars, i + 1, [',']);
    if (left.length === 0) {
      throw new Error("Expected word before ',' in commutator expression");
    }
    if (afterLeft >= chars.length || chars[afterLeft] !== ',') {
      throw new Error("Missing ',' in commutator expression");
    }
    const [right, afterRight] = parseProduct(chars, afterLeft + 1, [']']);
    if (right.length === 0) {
      throw new Error("Expected word after ',' in commutator expression");
    }
    if (afterRight >= chars.length || chars[afterRight] !== ']') {
      throw new Error("Missing closing ']' in commutator expression");
    }
    const comm = concatWords(left, right, invertWord(left), invertWord(right));
    return [comm, afterRight + 1];
  }

  if (isAsciiLetter(c)) {
    const [token, next] = parseLetterToken(chars, i);
    return [[stringToLetter(token)], next];
  }

  throw new Error(`Unexpected token '${c}' at position ${i + 1} in word expression`);
}

function parseProduct(
  chars: string[],
  startIdx: number,
  stopChars: readonly string[]
): [number[], number] {
  const out: number[] = [];
  let i = startIdx;

  while (i < chars.length) {
    const c = chars[i];
    if (isWhitespace(c) || c === '*' || c === '·') {
      i++;
      continue;
    }
    if (stopChars.includes(c)) {
      return [out, i];
    }
    const [atom, afterAtom] = parseAtom(chars, i);
    const [exp, afterExp] = parseOptionalExponent(chars, afterAtom);
    appendPower(out, atom, exp);
    i = afterExp;
  }

  return [out, i];
}

/**
 * Parses a word expression supporting:
 * - ASCII case inverses (a, A), subscripts (a1, a₁), exponents (a^3, a^-2, a², a⁻³)
 * - Parentheses ((ab)^3), commutators ([a, b], [a, [b, c]])
 * - Identity tokens: "", "1", "ε", "\\varepsilon"
 */
export function parseWord(str: string): number[] {
  const trimmed = str.trim();
  if (
    trimmed === '' ||
    trimmed === '1' ||
    trimmed === 'ε' ||
    trimmed === '\\varepsilon'
  ) {
    return [];
  }
  const chars = Array.from(trimmed);
  const [vec, i] = parseProduct(chars, 0, []);
  let pos = i;
  while (pos < chars.length && isWhitespace(chars[pos])) pos++;
  if (pos < chars.length) {
    throw new Error(`Unexpected token '${chars[pos]}' in word '${str}'`);
  }
  return vec;
}

/**
 * Splits a string by top-level commas, respecting nested (...) and [...].
 */
export function splitTopLevelCommas(str: string): string[] {
  const chars = Array.from(str);
  const parts: string[] = [];
  let start = 0;
  let parens = 0;
  let brackets = 0;

  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (c === '(') parens++;
    else if (c === ')') parens--;
    else if (c === '[') brackets++;
    else if (c === ']') brackets--;
    else if (c === ',' && parens === 0 && brackets === 0) {
      parts.push(chars.slice(start, i).join('').trim());
      start = i + 1;
    }
  }
  parts.push(chars.slice(start).join('').trim());
  return parts;
}

function stripOuterBrackets(str: string): string {
  const t = str.trim();
  if (
    (t.startsWith('<') && t.endsWith('>')) ||
    (t.startsWith('〈') && t.endsWith('〉')) ||
    (t.startsWith('⟨') && t.endsWith('⟩'))
  ) {
    return t.slice(1, -1).trim();
  }
  return t;
}

/**
 * Parses a single relator or equation (e.g. "aba = bab" -> abaBAB, or "[a,b]" -> abAB).
 */
export function parseRelator(str: string): number[] {
  const trimmed = str.trim();
  if (trimmed === '') return [];
  const eqParts = trimmed.split('=');
  if (eqParts.length === 1) {
    return parseWord(trimmed);
  }
  if (eqParts.length === 2) {
    const lhs = parseWord(eqParts[0]);
    const rhs = parseWord(eqParts[1]);
    return concatWords(lhs, invertWord(rhs));
  }
  throw new Error(`Invalid equation '${str}': expected at most one '='`);
}

/**
 * Parses a finite presentation string, e.g.:
 * - "a, b | a^2, b^2, (ab)^3"
 * - "<a, b | aba = bab>"
 * - "| abAB" (infers generators from relators)
 * - "|" (trivial group)
 */
export function parsePresentation(str: string): RawPresentation {
  const cleaned = stripOuterBrackets(str);
  const pipeIndex = cleaned.indexOf('|');
  if (pipeIndex === -1) {
    throw new Error("Presentation must contain '|' separating generators and relators (e.g. 'a, b | abAB')");
  }
  if (cleaned.indexOf('|', pipeIndex + 1) !== -1) {
    throw new Error("Presentation must contain only one '|'");
  }

  const genPart = cleaned.slice(0, pipeIndex).trim();
  const relPart = cleaned.slice(pipeIndex + 1).trim();

  const relators: SignedWord[] = [];
  if (relPart.length > 0) {
    const rawRels = splitTopLevelCommas(relPart);
    for (const raw of rawRels) {
      if (raw.length === 0) continue;
      relators.push(parseRelator(raw));
    }
  }

  const generators: number[] = [];
  const seen = new Set<number>();
  if (genPart.length > 0) {
    const rawGens = splitTopLevelCommas(genPart);
    for (const raw of rawGens) {
      if (raw.length === 0) continue;
      const g = stringToLetter(raw);
      if (g < 0) {
        throw new Error(`Generator '${raw}' must be a lowercase positive generator name`);
      }
      if (!seen.has(g)) {
        seen.add(g);
        generators.push(g);
      }
    }
    // Validate all relator letters use declared generators
    for (const rel of relators) {
      for (const l of rel) {
        if (!seen.has(Math.abs(l))) {
          throw new Error(
            `Relator uses undeclared generator '${Math.abs(l)}'. Add it before '|'.`
          );
        }
      }
    }
  } else {
    // Infer generators in order of appearance
    for (const rel of relators) {
      for (const l of rel) {
        const g = Math.abs(l);
        if (!seen.has(g)) {
          seen.add(g);
          generators.push(g);
        }
      }
    }
  }

  return { generators, relators };
}

/**
 * Parses a generator mapping string, e.g. "a -> xy, b -> 1" or "a ↦ x^2, b ↦ [x, y]".
 */
export function parseGeneratorMap(str: string): GeneratorMap {
  const trimmed = str.trim();
  const mapping: GeneratorMap = {};
  if (trimmed === '') return mapping;

  const entries = splitTopLevelCommas(trimmed);
  for (const entry of entries) {
    if (entry.length === 0) {
      throw new Error('Mapping entries must not be empty');
    }
    const normalizedEntry = entry.replace('↦', '->');
    const parts = normalizedEntry.split('->');
    if (parts.length !== 2) {
      throw new Error(`Mapping entry '${entry}' must have the form 'generator -> word'`);
    }
    const genStr = parts[0].trim();
    const imgStr = parts[1].trim();
    if (genStr.length === 0) {
      throw new Error(`Missing generator name before '->' in '${entry}'`);
    }
    if (imgStr.length === 0) {
      throw new Error(
        `Missing image word after '->' in '${entry}' (use '1' or 'ε' for the identity word)`
      );
    }
    const gen = stringToLetter(genStr);
    if (gen < 0) {
      throw new Error(`Mapping key '${genStr}' must be a positive (lowercase) generator`);
    }
    if (gen in mapping) {
      throw new Error(`Generator '${genStr}' is mapped more than once`);
    }
    mapping[gen] = parseWord(imgStr);
  }

  return mapping;
}
