import { flattenCanonicalPresentation } from './canonicalId';
import type {
  CanonicalPresentation,
  ConjugateProductWitness,
  GeneratorMap,
  IsomorphismCertificate,
  IsomorphismWitnessBundle,
  ObligationKind,
  SignedWord,
  VerificationResult,
} from './contracts';
import {
  concatWords,
  freelyReduce,
  invertWord,
  substituteWord,
  wordsEqual,
} from './freeGroup';

export interface VerificationObligation {
  kind: ObligationKind;
  index: number;
  word: number[];
  targetRelators: SignedWord[];
}

/**
 * Evaluates a conjugate-product witness in the free group F(targetGenerators):
 *   freeReduce( prod_i (u_i * relators[j_i]^{sign_i} * u_i^{-1}) )
 */
export function evaluateWitness(
  witness: ConjugateProductWitness,
  relators: readonly SignedWord[]
): number[] {
  const acc: number[] = [];
  for (let i = 0; i < witness.length; i++) {
    const factor = witness[i];
    if (
      !Number.isInteger(factor.relatorIndex) ||
      factor.relatorIndex < 0 ||
      factor.relatorIndex >= relators.length
    ) {
      throw new Error(
        `Witness factor ${i} references out-of-range relatorIndex ${factor.relatorIndex} (relator count: ${relators.length})`
      );
    }
    if (factor.sign !== 1 && factor.sign !== -1) {
      throw new Error(`Witness factor ${i} has invalid sign ${String(factor.sign)}`);
    }
    const rel = relators[factor.relatorIndex];
    const signedRel = factor.sign === 1 ? rel : invertWord(rel);
    const conjInv = invertWord(factor.conjugator);

    // Append u_i * r^{eps} * u_i^-1 with streaming free reduction
    const pushReduced = (seg: SignedWord) => {
      for (let k = 0; k < seg.length; k++) {
        const l = seg[k];
        if (acc.length > 0 && acc[acc.length - 1] === -l) {
          acc.pop();
        } else {
          acc.push(l);
        }
      }
    };
    pushReduced(factor.conjugator);
    pushReduced(signedRel);
    pushReduced(conjInv);
  }
  return acc;
}

/**
 * Validates that `map` defines a valid word in F(targetRank) for every generator 1..sourceRank.
 */
export function validateGeneratorMap(
  map: GeneratorMap,
  sourceRank: number,
  targetRank: number,
  label: string
): string | null {
  for (let g = 1; g <= sourceRank; g++) {
    const img = map[g];
    if (!img) {
      return `${label} is missing an image for generator ${g}`;
    }
    for (let i = 0; i < img.length; i++) {
      const l = img[i];
      if (!Number.isInteger(l) || l === 0 || Math.abs(l) > targetRank) {
        return `${label}(${g}) contains invalid target letter ${l} (target rank is ${targetRank})`;
      }
    }
  }
  return null;
}

/**
 * Builds the exact |R| + |S| + |X| + |Y| word triviality obligations for (phi, psi).
 */
export function buildIsomorphismObligations(
  source: CanonicalPresentation,
  target: CanonicalPresentation,
  phi: GeneratorMap,
  psi: GeneratorMap
): {
  phiRelators: VerificationObligation[];
  psiRelators: VerificationObligation[];
  psiPhiIds: VerificationObligation[];
  phiPsiIds: VerificationObligation[];
} {
  const flatSource = flattenCanonicalPresentation(source);
  const flatTarget = flattenCanonicalPresentation(target);

  const phiRelators: VerificationObligation[] = flatSource.relators.map((r, i) => ({
    kind: 'phi_relator',
    index: i,
    word: freelyReduce(substituteWord(r, phi)),
    targetRelators: flatTarget.relators,
  }));

  const psiRelators: VerificationObligation[] = flatTarget.relators.map((s, j) => ({
    kind: 'psi_relator',
    index: j,
    word: freelyReduce(substituteWord(s, psi)),
    targetRelators: flatSource.relators,
  }));

  const psiPhiIds: VerificationObligation[] = flatSource.generators.map((x, k) => {
    const image = substituteWord(substituteWord([x], phi), psi);
    return {
      kind: 'psi_phi_id',
      index: k,
      word: freelyReduce(concatWords(image, [-x])),
      targetRelators: flatSource.relators,
    };
  });

  const phiPsiIds: VerificationObligation[] = flatTarget.generators.map((y, l) => {
    const image = substituteWord(substituteWord([y], psi), phi);
    return {
      kind: 'phi_psi_id',
      index: l,
      word: freelyReduce(concatWords(image, [-y])),
      targetRelators: flatTarget.relators,
    };
  });

  return { phiRelators, psiRelators, psiPhiIds, phiPsiIds };
}

/**
 * Strictly deterministic, linear-time verifier checking all |R| + |S| + |X| + |Y|
 * conjugate-product identities in the free group. Zero search.
 */
export function verifyIsomorphismCertificate(
  source: CanonicalPresentation,
  target: CanonicalPresentation,
  phi: GeneratorMap,
  psi: GeneratorMap,
  witnesses: IsomorphismWitnessBundle
): VerificationResult {
  const phiErr = validateGeneratorMap(phi, source.rank, target.rank, 'phi');
  if (phiErr) {
    return { valid: false, status: 'invalid', error: phiErr };
  }
  const psiErr = validateGeneratorMap(psi, target.rank, source.rank, 'psi');
  if (psiErr) {
    return { valid: false, status: 'invalid', error: psiErr };
  }

  const obligations = buildIsomorphismObligations(source, target, phi, psi);

  const checkGroup = (
    obs: VerificationObligation[],
    wits: ConjugateProductWitness[],
    label: string
  ): VerificationResult | null => {
    if (!Array.isArray(wits) || wits.length !== obs.length) {
      return {
        valid: false,
        status: 'invalid',
        error: `Expected ${obs.length} witnesses for ${label}, got ${wits?.length ?? 0}`,
      };
    }
    for (let i = 0; i < obs.length; i++) {
      const ob = obs[i];
      let actual: number[];
      try {
        actual = evaluateWitness(wits[i], ob.targetRelators);
      } catch (err) {
        return {
          valid: false,
          status: 'invalid',
          error: err instanceof Error ? err.message : String(err),
        };
      }
      if (!wordsEqual(actual, ob.word)) {
        return {
          valid: false,
          status: 'invalid',
          error: `Witness mismatch for ${ob.kind}[${ob.index}]`,
          failedObligation: {
            kind: ob.kind,
            index: ob.index,
            expectedWord: ob.word,
            actualWord: actual,
          },
        };
      }
    }
    return null;
  };

  const r1 = checkGroup(
    obligations.phiRelators,
    witnesses.phiRelatorWitnesses,
    'phiRelatorWitnesses'
  );
  if (r1) return r1;

  const r2 = checkGroup(
    obligations.psiRelators,
    witnesses.psiRelatorWitnesses,
    'psiRelatorWitnesses'
  );
  if (r2) return r2;

  const r3 = checkGroup(
    obligations.psiPhiIds,
    witnesses.psiPhiIdentityWitnesses,
    'psiPhiIdentityWitnesses'
  );
  if (r3) return r3;

  const r4 = checkGroup(
    obligations.phiPsiIds,
    witnesses.phiPsiIdentityWitnesses,
    'phiPsiIdentityWitnesses'
  );
  if (r4) return r4;

  return { valid: true, status: 'verified', witnesses };
}

/**
 * Composes two generator maps:
 * Given f: A -> B and g: B -> C, returns (g ∘ f): A -> C defined by x |-> freeReduce(g(f(x))).
 */
export function composeGeneratorMaps(
  first: GeneratorMap,
  second: GeneratorMap,
  sourceRank: number
): GeneratorMap {
  const result: GeneratorMap = {};
  for (let g = 1; g <= sourceRank; g++) {
    const imgFirst = first[g];
    if (!imgFirst) {
      throw new Error(`Cannot compose maps: missing generator ${g} in first map`);
    }
    result[g] = freelyReduce(substituteWord(imgFirst, second));
  }
  return result;
}

export interface ComposedPathResult {
  targetId: string;
  phi: GeneratorMap; // source -> target
  psi: GeneratorMap; // target -> source
  edgePath: Array<{ edgeId: string; fromId: string; toId: string; reversed: boolean }>;
}

/**
 * Finds the shortest path from `sourceId` to every reachable presentation in the
 * isomorphism graph via BFS and composes the forward/inverse generator maps along each path.
 */
export function composeComponentMaps(
  sourceId: string,
  edges: readonly IsomorphismCertificate[],
  rankOf: (id: string) => number
): Map<string, ComposedPathResult> {
  // Build undirected adjacency list (preserving edge orientation)
  const adj = new Map<
    string,
    Array<{
      neighbor: string;
      edge: IsomorphismCertificate;
      reversed: boolean;
    }>
  >();

  const addAdj = (
    from: string,
    to: string,
    edge: IsomorphismCertificate,
    reversed: boolean
  ) => {
    let list = adj.get(from);
    if (!list) {
      list = [];
      adj.set(from, list);
    }
    list.push({ neighbor: to, edge, reversed });
  };

  for (const edge of edges) {
    if (edge.sourceId === edge.targetId) continue; // ignore self-loops for spanning tree
    addAdj(edge.sourceId, edge.targetId, edge, false);
    addAdj(edge.targetId, edge.sourceId, edge, true);
  }

  const results = new Map<string, ComposedPathResult>();
  const sourceRank = rankOf(sourceId);
  const idMap: GeneratorMap = {};
  for (let g = 1; g <= sourceRank; g++) idMap[g] = [g];

  const queue: Array<{
    id: string;
    phi: GeneratorMap;
    psi: GeneratorMap;
    path: Array<{ edgeId: string; fromId: string; toId: string; reversed: boolean }>;
  }> = [{ id: sourceId, phi: idMap, psi: idMap, path: [] }];

  const visited = new Set<string>([sourceId]);

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const neighbors = adj.get(cur.id) ?? [];
    for (const step of neighbors) {
      if (visited.has(step.neighbor)) continue;
      visited.add(step.neighbor);

      const stepPhi = step.reversed ? step.edge.psi : step.edge.phi;
      const stepPsi = step.reversed ? step.edge.phi : step.edge.psi;

      const nextPhi = composeGeneratorMaps(cur.phi, stepPhi, sourceRank);
      const nextRank = rankOf(step.neighbor);
      const nextPsi = composeGeneratorMaps(stepPsi, cur.psi, nextRank);
      const nextPath = [
        ...cur.path,
        {
          edgeId: step.edge.id,
          fromId: cur.id,
          toId: step.neighbor,
          reversed: step.reversed,
        },
      ];

      results.set(step.neighbor, {
        targetId: step.neighbor,
        phi: nextPhi,
        psi: nextPsi,
        edgePath: nextPath,
      });

      queue.push({
        id: step.neighbor,
        phi: nextPhi,
        psi: nextPsi,
        path: nextPath,
      });
    }
  }

  return results;
}
