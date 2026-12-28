import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeAlexanderPolynomials } from '../src/math/invariants/alexander';
import {
  buildStandardPresentation,
  decodeStandardId,
  flattenStandardPresentation,
} from '../src/math/representation/standardId';
import { generateGlobalEnumeration } from '../src/math/enumeration/enumerate';
import {
  countHomomorphisms,
  getReferenceFiniteGroup,
  type FiniteGroup,
} from '../src/math/invariants/finiteGroups';
import {
  computeDecidableInvariants,
  detectInvariantConflicts,
} from '../src/math/invariants/invariants';
import {
  computeExponentPCentralSeries,
  computeExponentPCentralSeriesForPrime,
  computeLcsFactor2,
  isPrimitiveInF2,
} from '../src/math/invariants/nilpotentQuotient';
import { standardizePresentation } from '../src/math/enumeration/standardize';
import { parsePresentation } from '../src/math/representation/parser';
import { computeSampleStatistics } from '../src/math/graph/statistics';
import {
  computeIndex2SubgroupInvariants,
  computeLowIndexSnSubgroupInvariants,
  computeMetabelianQuotient,
} from '../src/math/invariants/subgroups';
import {
  deserializeCertificate,
  StaticJsonGraphStore,
  type ConnectionsFileSchema,
} from '../src/storage/staticJsonStore';

function norm(expr: string) {
  return standardizePresentation(parsePresentation(expr)).standard;
}

/**
 * Naive brute-force Hom/Epi counter over Q^r (for differential testing of the
 * Aut(Q) orbit-stabilizer search).
 */
function bruteForceHomCount(
  expr: string,
  group: FiniteGroup
): { homCount: number; epiCount: number } {
  const cp = norm(expr);
  const flat = flattenStandardPresentation(cp);
  const r = flat.generators.length;
  const { order, mul, inv } = group;
  const assigned = new Uint8Array(r);
  let homCount = 0;
  let epiCount = 0;

  function generates(): boolean {
    if (r === 0) return false;
    const seen = new Uint8Array(order);
    const q = [0];
    seen[0] = 1;
    let head = 0;
    while (head < q.length) {
      const cur = q[head++];
      for (let i = 0; i < r; i++) {
        const nxt = mul[cur * order + assigned[i]];
        if (!seen[nxt]) {
          seen[nxt] = 1;
          q.push(nxt);
        }
      }
    }
    return q.length === order;
  }

  function dfs(d: number): void {
    if (d === r) {
      for (const rel of flat.relators) {
        let acc = 0;
        for (const l of rel) {
          const e = l > 0 ? assigned[l - 1] : inv[assigned[-l - 1]];
          acc = mul[acc * order + e];
        }
        if (acc !== 0) return;
      }
      homCount++;
      if (generates()) epiCount++;
      return;
    }
    for (let v = 0; v < order; v++) {
      assigned[d] = v;
      dfs(d + 1);
    }
  }
  dfs(0);
  return { homCount, epiCount };
}

describe('Reference Finite Groups & Homomorphism Counts', () => {
  const expectedGroups: Array<[string, number, number]> = [
    ['S3', 6, 6],
    ['D8', 8, 8],
    ['Q8', 8, 24],
    ['D10', 10, 20],
    ['A4', 12, 24],
    ['Dic3', 12, 12],
    ['D14', 14, 42],
    ['F20', 20, 20],
    ['C7xC3', 21, 42],
    ['S4', 24, 24],
    ['SL2_3', 24, 24],
    ['A5', 60, 120],
    ['PSL2_7', 168, 336],
  ];

  it('satisfies exact group axioms and |Aut(Q)| for every reference group', () => {
    for (const [name, order, autOrder] of expectedGroups) {
      const g = getReferenceFiniteGroup(name);
      expect(g.order).toBe(order);
      expect(g.automorphisms.length).toBe(autOrder);

      // Identity & inverse axioms
      for (let a = 0; a < order; a++) {
        expect(g.mul[0 * order + a]).toBe(a);
        expect(g.mul[a * order + 0]).toBe(a);
        expect(g.mul[a * order + g.inv[a]]).toBe(0);
        expect(g.mul[g.inv[a] * order + a]).toBe(0);
      }

      // Associativity (exhaustive for order <= 24, sampled for larger groups)
      const step = order <= 24 ? 1 : order <= 60 ? 5 : 13;
      for (let a = 0; a < order; a += step) {
        for (let b = 0; b < order; b += step) {
          for (let c = 0; c < order; c += step) {
            const ab = g.mul[a * order + b];
            const bc = g.mul[b * order + c];
            expect(g.mul[ab * order + c]).toBe(g.mul[a * order + bc]);
          }
        }
      }

      // Every automorphism is a bijection preserving multiplication
      const autStep = order <= 60 ? step : 19;
      for (const aut of g.automorphisms) {
        const seen = new Uint8Array(order);
        for (let a = 0; a < order; a++) seen[aut[a]] = 1;
        expect(seen.reduce((s, x) => s + x, 0)).toBe(order);
        for (let a = 0; a < order; a += autStep) {
          for (let b = 0; b < order; b += autStep) {
            expect(aut[g.mul[a * order + b]]).toBe(
              g.mul[aut[a] * order + aut[b]]
            );
          }
        }
      }
    }
  });

  it('matches brute-force |Hom(G, Q)| and |Epi(G, Q)| exactly across ranks 0..3', () => {
    const cases = [
      '|',
      'a | a^2',
      'a, b | a^2 b^2',
      'a, b | abab',
      'a, b | aba = bab',
      'a, b | a^2, b^3, (ab)^5',
      'a, b, c | a^2 b^2 c^2',
    ];
    const groups = ['S3', 'D8', 'Q8', 'A4', 'Dic3'];
    for (const expr of cases) {
      const cp = norm(expr);
      for (const gName of groups) {
        if (cp.rank === 3 && gName !== 'S3' && gName !== 'D8' && gName !== 'Q8') {
          continue;
        }
        const g = getReferenceFiniteGroup(gName);
        const fast = countHomomorphisms(cp, g);
        const brute = bruteForceHomCount(expr, g);
        expect(fast.homCount, `${expr} -> ${gName} hom`).toBe(brute.homCount);
        expect(fast.epiCount, `${expr} -> ${gName} epi`).toBe(brute.epiCount);
      }
    }
  });

  it('breaks the perfect-group blind spot (distinguishes A_5 from trivial group)', () => {
    const a5 = norm('a, b | a^2, b^3, (ab)^5');
    const triv = decodeStandardId('0');

    const invA5 = computeDecidableInvariants(a5);
    const invTriv = computeDecidableInvariants(triv);

    expect(
      invA5.find((r) => r.property === 'perfect')?.status
    ).toBe('ProvenTrue');
    expect(
      invA5.find((r) => r.property === 'trivial')?.status
    ).toBe('ProvenFalse');
    expect(
      invA5.find((r) => r.property === 'abelian')?.status
    ).toBe('ProvenFalse');
    expect(
      invA5.find((r) => r.property === 'nilpotent')?.status
    ).toBe('ProvenFalse');
    expect(
      invA5.find((r) => r.property === 'solvable')?.status
    ).toBe('ProvenFalse');

    const conflicts = detectInvariantConflicts(invA5, invTriv);
    expect(conflicts.length).toBeGreaterThan(0);
  });

  it('computes exact PSL(2, 7) homomorphism/epimorphism counts and detects perfect Δ(2,3,7)', () => {
    const psl = getReferenceFiniteGroup('PSL2_7');
    const tri237 = norm('a, b | a^2, b^3, (ab)^7');
    const a5 = norm('a, b | a^2, b^3, (ab)^5');
    const f2 = decodeStandardId('1~1');
    const triv = decodeStandardId('0');

    expect(countHomomorphisms(tri237, psl)).toMatchObject({
      homCount: 337,
      epiCount: 336,
    });
    expect(countHomomorphisms(a5, psl)).toMatchObject({
      homCount: 1,
      epiCount: 0,
    });
    expect(countHomomorphisms(f2, psl)).toMatchObject({
      homCount: 168 * 168,
      epiCount: 19152,
    });
    expect(countHomomorphisms(triv, psl)).toMatchObject({
      homCount: 1,
      epiCount: 0,
    });

    // Δ(2,3,7) is perfect and has NO A_5 quotient, so PSL(2,7) is what proves it non-trivial & non-solvable!
    const inv237 = computeDecidableInvariants(tri237);
    expect(inv237.find((r) => r.property === 'perfect')?.status).toBe('ProvenTrue');
    expect(inv237.find((r) => r.property === 'trivial')?.status).toBe('ProvenFalse');
    expect(inv237.find((r) => r.property === 'solvable')?.status).toBe('ProvenFalse');
    expect(
      detectInvariantConflicts(inv237, computeDecidableInvariants(triv)).length
    ).toBeGreaterThan(0);
    expect(
      detectInvariantConflicts(inv237, computeDecidableInvariants(a5)).some(
        (c) => c.property === 'hom_counts'
      )
    ).toBe(true);

    // Exhaustive associativity check on PSL(2,7) (all 168^3 = 4,741,632 triples)
    // and brute-force Hom/Epi parity on rank 1 & 2
    const n = psl.order;
    const mul = psl.mul;
    let assocErrors = 0;
    for (let a = 0; a < n; a++) {
      const aOff = a * n;
      for (let b = 0; b < n; b++) {
        const abOff = mul[aOff + b] * n;
        const bOff = b * n;
        for (let c = 0; c < n; c++) {
          if (mul[abOff + c] !== mul[aOff + mul[bOff + c]]) {
            assocErrors++;
          }
        }
      }
    }
    expect(assocErrors).toBe(0);
    for (const expr of ['a | a^7', 'a, b | a^2 b^2', 'a, b | aba = bab']) {
      const fast = countHomomorphisms(norm(expr), psl);
      const brute = bruteForceHomCount(expr, psl);
      expect(fast.homCount).toBe(brute.homCount);
      expect(fast.epiCount).toBe(brute.epiCount);
    }
  });
});

describe('Lower Central Series (γ₂/γ₃) & Lower Exponent-p Central Series (p=2,3,5)', () => {
  it('computes exact γ₂(G)/γ₃(G) across classic nilpotent, metabelian, and free groups', () => {
    expect(computeLcsFactor2(decodeStandardId('0'))?.formatted).toBe('0');
    expect(computeLcsFactor2(decodeStandardId('1'))?.formatted).toBe('0');
    expect(computeLcsFactor2(decodeStandardId('1~1'))?.formatted).toBe('Z');
    expect(computeLcsFactor2(norm('a, b, c |'))?.formatted).toBe('Z^3');
    expect(computeLcsFactor2(norm('a, b | abAB'))?.formatted).toBe('0');
    expect(
      computeLcsFactor2(norm('a, b, c | abAB C, acAC, bcBC'))?.formatted
    ).toBe('Z');

    // Q_8 and D_8 in both presentations
    expect(computeLcsFactor2(norm('i, j | i^4, i^2J^2, jiJi'))?.formatted).toBe('Z/2Z');
    expect(computeLcsFactor2(norm('x, y | xyxY, yxyX'))?.formatted).toBe('Z/2Z');
    expect(computeLcsFactor2(norm('r, s | r^4, s^2, srsr'))?.formatted).toBe('Z/2Z');
    expect(computeLcsFactor2(norm('x, y | x^2, y^2, (xy)^4'))?.formatted).toBe('Z/2Z');

    // S_3 has gamma_2 = gamma_3 = A_3
    expect(computeLcsFactor2(norm('a, b | a^3, b^2, abab'))?.formatted).toBe('0');

    // Klein bottle in both presentations
    expect(computeLcsFactor2(norm('a, b | a^2 b^2'))?.formatted).toBe('Z/2Z');
    expect(computeLcsFactor2(norm('a, b | abAb'))?.formatted).toBe('Z/2Z');

    // Baumslag-Solitar BS(1,2) vs BS(2,4)
    expect(computeLcsFactor2(norm('a, b | abABB'))?.formatted).toBe('0');
    expect(computeLcsFactor2(norm('a, b | a b^2 A B^4'))?.formatted).toBe('Z/2Z');

    // Crucial Hall-quadratic-term check: <a,b,c | abc, ABC> ~= Z^2 (abelian!),
    // because (abc)(ABC) = [a,b][a,c][b,c] != 1 in F_2 despite b^(1)=b^(2)=0.
    expect(computeLcsFactor2(norm('a, b, c | abc, ABC'))?.formatted).toBe('0');

    // Non-trivial gamma_2/gamma_3 proves non-abelian; infinite proves non-finite
    const invHeis = computeDecidableInvariants(
      norm('a, b, c | abAB C, acAC, bcBC')
    );
    expect(invHeis.find((r) => r.property === 'lcs_2')?.value).toBe('Z');
    expect(invHeis.find((r) => r.property === 'abelian')?.status).toBe('ProvenFalse');
    expect(invHeis.find((r) => r.property === 'finite')?.status).toBe('ProvenFalse');
  });

  it('computes exact lower exponent-p central series (p=2,3,5) and distinguishes beyond Ab + γ₂/γ₃', () => {
    expect(computeExponentPCentralSeries(decodeStandardId('0'))?.formatted).toBe(
      'p=2:(0,0); p=3:(0,0); p=5:(0,0)'
    );
    expect(computeExponentPCentralSeries(decodeStandardId('1'))?.formatted).toBe(
      'p=2:(1,1); p=3:(1,1); p=5:(1,1)'
    );
    expect(computeExponentPCentralSeries(decodeStandardId('1~1'))?.formatted).toBe(
      'p=2:(2,3); p=3:(2,3); p=5:(2,3)'
    );
    expect(computeExponentPCentralSeries(norm('a, b | abAB'))?.formatted).toBe(
      'p=2:(2,2); p=3:(2,2); p=5:(2,2)'
    );

    // C_6 in 1-gen and 2-gen presentations must match identically
    const c6a = computeExponentPCentralSeries(norm('a | a^6'))?.formatted;
    const c6b = computeExponentPCentralSeries(norm('a, b | a^2, b^3, abAB'))?.formatted;
    expect(c6a).toBe('p=2:(1,0); p=3:(1,0); p=5:(0,0)');
    expect(c6b).toBe(c6a);

    // D_8 and Q_8
    expect(
      computeExponentPCentralSeries(norm('r, s | r^4, s^2, srsr'))?.formatted
    ).toBe('p=2:(2,1); p=3:(0,0); p=5:(0,0)');
    expect(
      computeExponentPCentralSeries(norm('x, y | xyxY, yxyX'))?.formatted
    ).toBe('p=2:(2,1); p=3:(0,0); p=5:(0,0)');

    // G_A vs G_B share identical G^ab = Z x Z/4Z AND identical γ₂/γ₃ = Z/4Z,
    // yet split cleanly at exponent-2 class 2: p=2:(2,2) vs p=2:(2,3)!
    const gA = norm('a, b | a^4 B A b a, abABabABabABabAB');
    const gB = norm('a, b | a^4, abABabABabABabAB');
    expect(computeLcsFactor2(gA)?.formatted).toBe('Z/4Z');
    expect(computeLcsFactor2(gB)?.formatted).toBe('Z/4Z');
    expect(computeExponentPCentralSeriesForPrime(gA, 2)?.dims).toEqual([2, 2]);
    expect(computeExponentPCentralSeriesForPrime(gB, 2)?.dims).toEqual([2, 3]);
    expect(
      detectInvariantConflicts(
        computeDecidableInvariants(gA),
        computeDecidableInvariants(gB)
      ).some((c) => c.property === 'p_central_series')
    ).toBe(true);
  });

  it('respects high-rank guardrails and rejects non-prime moduli cleanly', () => {
    const highRank = decodeStandardId(
      Array.from({ length: 21 }, () => '1').join('~')
    );
    expect(computeLcsFactor2(highRank)).toBeNull();
    expect(computeExponentPCentralSeriesForPrime(highRank, 2)).toBeNull();
    expect(computeExponentPCentralSeries(highRank)).toBeNull();

    const z = decodeStandardId('1');
    expect(() => computeExponentPCentralSeriesForPrime(z, 1)).toThrow(RangeError);
    expect(() => computeExponentPCentralSeriesForPrime(z, 4)).toThrow(RangeError);
    expect(() => computeExponentPCentralSeriesForPrime(z, -2)).toThrow(RangeError);
  });

  it('matches independent BFS normal-closure oracle in F/P_2(F) and resists adversarial Tietze moves', () => {
    // Direct BFS normal-closure oracle inside the finite group E = F / P_2(F)
    const oracleP2 = (expr: string, p: number): [number, number] => {
      const cp = norm(expr);
      const flat = flattenStandardPresentation(cp);
      const r = flat.generators.length;
      const numPairs = (r * (r - 1)) / 2;
      const p2 = p * p;
      const totalSize = Math.pow(p2, r) * Math.pow(p, numPairs);

      const encode = (a: number[], b: number[]) => {
        let idx = 0;
        for (let i = 0; i < r; i++) idx = idx * p2 + (((a[i] % p2) + p2) % p2);
        for (let i = 0; i < numPairs; i++) idx = idx * p + (((b[i] % p) + p) % p);
        return idx;
      };
      const decode = (idx: number) => {
        const b = new Array<number>(numPairs);
        for (let i = numPairs - 1; i >= 0; i--) {
          b[i] = idx % p;
          idx = Math.floor(idx / p);
        }
        const a = new Array<number>(r);
        for (let i = r - 1; i >= 0; i--) {
          a[i] = idx % p2;
          idx = Math.floor(idx / p2);
        }
        return { a, b };
      };
      const mulElem = (uIdx: number, vIdx: number) => {
        const u = decode(uIdx);
        const v = decode(vIdx);
        const a = Array.from({ length: r }, (_, i) => (u.a[i] + v.a[i]) % p2);
        const b = new Array<number>(numPairs);
        let pos = 0;
        for (let i = 0; i < r; i++) {
          for (let j = i + 1; j < r; j++) {
            b[pos] = (((u.b[pos] + v.b[pos] - u.a[j] * v.a[i]) % p) + p) % p;
            pos++;
          }
        }
        return encode(a, b);
      };
      const invElem = (uIdx: number) => {
        const u = decode(uIdx);
        const a = u.a.map((x) => (p2 - x) % p2);
        const b = new Array<number>(numPairs);
        let pos = 0;
        for (let i = 0; i < r; i++) {
          for (let j = i + 1; j < r; j++) {
            b[pos] = (((-u.b[pos] - u.a[j] * u.a[i]) % p) + p) % p;
            pos++;
          }
        }
        return encode(a, b);
      };

      const genPos: number[] = [];
      const genNeg: number[] = [];
      for (let g = 0; g < r; g++) {
        const a = new Array<number>(r).fill(0);
        const b = new Array<number>(numPairs).fill(0);
        a[g] = 1;
        genPos.push(encode(a, b));
        a[g] = p2 - 1;
        genNeg.push(encode(a, b));
      }

      const inK = new Uint8Array(totalSize);
      const q: number[] = [0];
      inK[0] = 1;
      const add = (el: number) => {
        if (!inK[el]) {
          inK[el] = 1;
          q.push(el);
        }
      };
      for (const rel of flat.relators) {
        let cur = 0;
        for (const l of rel) {
          cur = mulElem(cur, l > 0 ? genPos[l - 1] : genNeg[-l - 1]);
        }
        add(cur);
      }
      let head = 0;
      while (head < q.length) {
        const cur = q[head++];
        for (let g = 0; g < r; g++) {
          add(mulElem(mulElem(genNeg[g], cur), genPos[g]));
          add(mulElem(mulElem(genPos[g], cur), genNeg[g]));
        }
        const len = q.length;
        for (let i = 0; i < len; i++) {
          add(mulElem(cur, q[i]));
          add(mulElem(q[i], cur));
        }
        add(invElem(cur));
      }
      let kCapP1 = 0;
      for (const el of q) {
        if (decode(el).a.every((x) => x % p === 0)) kCapP1++;
      }
      const sizeP1 = Math.pow(p, r + numPairs);
      const d1 = Math.round(
        Math.log((totalSize / sizeP1) / (q.length / kCapP1)) / Math.log(p)
      );
      const d2 = Math.round(Math.log(sizeP1 / kCapP1) / Math.log(p));
      return [d1, d2];
    };

    const oracleCases: Array<[string, number]> = [
      ['a, b | a^2 b^2', 2],
      ['a, b | a^4 B A b a, abABabABabABabAB', 2],
      ['a, b | a^6 b^4, a^9 b^6 a b A B', 2],
      ['a, b | a^6 b^4, a^9 b^6 a b A B', 3],
      ['a, b, c | a^2 b^2 c^2, a^4 b^2 a c A C', 2],
      ['a, b, c | a b c, C B A', 2],
    ];
    for (const [expr, p] of oracleCases) {
      expect(
        computeExponentPCentralSeriesForPrime(norm(expr), p)?.dims,
        `oracle mismatch for ${expr} (p=${p})`
      ).toEqual(oracleP2(expr, p));
    }

    // Adversarial multi-relator torsion presentations: verify Tietze-equivalent forms agree
    const base = norm('a, b, c | a^6 b^4, a^9 b^6 a b A B');
    // T1 (multiply relator 1 by inverse of relator 2) + T3 (add redundant generator d = a b)
    const mutated = norm(
      'a, b, c, d | a^6 b^4 B A b a B^6 A^9, a^9 b^6 a b A B, D a b'
    );
    expect(computeLcsFactor2(mutated)?.formatted).toBe(
      computeLcsFactor2(base)?.formatted
    );
    expect(computeExponentPCentralSeries(mutated)?.formatted).toBe(
      computeExponentPCentralSeries(base)?.formatted
    );
  });

  it('decides Whitehead primitivity in F_2 and distinguishes Baumslag-Gersten from Z', () => {
    expect(isPrimitiveInF2([1])).toBe(true);
    expect(isPrimitiveInF2([1, 2])).toBe(true);
    expect(isPrimitiveInF2([1, 1, 2, 1, 1, 1, 2])).toBe(true); // a^2 b a^3 b
    expect(isPrimitiveInF2([1, 2, -1, -2])).toBe(false); // [a, b]
    expect(isPrimitiveInF2([1, 1, 2, 2])).toBe(false); // a^2 b^2
    expect(() => isPrimitiveInF2([1, 3])).toThrow(RangeError);

    // Baumslag-Gersten group 2_aabaBAbAB has G^ab = Z, Delta(t) = 1, all finite quotients cyclic,
    // yet Whitehead primitivity proves it is NON-ABELIAN and thus non-isomorphic to Z!
    const z = decodeStandardId('1');
    const bg = decodeStandardId('2_aabaBAbAB');
    const invZ = computeDecidableInvariants(z);
    const invBg = computeDecidableInvariants(bg);

    expect(invBg.find((r) => r.property === 'abelian')?.status).toBe('ProvenFalse');
    expect(invBg.find((r) => r.property === 'abelian')?.proofMethod).toBe(
      'whitehead_primitivity_f2'
    );
    expect(
      detectInvariantConflicts(invZ, invBg).some((c) => c.property === 'abelian')
    ).toBe(true);

    // A primitive 2-generator 1-relator presentation of Z is recognized as ProvenTrue abelian
    const zPrim = norm('a, b | a^2 b a^3 b');
    expect(
      computeDecidableInvariants(zPrim).find((r) => r.property === 'abelian')?.status
    ).toBe('ProvenTrue');
    expect(
      detectInvariantConflicts(invZ, computeDecidableInvariants(zPrim))
    ).toEqual([]);
  });
});

describe('Alexander Polynomials (Fox Calculus)', () => {
  it('computes exact canonical Alexander polynomials for knots, BS(m,n), and surfaces', () => {
    // Z
    expect(computeAlexanderPolynomials(decodeStandardId('1'))?.formatted).toBe('1');
    // Trefoil / B_3 in both presentations
    expect(computeAlexanderPolynomials(norm('a, b | aba = bab'))?.formatted).toBe(
      't^2 - t + 1'
    );
    expect(computeAlexanderPolynomials(norm('u, v | u^2 = v^3'))?.formatted).toBe(
      't^2 - t + 1'
    );
    // Figure-eight knot group
    expect(
      computeAlexanderPolynomials(norm('a, b | a b A B a = b A B a b'))?.formatted
    ).toBe('t^2 - 3t + 1');

    // Baumslag-Solitar groups BS(1,2) vs BS(2,3) (both Ab = Z!)
    const bs12 = norm('a, b | a b A B^2');
    const bs12Inv = norm('a, b | A b a B^2'); // t <-> t^-1 orientation flip!
    const bs23 = norm('a, b | a b^2 A B^3');
    const p12 = computeAlexanderPolynomials(bs12)?.formatted;
    const p12Inv = computeAlexanderPolynomials(bs12Inv)?.formatted;
    const p23 = computeAlexanderPolynomials(bs23)?.formatted;

    expect(p12).toBe('t - 2');
    expect(p12Inv).toBe(p12); // Invariant under t <-> t^-1!
    expect(p23).toBe('2t - 3');
    expect(
      detectInvariantConflicts(
        computeDecidableInvariants(bs12),
        computeDecidableInvariants(bs23)
      ).some((c) => c.property === 'alexander_polynomial')
    ).toBe(true);

    // Klein bottle vs Z * C_2 (both Ab = Z x Z/2Z!)
    expect(computeAlexanderPolynomials(decodeStandardId('2_aabb'))?.formatted).toBe(
      't + 1'
    );
    expect(computeAlexanderPolynomials(decodeStandardId('2_abab'))?.formatted).toBe(
      '2'
    );

    // Returns null when b_1 != 1
    expect(computeAlexanderPolynomials(decodeStandardId('2_abAB'))).toBeNull();
    expect(computeAlexanderPolynomials(decodeStandardId('1_aa'))).toBeNull();

    // Multi-polynomial (Delta_1, Delta_2): simultaneous t <-> t^-1 & rank independence
    const multi1 = norm('a, b, c | a b A B^2, a c A C^2');
    const multi1Flip = norm('a, b, c | A b a B^2, A c a C^2');
    const multi1Redundant = norm('a, b, c, d | a b A B^2, a c A C^2, d^2, d^3');
    const rMulti = computeAlexanderPolynomials(multi1);
    expect(rMulti?.formatted).toBe('Δ1=t^2 - 4t + 4; Δ2=t - 2');
    expect(computeAlexanderPolynomials(multi1Flip)?.formatted).toBe(rMulti?.formatted);
    expect(computeAlexanderPolynomials(multi1Redundant)?.formatted).toBe(rMulti?.formatted);
  });
});

describe('Low-Index Subgroup Abelianizations & Metabelian Quotients', () => {
  it('computes exact subgroup abelianizations and distinguishes D_8 vs Q_8', () => {
    const s3 = norm('a, b | a^3, b^2, abab');
    expect(computeIndex2SubgroupInvariants(s3)?.formatted).toBe('[Z/3Z]');
    expect(computeLowIndexSnSubgroupInvariants(s3, 3)?.formatted).toBe('[Z/2Z, c=3]');
    expect(computeLowIndexSnSubgroupInvariants(s3, 4)?.formatted).toBe('none');
    expect(computeMetabelianQuotient(s3)?.derivedAbelianization.formatted).toBe(
      'Z/3Z'
    );

    const a4 = norm('a, b | a^3, b^2, (ab)^3');
    expect(computeIndex2SubgroupInvariants(a4)?.formatted).toBe('none');
    expect(computeLowIndexSnSubgroupInvariants(a4, 3)?.formatted).toBe(
      '[Z/2Z x Z/2Z]'
    );
    expect(computeLowIndexSnSubgroupInvariants(a4, 4)?.formatted).toBe(
      '[Z/3Z, c=4]'
    );
    expect(computeMetabelianQuotient(a4)?.derivedAbelianization.formatted).toBe(
      'Z/2Z x Z/2Z'
    );

    // D_8 vs Q_8 share Ab = Z/2Z x Z/2Z, split cleanly at index 2!
    const d8 = norm('r, s | r^4, s^2, srsr');
    const q8 = norm('i, j | i^4, i^2J^2, jiJi');
    expect(computeIndex2SubgroupInvariants(d8)?.formatted).toBe(
      '2×[Z/2Z x Z/2Z]; [Z/4Z]'
    );
    expect(computeIndex2SubgroupInvariants(q8)?.formatted).toBe('3×[Z/4Z]');
    expect(
      detectInvariantConflicts(
        computeDecidableInvariants(d8),
        computeDecidableInvariants(q8)
      ).some((c) => c.property === 'subgroups_idx2')
    ).toBe(true);
  });

  it('proves finiteness false when metabelian quotient G\'/G\'\' is infinite', () => {
    // Euclidean (2,3,6) triangle group: Ab = Z/6Z (finite!), but G' = Z^2 (infinite!)
    const tri236 = norm('a, b | a^2, b^3, (ab)^6');
    const meta = computeMetabelianQuotient(tri236);
    expect(meta?.derivedAbelianization.formatted).toBe('Z^2');

    const inv = computeDecidableInvariants(tri236);
    expect(inv.find((r) => r.property === 'finite')?.status).toBe('ProvenFalse');
    expect(inv.find((r) => r.property === 'abelian')?.status).toBe('ProvenFalse');
  });

  it('classifies rank-1 presentations completely (Z, finite cyclic, and rank-1 trivial)', () => {
    const invZ = computeDecidableInvariants(decodeStandardId('1'));
    expect(invZ.find((r) => r.property === 'abelian')?.status).toBe('ProvenTrue');
    expect(invZ.find((r) => r.property === 'nilpotent')?.status).toBe('ProvenTrue');
    expect(invZ.find((r) => r.property === 'solvable')?.status).toBe('ProvenTrue');
    expect(invZ.find((r) => r.property === 'finite')?.status).toBe('ProvenFalse');

    const invTriv1 = computeDecidableInvariants(norm('a | a^2, a^3'));
    expect(invTriv1.find((r) => r.property === 'trivial')?.status).toBe('ProvenTrue');
    expect(invTriv1.find((r) => r.property === 'finite')?.value).toBe('1');
    expect(invTriv1.find((r) => r.property === 'has_finite_index_subgroup')?.status).toBe('ProvenFalse');
    expect(invTriv1.find((r) => r.property === 'finite_exponent')?.status).toBe('ProvenTrue');

    const invC2 = computeDecidableInvariants(decodeStandardId('1_aa'));
    expect(invC2.find((r) => r.property === 'finite')?.value).toBe('2');
    expect(invC2.find((r) => r.property === 'finite_exponent')?.status).toBe('ProvenTrue');
  });

  it('guards metabelian quotient against high-rank Schreier blowup while remaining sound across ranks 1..6', () => {
    // C_2^6 has |Ab|=64 and rank 6 => 321 Schreier cols (> 200 cap), returns null cleanly and fast
    const c2Pow6 = norm('a, b, c, d, e, f | a^2, b^2, c^2, d^2, e^2, f^2');
    expect(computeMetabelianQuotient(c2Pow6)).toBeNull();

    // Rank-transition zero-conflict soundness across ranks 1..6
    const isoFamilies: string[][] = [
      ['|', 'a | a^2, a^3', 'a, b | a^2 b^-3, a^3 b^-4'],
      ['a |', 'a, b | b^2, b^3', 'a, b, c | b^2 c^-3, b^3 c^-4'],
      [
        'a, b | a^3, b^2, abab',
        'a, b, c | a^3, b^2, abab, c^2, c^3',
        'a, b, c, d, e, f | a^3, b^2, abab, c^2, c^3, d^2, d^3, e^2, e^3, f^2, f^3',
      ],
      ['a | a^6', 'a, b | a^2, b^3, abAB', 'a, b, c | a^2, b^3, abAB, c^2, c^3'],
      ['a, b | aba = bab', 'u, v | u^2 = v^3', 'a, b, c, d | aba = bab, c^2, c^3, d^2, d^3'],
    ];

    for (const fam of isoFamilies) {
      const invSets = fam.map((e) => computeDecidableInvariants(norm(e)));
      for (let i = 0; i < invSets.length; i++) {
        for (let j = i + 1; j < invSets.length; j++) {
          expect(detectInvariantConflicts(invSets[i], invSets[j])).toEqual([]);
        }
      }
    }
  });
});

describe('Soundness & First-1000 Efficiency Uncertainty Goal', () => {
  it('has zero invariant conflicts across every verified edge in public/data/connections.json', () => {
    const data = JSON.parse(
      readFileSync(resolve(process.cwd(), 'public/data/connections.json'), 'utf8')
    ) as ConnectionsFileSchema;

    for (const raw of data.edges) {
      const cert = deserializeCertificate(raw);
      const srcInv = computeDecidableInvariants(decodeStandardId(cert.sourceId));
      const tgtInv = computeDecidableInvariants(decodeStandardId(cert.targetId));
      const conflicts = detectInvariantConflicts(srcInv, tgtInv);
      expect(
        conflicts,
        `Soundness conflict on ${cert.id} (${cert.sourceId} ≅ ${cert.targetId})`
      ).toEqual([]);
    }
  });

  it('achieves efficiency uncertainty well below 25% on the first 1000 enumerated presentations', async () => {
    const data = JSON.parse(
      readFileSync(resolve(process.cwd(), 'public/data/connections.json'), 'utf8')
    ) as ConnectionsFileSchema;
    const store = new StaticJsonGraphStore({
      initialData: data,
      enableLocalStorage: false,
    });

    const items = [];
    for (const comp of generateGlobalEnumeration(2)) {
      items.push(buildStandardPresentation([comp]));
      if (items.length >= 1000) break;
    }

    const stats = await computeSampleStatistics(items, store, 0);
    const uncertainty = stats.efficiencyMax - stats.efficiencyMin;

    expect(stats.sampleSize).toBe(1000);
    expect(stats.provablyDistinctCount).toBeGreaterThanOrEqual(200);
    expect(stats.provablyDistinctCount).toBeLessThanOrEqual(stats.knownClassCount);
    expect(uncertainty).toBeLessThan(0.25);
    expect(uncertainty).toBeLessThanOrEqual(0.002);
  });
});
