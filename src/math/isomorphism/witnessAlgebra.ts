import type {
  ConjugateFactor,
  ConjugateProductWitness,
  GeneratorMap,
  IsomorphismWitnessBundle,
  RawPresentation,
  SignedWord,
} from '../representation/contracts';
import {
  concatWords,
  freelyReduce,
  invertWord,
  rotateWord,
  substituteWord,
  wordsEqual,
} from '../representation/freeGroup';

/**
 * Strips maximal conjugating prefix `u` from `freelyReduce(w)` so that
 * `freelyReduce(w) = u * core * u^{-1}` with `core` cyclically reduced.
 */
export function cyclicallyReduceWithConjugator(w: SignedWord): {
  conjugator: number[];
  core: number[];
} {
  const red = freelyReduce(w);
  let lo = 0;
  let hi = red.length - 1;
  while (lo < hi && red[lo] === -red[hi]) {
    lo++;
    hi--;
  }
  if (lo > hi) {
    return { conjugator: [], core: [] };
  }
  return {
    conjugator: lo === 0 ? [] : red.slice(0, lo),
    core: lo === 0 && hi === red.length - 1 ? red : red.slice(lo, hi + 1),
  };
}

/**
 * Cancels adjacent inverse conjugate factors in a witness and freely reduces conjugators.
 */
export function simplifyWitness(
  witness: ConjugateProductWitness
): ConjugateProductWitness {
  const out: ConjugateFactor[] = [];
  for (let i = 0; i < witness.length; i++) {
    const f = witness[i];
    const conj = freelyReduce(f.conjugator);
    if (out.length > 0) {
      const prev = out[out.length - 1];
      if (
        prev.relatorIndex === f.relatorIndex &&
        prev.sign === -f.sign &&
        wordsEqual(prev.conjugator, conj)
      ) {
        out.pop();
        continue;
      }
    }
    out.push({
      conjugator: conj,
      relatorIndex: f.relatorIndex,
      sign: f.sign,
    });
  }
  return out;
}

/**
 * Concatenates multiple conjugate-product witnesses with adjacent-inverse cancellation.
 */
export function concatWitnesses(
  ...witnesses: readonly ConjugateProductWitness[]
): ConjugateProductWitness {
  const out: ConjugateFactor[] = [];
  for (let wIdx = 0; wIdx < witnesses.length; wIdx++) {
    const w = witnesses[wIdx];
    for (let i = 0; i < w.length; i++) {
      const f = w[i];
      const conj = freelyReduce(f.conjugator);
      if (out.length > 0) {
        const prev = out[out.length - 1];
        if (
          prev.relatorIndex === f.relatorIndex &&
          prev.sign === -f.sign &&
          wordsEqual(prev.conjugator, conj)
        ) {
          out.pop();
          continue;
        }
      }
      out.push({
        conjugator: conj,
        relatorIndex: f.relatorIndex,
        sign: f.sign,
      });
    }
  }
  return out;
}

/**
 * Inverts a conjugate-product witness: (prod_i u_i r_{j_i}^{e_i} u_i^-1)^-1
 * = prod_{i reversed} u_i r_{j_i}^{-e_i} u_i^-1.
 */
export function invertWitness(
  witness: ConjugateProductWitness
): ConjugateProductWitness {
  const out: ConjugateFactor[] = [];
  for (let i = witness.length - 1; i >= 0; i--) {
    const f = witness[i];
    out.push({
      conjugator: freelyReduce(f.conjugator),
      relatorIndex: f.relatorIndex,
      sign: f.sign === 1 ? -1 : 1,
    });
  }
  return simplifyWitness(out);
}

/**
 * Left-conjugates every factor of a witness by `prefix`:
 *   prefix * (u r^e u^-1) * prefix^-1 = (prefix * u) r^e (prefix * u)^-1.
 */
export function conjugateWitness(
  prefix: SignedWord,
  witness: ConjugateProductWitness
): ConjugateProductWitness {
  if (prefix.length === 0 || witness.length === 0) {
    return simplifyWitness(witness);
  }
  const out: ConjugateFactor[] = witness.map((f) => ({
    conjugator: freelyReduce(concatWords(prefix, f.conjugator)),
    relatorIndex: f.relatorIndex,
    sign: f.sign,
  }));
  return simplifyWitness(out);
}

/**
 * Inverts an isomorphism witness bundle from (A -> B) to (B -> A).
 */
export function invertWitnessBundle(
  bundle: IsomorphismWitnessBundle
): IsomorphismWitnessBundle {
  return {
    phiRelatorWitnesses: bundle.psiRelatorWitnesses,
    psiRelatorWitnesses: bundle.phiRelatorWitnesses,
    psiPhiIdentityWitnesses: bundle.phiPsiIdentityWitnesses,
    phiPsiIdentityWitnesses: bundle.psiPhiIdentityWitnesses,
  };
}

/**
 * Pushes a witness in presentation A forward along a homomorphism `map: A -> B`,
 * given witnesses `relatorWitnesses[j]` proving `map(r_j) = 1` in B for each relator r_j of A.
 */
export function pushforwardWitness(
  witness: ConjugateProductWitness,
  map: GeneratorMap,
  relatorWitnesses: readonly ConjugateProductWitness[]
): ConjugateProductWitness {
  const parts: ConjugateProductWitness[] = [];
  for (let i = 0; i < witness.length; i++) {
    const f = witness[i];
    const mappedConj = freelyReduce(substituteWord(f.conjugator, map));
    const relWit = relatorWitnesses[f.relatorIndex];
    if (!relWit) {
      throw new Error(
        `Missing pushforward relator witness for relator index ${f.relatorIndex}`
      );
    }
    const oriented = f.sign === 1 ? relWit : invertWitness(relWit);
    parts.push(conjugateWitness(mappedConj, oriented));
  }
  return concatWitnesses(...parts);
}

/**
 * Given witnesses `genDiffWitnesses.get(b)` proving `h(b) * b^-1 = 1` for every
 * positive generator `b`, constructs an exact witness proving `h(word) * word^-1 = 1`
 * via the telescoping identity:
 *   h(l_1 ... l_n) * (l_1 ... l_n)^-1 = prod_{k=1..n} (p_{k-1} * (h(l_k) * l_k^-1) * p_{k-1}^-1)
 * where p_{k-1} = l_1 ... l_{k-1} and for l_k = -b, h(b^-1) * b = b^-1 * (h(b) * b^-1)^-1 * b.
 */
export function witnessEndomorphismDiff(
  word: SignedWord,
  genDiffWitnesses: ReadonlyMap<number, ConjugateProductWitness>
): ConjugateProductWitness {
  const red = freelyReduce(word);
  if (red.length === 0) return [];
  const parts: ConjugateProductWitness[] = [];
  const prefix: number[] = [];

  for (let k = 0; k < red.length; k++) {
    const l = red[k];
    const b = Math.abs(l);
    const baseWit = genDiffWitnesses.get(b);
    if (baseWit && baseWit.length > 0) {
      if (l > 0) {
        parts.push(conjugateWitness(prefix, baseWit));
      } else {
        const conj = freelyReduce(concatWords(prefix, [l]));
        parts.push(conjugateWitness(conj, invertWitness(baseWit)));
      }
    }
    prefix.push(l);
  }

  return concatWitnesses(...parts);
}

/**
 * Finds a 0- or 1-factor conjugate witness expressing `word` as a conjugate of
 * some relator (or inverse relator) in `candidates`.
 */
export function findCyclicConjugateWitness(
  word: SignedWord,
  candidates: readonly SignedWord[]
): ConjugateProductWitness {
  const { conjugator: u, core } = cyclicallyReduceWithConjugator(word);
  if (core.length === 0) return [];

  for (let j = 0; j < candidates.length; j++) {
    const cand = candidates[j];
    const { conjugator: v, core: candCore } = cyclicallyReduceWithConjugator(cand);
    if (candCore.length !== core.length) continue;
    const n = candCore.length;

    // cand = v * candCore * v^-1 => candCore = v^-1 * cand * v
    // rotateWord(candCore, q) = pref^-1 * candCore * pref = (pref^-1 * v^-1) * cand * (v * pref)
    for (let q = 0; q < n; q++) {
      if (wordsEqual(rotateWord(candCore, q), core)) {
        const pref = candCore.slice(0, q);
        const conj = freelyReduce(
          concatWords(u, invertWord(pref), invertWord(v))
        );
        return [{ conjugator: conj, relatorIndex: j, sign: 1 }];
      }
    }

    const invCore = invertWord(candCore);
    for (let q = 0; q < n; q++) {
      if (wordsEqual(rotateWord(invCore, q), core)) {
        const pref = invCore.slice(0, q);
        const conj = freelyReduce(
          concatWords(u, invertWord(pref), invertWord(v))
        );
        return [{ conjugator: conj, relatorIndex: j, sign: -1 }];
      }
    }
  }

  throw new Error('Could not find cyclic conjugate relator witness for word');
}

/**
 * Composes two generator maps over arbitrary source generators:
 * (second ∘ first)(g) = freeReduce(second(first(g))).
 */
export function composeGeneratorMapsFor(
  first: GeneratorMap,
  second: GeneratorMap,
  sourceGenerators: readonly number[]
): GeneratorMap {
  const result: GeneratorMap = {};
  for (const g of sourceGenerators) {
    const img = first[g];
    if (!img) {
      throw new Error(`Cannot compose maps: missing generator ${g}`);
    }
    result[g] = freelyReduce(substituteWord(img, second));
  }
  return result;
}

/**
 * Deterministically composes two witnessed presentation isomorphisms
 *   A --(phi1, psi1, W1)--> B --(phi2, psi2, W2)--> C
 * into a witnessed isomorphism A --(phi2 ∘ phi1, psi1 ∘ psi2, W)--> C with zero search.
 */
export function composeIsomorphismWitnesses(params: {
  source: RawPresentation;
  middle: RawPresentation;
  target: RawPresentation;
  phi1: GeneratorMap;
  psi1: GeneratorMap;
  witnesses1: IsomorphismWitnessBundle;
  phi2: GeneratorMap;
  psi2: GeneratorMap;
  witnesses2: IsomorphismWitnessBundle;
}): {
  phi: GeneratorMap;
  psi: GeneratorMap;
  witnesses: IsomorphismWitnessBundle;
} {
  const {
    source,
    middle,
    target,
    phi1,
    psi1,
    witnesses1,
    phi2,
    psi2,
    witnesses2,
  } = params;

  const phi = composeGeneratorMapsFor(phi1, phi2, source.generators);
  const psi = composeGeneratorMapsFor(psi2, psi1, target.generators);

  const phiRelatorWitnesses = witnesses1.phiRelatorWitnesses.map((w) =>
    pushforwardWitness(w, phi2, witnesses2.phiRelatorWitnesses)
  );

  const psiRelatorWitnesses = witnesses2.psiRelatorWitnesses.map((w) =>
    pushforwardWitness(w, psi1, witnesses1.psiRelatorWitnesses)
  );

  const middlePsi2Phi2 = new Map<number, ConjugateProductWitness>();
  const middlePhi1Psi1 = new Map<number, ConjugateProductWitness>();
  for (let i = 0; i < middle.generators.length; i++) {
    const g = middle.generators[i];
    middlePsi2Phi2.set(g, witnesses2.psiPhiIdentityWitnesses[i]);
    middlePhi1Psi1.set(g, witnesses1.phiPsiIdentityWitnesses[i]);
  }

  const psiPhiIdentityWitnesses = source.generators.map((x, k) => {
    const w = phi1[x];
    const diffMid = witnessEndomorphismDiff(w, middlePsi2Phi2);
    const diffSrc = pushforwardWitness(
      diffMid,
      psi1,
      witnesses1.psiRelatorWitnesses
    );
    return concatWitnesses(diffSrc, witnesses1.psiPhiIdentityWitnesses[k]);
  });

  const phiPsiIdentityWitnesses = target.generators.map((z, l) => {
    const v = psi2[z];
    const diffMid = witnessEndomorphismDiff(v, middlePhi1Psi1);
    const diffTgt = pushforwardWitness(
      diffMid,
      phi2,
      witnesses2.phiRelatorWitnesses
    );
    return concatWitnesses(diffTgt, witnesses2.phiPsiIdentityWitnesses[l]);
  });

  return {
    phi,
    psi,
    witnesses: {
      phiRelatorWitnesses,
      psiRelatorWitnesses,
      psiPhiIdentityWitnesses,
      phiPsiIdentityWitnesses,
    },
  };
}

/**
 * Lifts generator maps across the commutative square:
 *   Raw (phi, psi): P <-> Q   ===>   Std (phiStd, psiStd): P_std <-> Q_std
 * using standardization maps alphaP: P <-> P_std and alphaQ: Q <-> Q_std.
 */
export function liftMapsRawToStandard(params: {
  sourceStdGenerators: readonly number[];
  targetStdGenerators: readonly number[];
  fromStandardSource: GeneratorMap;
  toStandardSource: GeneratorMap;
  fromStandardTarget: GeneratorMap;
  toStandardTarget: GeneratorMap;
  phiRaw: GeneratorMap;
  psiRaw: GeneratorMap;
}): { phiStd: GeneratorMap; psiStd: GeneratorMap } {
  const {
    sourceStdGenerators,
    targetStdGenerators,
    fromStandardSource,
    toStandardSource,
    fromStandardTarget,
    toStandardTarget,
    phiRaw,
    psiRaw,
  } = params;

  const phiToRawTarget = composeGeneratorMapsFor(
    fromStandardSource,
    phiRaw,
    sourceStdGenerators
  );
  const phiStd = composeGeneratorMapsFor(
    phiToRawTarget,
    toStandardTarget,
    sourceStdGenerators
  );

  const psiToRawSource = composeGeneratorMapsFor(
    fromStandardTarget,
    psiRaw,
    targetStdGenerators
  );
  const psiStd = composeGeneratorMapsFor(
    psiToRawSource,
    toStandardSource,
    targetStdGenerators
  );

  return { phiStd, psiStd };
}

/**
 * Pulls generator maps back across the commutative square:
 *   Std (phiStd, psiStd): P_std <-> Q_std   ===>   Raw (phi, psi): P <-> Q.
 */
export function pullMapsStandardToRaw(params: {
  sourceRawGenerators: readonly number[];
  targetRawGenerators: readonly number[];
  fromStandardSource: GeneratorMap;
  toStandardSource: GeneratorMap;
  fromStandardTarget: GeneratorMap;
  toStandardTarget: GeneratorMap;
  phiStd: GeneratorMap;
  psiStd: GeneratorMap;
}): { phiRaw: GeneratorMap; psiRaw: GeneratorMap } {
  const {
    sourceRawGenerators,
    targetRawGenerators,
    fromStandardSource,
    toStandardSource,
    fromStandardTarget,
    toStandardTarget,
    phiStd,
    psiStd,
  } = params;

  const phiToStdTarget = composeGeneratorMapsFor(
    toStandardSource,
    phiStd,
    sourceRawGenerators
  );
  const phiRaw = composeGeneratorMapsFor(
    phiToStdTarget,
    fromStandardTarget,
    sourceRawGenerators
  );

  const psiToStdSource = composeGeneratorMapsFor(
    toStandardTarget,
    psiStd,
    targetRawGenerators
  );
  const psiRaw = composeGeneratorMapsFor(
    psiToStdSource,
    fromStandardSource,
    targetRawGenerators
  );

  return { phiRaw, psiRaw };
}

/**
 * Builds the exact identity isomorphism (id, id) and zero-search witness bundle
 * for any presentation `pres` (raw or flattened standard). Useful for one-sided
 * (commuting triangle) lifting/pulling and already-standard presentations.
 */
export function buildIdentityIsomorphismWitness(pres: RawPresentation): {
  phi: GeneratorMap;
  psi: GeneratorMap;
  witnesses: IsomorphismWitnessBundle;
} {
  const idMap: GeneratorMap = {};
  for (const g of pres.generators) {
    idMap[g] = [g];
  }
  const relWits: ConjugateProductWitness[] = pres.relators.map((r, j) =>
    r.length === 0 ? [] : [{ conjugator: [], relatorIndex: j, sign: 1 }]
  );
  const genWits: ConjugateProductWitness[] = pres.generators.map(() => []);
  return {
    phi: { ...idMap },
    psi: { ...idMap },
    witnesses: {
      phiRelatorWitnesses: relWits,
      psiRelatorWitnesses: relWits,
      psiPhiIdentityWitnesses: genWits,
      phiPsiIdentityWitnesses: genWits,
    },
  };
}

/**
 * Deterministically lifts a witnessed raw isomorphism (P <-> Q) to a witnessed
 * standard isomorphism (P_std <-> Q_std) around the commutative square.
 */
export function liftCertificateRawToStandard(params: {
  rawSource: RawPresentation;
  stdSource: RawPresentation;
  toStdSource: GeneratorMap;
  fromStdSource: GeneratorMap;
  sourceStdWitnesses: IsomorphismWitnessBundle;
  rawTarget: RawPresentation;
  stdTarget: RawPresentation;
  toStdTarget: GeneratorMap;
  fromStdTarget: GeneratorMap;
  targetStdWitnesses: IsomorphismWitnessBundle;
  phiRaw: GeneratorMap;
  psiRaw: GeneratorMap;
  rawWitnesses: IsomorphismWitnessBundle;
}): {
  phiStd: GeneratorMap;
  psiStd: GeneratorMap;
  stdWitnesses: IsomorphismWitnessBundle;
} {
  // Step 1: P_std --(fromStdSource, toStdSource)--> P --(phiRaw, psiRaw)--> Q
  const step1 = composeIsomorphismWitnesses({
    source: params.stdSource,
    middle: params.rawSource,
    target: params.rawTarget,
    phi1: params.fromStdSource,
    psi1: params.toStdSource,
    witnesses1: invertWitnessBundle(params.sourceStdWitnesses),
    phi2: params.phiRaw,
    psi2: params.psiRaw,
    witnesses2: params.rawWitnesses,
  });

  // Step 2: P_std --> Q --(toStdTarget, fromStdTarget)--> Q_std
  const step2 = composeIsomorphismWitnesses({
    source: params.stdSource,
    middle: params.rawTarget,
    target: params.stdTarget,
    phi1: step1.phi,
    psi1: step1.psi,
    witnesses1: step1.witnesses,
    phi2: params.toStdTarget,
    psi2: params.fromStdTarget,
    witnesses2: params.targetStdWitnesses,
  });

  return {
    phiStd: step2.phi,
    psiStd: step2.psi,
    stdWitnesses: step2.witnesses,
  };
}

/**
 * Deterministically pulls a witnessed standard isomorphism (P_std <-> Q_std) back
 * to a witnessed raw isomorphism (P <-> Q) around the commutative square.
 */
export function pullCertificateStandardToRaw(params: {
  rawSource: RawPresentation;
  stdSource: RawPresentation;
  toStdSource: GeneratorMap;
  fromStdSource: GeneratorMap;
  sourceStdWitnesses: IsomorphismWitnessBundle;
  rawTarget: RawPresentation;
  stdTarget: RawPresentation;
  toStdTarget: GeneratorMap;
  fromStdTarget: GeneratorMap;
  targetStdWitnesses: IsomorphismWitnessBundle;
  phiStd: GeneratorMap;
  psiStd: GeneratorMap;
  stdWitnesses: IsomorphismWitnessBundle;
}): {
  phiRaw: GeneratorMap;
  psiRaw: GeneratorMap;
  rawWitnesses: IsomorphismWitnessBundle;
} {
  // Step 1: P --(toStdSource, fromStdSource)--> P_std --(phiStd, psiStd)--> Q_std
  const step1 = composeIsomorphismWitnesses({
    source: params.rawSource,
    middle: params.stdSource,
    target: params.stdTarget,
    phi1: params.toStdSource,
    psi1: params.fromStdSource,
    witnesses1: params.sourceStdWitnesses,
    phi2: params.phiStd,
    psi2: params.psiStd,
    witnesses2: params.stdWitnesses,
  });

  // Step 2: P --> Q_std --(fromStdTarget, toStdTarget)--> Q
  const step2 = composeIsomorphismWitnesses({
    source: params.rawSource,
    middle: params.stdTarget,
    target: params.rawTarget,
    phi1: step1.phi,
    psi1: step1.psi,
    witnesses1: step1.witnesses,
    phi2: params.fromStdTarget,
    psi2: params.toStdTarget,
    witnesses2: invertWitnessBundle(params.targetStdWitnesses),
  });

  return {
    phiRaw: step2.phi,
    psiRaw: step2.psi,
    rawWitnesses: step2.witnesses,
  };
}
