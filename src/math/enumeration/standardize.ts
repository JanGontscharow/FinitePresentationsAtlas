import {
  buildStandardComponent,
  buildStandardPresentation,
  flattenStandardPresentation,
} from '../representation/standardId';
import type {
  ConjugateProductWitness,
  GeneratorMap,
  IsomorphismWitnessBundle,
  RawPresentation,
  SignedWord,
  StandardComponent,
  StandardPresentation,
  StandardizationResult,
} from '../representation/contracts';
import {
  applySignedPermutation,
  compareWordsLenLex,
  compareWordTuples,
  freelyReduce,
  generateHyperoctahedralGroup,
  invertWord,
  lenlexLess,
  rotateWord,
  substituteWord,
  tupleLess,
  wordsEqual,
  wordTuplesEqual,
} from '../representation/freeGroup';
import { rep } from './representativeRelator';
import { simplifyPresentation } from './simplify';
import { RelatorUnionFind } from '../graph/unionFind';
import {
  buildIdentityIsomorphismWitness,
  composeIsomorphismWitnesses,
  findCyclicConjugateWitness,
} from '../isomorphism/witnessAlgebra';

export interface DecomposedComponent {
  rank: number;
  /** Original active generator IDs in order of component local generators 1..rank. */
  origActiveGens: number[];
  /** Relators re-indexed to 1..rank. */
  relators: SignedWord[];
}

/**
 * Direct port of FinitePresentations.jl `decompose_free_components`.
 */
export function decomposeFreeComponents(
  activeGens: readonly number[],
  relators: readonly SignedWord[]
): DecomposedComponent[] {
  if (relators.length === 0) {
    return activeGens.map((g) => ({
      rank: 1,
      origActiveGens: [g],
      relators: [],
    }));
  }

  const uf = new RelatorUnionFind();
  for (const rel of relators) {
    const gens = new Set<number>();
    for (let i = 0; i < rel.length; i++) gens.add(Math.abs(rel[i]));
    uf.addComponent(gens);
  }

  const relatorIndicesByRoot = new Map<number, number[]>();
  for (let idx = 0; idx < relators.length; idx++) {
    const root = uf.find(idx);
    let list = relatorIndicesByRoot.get(root);
    if (!list) {
      list = [];
      relatorIndicesByRoot.set(root, list);
    }
    list.push(idx);
  }

  const components: DecomposedComponent[] = [];
  const used = new Set<number>();

  for (const indices of relatorIndicesByRoot.values()) {
    const compRelators = indices.map((i) => relators[i]);
    const compGenSet = new Set<number>();
    for (const r of compRelators) {
      for (let i = 0; i < r.length; i++) compGenSet.add(Math.abs(r[i]));
    }
    const compGens = Array.from(compGenSet).sort((a, b) => a - b);
    for (const g of compGens) used.add(g);

    const oldToNew = new Map<number, number>();
    compGens.forEach((g, idx) => oldToNew.set(g, idx + 1));

    const reindexed = compRelators.map((r) =>
      r.map((l) => {
        const mapped = oldToNew.get(Math.abs(l))!;
        return l > 0 ? mapped : -mapped;
      })
    );
    components.push({
      rank: compGens.length,
      origActiveGens: compGens,
      relators: reindexed,
    });
  }

  for (const g of activeGens) {
    if (!used.has(g)) {
      components.push({ rank: 1, origActiveGens: [g], relators: [] });
    }
  }

  return components;
}

function orderlyBlocks(relators: readonly SignedWord[]): number[][][] {
  const uniqueReps: number[][] = [];
  for (const r of relators) {
    const canon = rep(r);
    if (canon.length === 0) continue;
    if (!uniqueReps.some((existing) => wordsEqual(existing, canon))) {
      uniqueReps.push(canon);
    }
  }

  const grouped = new Map<number, number[][]>();
  for (const r of uniqueReps) {
    let list = grouped.get(r.length);
    if (!list) {
      list = [];
      grouped.set(r.length, list);
    }
    list.push(r);
  }

  const lengths = Array.from(grouped.keys()).sort((a, b) => b - a);
  return lengths.map((len) => grouped.get(len)!.sort(compareWordsLenLex));
}

function standardizeBlockWithPerm(
  block: readonly SignedWord[],
  perm: readonly number[]
): number[][] {
  return block
    .map((r) => rep(applySignedPermutation(r, perm)))
    .sort(compareWordsLenLex);
}

/**
 * Exact brute-force B_r standardizer (matches Julia `normalize_component` 1-to-1).
 * Fast for rank <= 5 (|B_5| = 3840); also exported for differential testing against
 * the branch-and-bound standardizer!
 */
export function standardizeComponentBruteForce(
  rank: number,
  relators: readonly SignedWord[]
): { component: StandardComponent; permutation: number[] } {
  if (relators.length === 0) {
    const idPerm = Array.from({ length: rank }, (_, i) => i + 1);
    return { component: buildStandardComponent(rank, []), permutation: idPerm };
  }

  const blocks = orderlyBlocks(relators);
  let stabilizer = generateHyperoctahedralGroup(rank);

  // Track cumulative permutation from original component generators -> standard generators
  let cumulativePerm = Array.from({ length: rank }, (_, i) => i + 1);

  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const currentBlock = blocks[bIdx];
    let bestBlock = currentBlock;
    let bestPerm = Array.from({ length: rank }, (_, i) => i + 1);

    for (let p = 0; p < stabilizer.length; p++) {
      const perm = stabilizer[p];
      const img = standardizeBlockWithPerm(currentBlock, perm);
      if (tupleLess(img, bestBlock)) {
        bestBlock = img;
        bestPerm = perm;
      }
    }

    // Compose cumulativePerm <- bestPerm ∘ cumulativePerm
    cumulativePerm = cumulativePerm.map((l) => {
      const mapped = bestPerm[Math.abs(l) - 1];
      return l > 0 ? mapped : -mapped;
    });

    for (let i = 0; i < blocks.length; i++) {
      blocks[i] = standardizeBlockWithPerm(blocks[i], bestPerm);
    }
    stabilizer = stabilizer.filter((perm) =>
      wordTuplesEqual(standardizeBlockWithPerm(bestBlock, perm), bestBlock)
    );
  }

  const finalRelators = blocks.flat();
  return {
    component: buildStandardComponent(rank, finalRelators),
    permutation: cumulativePerm,
  };
}

/**
 * Exact branch-and-bound B_r standardizer scaling cleanly to arbitrary rank r >= 6.
 *
 * Computes the 100% mathematically identical global minimum over the hyperoctahedral
 * group B_r by sequentially fixing the lexicographically smallest word in each
 * descending-length block via standard relabeling of oriented rotations.
 */
export function standardizeComponentBranchAndBound(
  rank: number,
  relators: readonly SignedWord[]
): { component: StandardComponent; permutation: number[] } {
  if (relators.length === 0) {
    const idPerm = Array.from({ length: rank }, (_, i) => i + 1);
    return { component: buildStandardComponent(rank, []), permutation: idPerm };
  }

  const blocks = orderlyBlocks(relators);

  // Precompute all 2*L oriented rotations for every relator in every block
  const blockOrientations: number[][][][] = blocks.map((block) =>
    block.map((word) => {
      const n = word.length;
      const inv = invertWord(word);
      const orients: number[][] = [];
      for (let q = 0; q < n; q++) orients.push(rotateWord(word, q));
      for (let q = 0; q < n; q++) orients.push(rotateWord(inv, q));
      return orients;
    })
  );

  // Global best full relator tuple and winning permutation
  let bestFullTuple: number[][] | null = null;
  let bestPerm: number[] | null = null;

  // Map a single oriented word under partial assignment `assign` (0 = unassigned),
  // greedily assigning any newly encountered generators to +(nextFree++).
  function applyGreedyOrientation(
    oriented: readonly number[],
    assign: Int32Array,
    nextFree: number
  ): { word: number[]; newAssign: Int32Array; newNextFree: number } {
    const out = new Array<number>(oriented.length);
    let curAssign: Int32Array | null = null;
    let nf = nextFree;

    for (let i = 0; i < oriented.length; i++) {
      const l = oriented[i];
      const g = Math.abs(l);
      let mapped = curAssign ? curAssign[g] : assign[g];
      if (mapped === 0) {
        if (!curAssign) curAssign = assign.slice();
        // Assign so first occurrence in `oriented` is positive (+nf)
        mapped = l > 0 ? nf : -nf;
        curAssign[g] = mapped;
        nf++;
      }
      out[i] = l > 0 ? mapped : -mapped;
    }

    return {
      word: out,
      newAssign: curAssign ?? assign,
      newNextFree: nf,
    };
  }

  // Verify that no orientation of a fully assigned relator produces a smaller word
  // than the chosen `word` (ensuring `word == rep(π(rel))`).
  function isExactRep(
    orientations: readonly number[][],
    assign: Int32Array,
    chosenWord: readonly number[]
  ): boolean {
    const n = chosenWord.length;
    for (let o = 0; o < orientations.length; o++) {
      const ori = orientations[o];
      let smaller = false;
      for (let i = 0; i < n; i++) {
        const l = ori[i];
        const m = assign[Math.abs(l)];
        const val = l > 0 ? m : -m;
        const cVal = chosenWord[i];
        if (val !== cVal) {
          const av = Math.abs(val);
          const ac = Math.abs(cVal);
          smaller = av !== ac ? av < ac : val > cVal;
          break;
        }
      }
      if (smaller) return false;
    }
    return true;
  }

  const chosenWords: number[][] = [];

  // Process blocks in descending length order; within block `bIdx`, pick words one by one
  // in ascending lenlex order using a bitmask/boolean array of remaining relators in block.
  function search(
    bIdx: number,
    usedInBlock: boolean[],
    pickedInBlock: number,
    assign: Int32Array,
    nextFree: number,
    prefixTied: boolean
  ): void {
    if (bIdx === blocks.length) {
      // Complete any unassigned generators (impossible for connected components, safe anyway)
      let finalAssign = assign;
      let nf = nextFree;
      if (nf <= rank) {
        finalAssign = assign.slice();
        for (let g = 1; g <= rank; g++) {
          if (finalAssign[g] === 0) finalAssign[g] = nf++;
        }
      }
      if (bestFullTuple === null || tupleLess(chosenWords, bestFullTuple)) {
        bestFullTuple = chosenWords.map((w) => w.slice());
        bestPerm = Array.from({ length: rank }, (_, i) => finalAssign[i + 1]);
      }
      return;
    }

    const block = blocks[bIdx];
    const orientationsForBlock = blockOrientations[bIdx];

    if (pickedInBlock === block.length) {
      const nextUsed =
        bIdx + 1 < blocks.length
          ? new Array<boolean>(blocks[bIdx + 1].length).fill(false)
          : [];
      search(bIdx + 1, nextUsed, 0, assign, nextFree, prefixTied);
      return;
    }

    // Current flat word index in `chosenWords`
    const flatIdx = chosenWords.length;
    // Only apply upper-bound pruning from bestFullTuple when the prefix so far is tied!
    const upperBoundWord =
      prefixTied && bestFullTuple ? bestFullTuple[flatIdx] : null;

    // Among all remaining relators in this block and all their oriented rotations,
    // find the minimal achievable word `minWord` (respecting upperBoundWord).
    let bestLocalWord: number[] | null = upperBoundWord;
    interface BranchCandidate {
      relIdx: number;
      word: number[];
      newAssign: Int32Array;
      newNextFree: number;
    }
    let bestBranches: BranchCandidate[] = [];

    for (let rIdx = 0; rIdx < block.length; rIdx++) {
      if (usedInBlock[rIdx]) continue;
      const orientations = orientationsForBlock[rIdx];

      // Find the best valid orientation(s) for THIS relator under `assign`
      for (let o = 0; o < orientations.length; o++) {
        const res = applyGreedyOrientation(orientations[o], assign, nextFree);

        if (bestLocalWord !== null) {
          const cmp = compareWordsLenLex(res.word, bestLocalWord);
          if (cmp > 0) continue;
        }

        // Verify this orientation is actually the rep() of this relator under res.newAssign
        if (!isExactRep(orientations, res.newAssign, res.word)) continue;

        // Also check no OTHER remaining relator in this block is forced to a strictly smaller word
        // under res.newAssign (if so, that other relator would come BEFORE this one in sorted order!).
        let strictlyEarlierExists = false;
        for (let otherIdx = 0; otherIdx < block.length; otherIdx++) {
          if (otherIdx === rIdx || usedInBlock[otherIdx]) continue;
          const otherRel = block[otherIdx];
          let allAssigned = true;
          for (let k = 0; k < otherRel.length; k++) {
            if (res.newAssign[Math.abs(otherRel[k])] === 0) {
              allAssigned = false;
              break;
            }
          }
          if (allAssigned) {
            const otherMapped = otherRel.map((l) => {
              const m = res.newAssign[Math.abs(l)];
              return l > 0 ? m : -m;
            });
            const otherRep = rep(otherMapped);
            if (lenlexLess(otherRep, res.word)) {
              strictlyEarlierExists = true;
              break;
            }
          }
        }
        if (strictlyEarlierExists) continue;

        if (bestLocalWord === null || lenlexLess(res.word, bestLocalWord)) {
          bestLocalWord = res.word;
          bestBranches = [
            {
              relIdx: rIdx,
              word: res.word,
              newAssign: res.newAssign,
              newNextFree: res.newNextFree,
            },
          ];
        } else if (wordsEqual(res.word, bestLocalWord)) {
          // Deduplicate identical (relIdx, newAssign) branches to avoid redundant symmetry work
          const duplicate = bestBranches.some((b) => {
            if (b.relIdx !== rIdx) return false;
            for (let g = 1; g <= rank; g++) {
              if (b.newAssign[g] !== res.newAssign[g]) return false;
            }
            return true;
          });
          if (!duplicate) {
            bestBranches.push({
              relIdx: rIdx,
              word: res.word,
              newAssign: res.newAssign,
              newNextFree: res.newNextFree,
            });
          }
        }
      }
    }

    if (bestBranches.length === 0) return;

    for (let i = 0; i < bestBranches.length; i++) {
      const br = bestBranches[i];
      // Re-check prefix against bestFullTuple in case an earlier branch tightened it
      let nextPrefixTied = false;
      if (bestFullTuple !== null) {
        // Recompute whether chosenWords[0..flatIdx-1] is still tied with bestFullTuple
        let stillTied = prefixTied;
        if (stillTied) {
          for (let k = 0; k < flatIdx; k++) {
            const cmpPrev = compareWordsLenLex(chosenWords[k], bestFullTuple[k]);
            if (cmpPrev > 0) {
              return;
            }
            if (cmpPrev < 0) {
              stillTied = false;
              break;
            }
          }
        }
        if (stillTied) {
          const cmpCur = compareWordsLenLex(br.word, bestFullTuple[flatIdx]);
          if (cmpCur > 0) continue;
          nextPrefixTied = cmpCur === 0;
        }
      } else {
        nextPrefixTied = true;
      }

      usedInBlock[br.relIdx] = true;
      chosenWords.push(br.word);
      search(
        bIdx,
        usedInBlock,
        pickedInBlock + 1,
        br.newAssign,
        br.newNextFree,
        nextPrefixTied
      );
      chosenWords.pop();
      usedInBlock[br.relIdx] = false;
    }
  }

  const initialAssign = new Int32Array(rank + 1);
  const initialUsed = new Array<boolean>(blocks[0].length).fill(false);
  search(0, initialUsed, 0, initialAssign, 1, true);

  return {
    component: buildStandardComponent(rank, bestFullTuple ?? []),
    permutation: bestPerm ?? Array.from({ length: rank }, (_, i) => i + 1),
  };
}

/**
 * Standardizes a single connected component using brute-force for small ranks (<= 4)
 * and exact branch-and-bound for larger ranks (>= 5).
 */
export function standardizeComponent(
  rank: number,
  relators: readonly SignedWord[]
): { component: StandardComponent; permutation: number[] } {
  if (rank <= 4) {
    return standardizeComponentBruteForce(rank, relators);
  }
  return standardizeComponentBranchAndBound(rank, relators);
}

export function compareStandardComponents(
  left: StandardComponent,
  right: StandardComponent
): number {
  if (left.rank !== right.rank) return left.rank < right.rank ? -1 : 1;
  if (left.totalLength !== right.totalLength) {
    return left.totalLength < right.totalLength ? -1 : 1;
  }
  const minPart = Math.min(left.partition.length, right.partition.length);
  for (let i = 0; i < minPart; i++) {
    const [ll, lc] = left.partition[i];
    const [rl, rc] = right.partition[i];
    if (ll !== rl) return ll < rl ? -1 : 1;
    if (lc !== rc) return lc < rc ? -1 : 1;
  }
  if (left.partition.length !== right.partition.length) {
    return left.partition.length < right.partition.length ? -1 : 1;
  }
  return compareWordTuples(left.relators, right.relators);
}

function standardKeyWithoutSimplify(
  activeGens: readonly number[],
  relators: readonly SignedWord[]
): string {
  const comps = decomposeFreeComponents(activeGens, relators)
    .map((c) => standardizeComponent(c.rank, c.relators).component)
    .sort(compareStandardComponents);
  return buildStandardPresentation(comps).id;
}

/**
 * Full presentation standardizer:
 * 1. Re-indexes arbitrary user generators to 1..rank.
 * 2. Eliminates abbreviations via relabeling-invariant Tietze simplification.
 * 3. Decomposes into connected free-product components.
 * 4. Standardizes each component under cyclic rotation, relator inversion,
 *    relator reordering, and the full hyperoctahedral group B_r.
 * 5. Sorts components in standard order and builds exact toStandard / fromStandard maps.
 */
export function standardizePresentation(
  input: RawPresentation,
  options?: { includeWitnesses?: boolean }
): StandardizationResult {
  const includeWitnesses = options?.includeWitnesses ?? false;
  const uniqueGens: number[] = [];
  const genToLocal = new Map<number, number>();
  for (const g of input.generators) {
    const posG = Math.abs(g);
    if (!genToLocal.has(posG)) {
      uniqueGens.push(posG);
      genToLocal.set(posG, uniqueGens.length);
    }
  }
  // Ensure any generator appearing in relators is included
  for (const rel of input.relators) {
    for (const l of rel) {
      const posG = Math.abs(l);
      if (!genToLocal.has(posG)) {
        uniqueGens.push(posG);
        genToLocal.set(posG, uniqueGens.length);
      }
    }
  }

  const localRank = uniqueGens.length;
  const localRelators = input.relators.map((r) =>
    r.map((l) => {
      const localIdx = genToLocal.get(Math.abs(l))!;
      return l > 0 ? localIdx : -localIdx;
    })
  );

  // Step 1: Relabeling-invariant abbreviation elimination
  const simplified = simplifyPresentation(
    localRank,
    localRelators,
    standardKeyWithoutSimplify,
    includeWitnesses
  );

  // Step 2 & 3: Decompose into free-product components and standardize each
  const decomposed = decomposeFreeComponents(
    simplified.activeGens,
    simplified.relators
  );

  const standardizedEntries = decomposed.map((dec) => {
    const { component, permutation } = standardizeComponent(dec.rank, dec.relators);
    return { dec, component, permutation };
  });

  // Sort components in standard order
  standardizedEntries.sort((a, b) =>
    compareStandardComponents(a.component, b.component)
  );

  const standard = buildStandardPresentation(
    standardizedEntries.map((e) => e.component)
  );

  // Build maps: local active gen -> flattened standard gen (1..standard.rank)
  const activeToFlatStd: GeneratorMap = {};
  const flatStdToActive: GeneratorMap = {};
  const fromStandard: GeneratorMap = {};
  let offset = 0;

  for (const entry of standardizedEntries) {
    const { dec, permutation } = entry;
    for (let compLocalIdx = 1; compLocalIdx <= dec.rank; compLocalIdx++) {
      const activeLocalGen = dec.origActiveGens[compLocalIdx - 1];
      const signedStdInComp = permutation[compLocalIdx - 1];
      const absStdInComp = Math.abs(signedStdInComp);
      const flatStdGen = offset + absStdInComp;
      const signedFlat = signedStdInComp > 0 ? flatStdGen : -flatStdGen;

      activeToFlatStd[activeLocalGen] = [signedFlat];
      flatStdToActive[flatStdGen] = [
        signedStdInComp > 0 ? activeLocalGen : -activeLocalGen,
      ];
      const origUserGen = uniqueGens[activeLocalGen - 1];
      fromStandard[flatStdGen] = [
        signedStdInComp > 0 ? origUserGen : -origUserGen,
      ];
    }
    offset += dec.rank;
  }

  // Compose user input generator -> local -> active -> flat standard
  const toStandard: GeneratorMap = {};
  for (let localIdx = 1; localIdx <= localRank; localIdx++) {
    const origUserGen = uniqueGens[localIdx - 1];
    const wordInActive = simplified.origToActive[localIdx];
    toStandard[origUserGen] = freelyReduce(
      substituteWord(wordInActive, activeToFlatStd)
    );
  }

  // Translate eliminated abbreviations back to user generator numbers
  const eliminatedAbbreviations = simplified.eliminated.map((e) => ({
    generator: uniqueGens[e.generator - 1],
    replacement: e.replacement.map((l) => {
      const u = uniqueGens[Math.abs(l) - 1];
      return l > 0 ? u : -u;
    }),
  }));

  let witnesses: IsomorphismWitnessBundle | undefined;
  if (includeWitnesses && simplified.witnesses) {
    const localPres: RawPresentation = {
      generators: Array.from({ length: localRank }, (_, i) => i + 1),
      relators: localRelators,
    };
    const simpPres: RawPresentation = {
      generators: simplified.activeGens,
      relators: simplified.relators,
    };
    const flatStd = flattenStandardPresentation(standard);

    const bijWitnesses: IsomorphismWitnessBundle = {
      phiRelatorWitnesses: simplified.relators.map((r) =>
        findCyclicConjugateWitness(
          substituteWord(r, activeToFlatStd),
          flatStd.relators
        )
      ),
      psiRelatorWitnesses: flatStd.relators.map((s) =>
        findCyclicConjugateWitness(
          substituteWord(s, flatStdToActive),
          simplified.relators
        )
      ),
      psiPhiIdentityWitnesses: simplified.activeGens.map(() => []),
      phiPsiIdentityWitnesses: flatStd.generators.map(() => []),
    };

    const composed = composeIsomorphismWitnesses({
      source: localPres,
      middle: simpPres,
      target: flatStd,
      phi1: simplified.origToActive,
      psi1: simplified.activeToOrig,
      witnesses1: simplified.witnesses,
      phi2: activeToFlatStd,
      psi2: flatStdToActive,
      witnesses2: bijWitnesses,
    });

    const relabelToUser = (
      wit: ConjugateProductWitness
    ): ConjugateProductWitness =>
      wit.map((f) => ({
        conjugator: f.conjugator.map((l) => {
          const u = uniqueGens[Math.abs(l) - 1];
          return l > 0 ? u : -u;
        }),
        relatorIndex: f.relatorIndex,
        sign: f.sign,
      }));

    witnesses = {
      phiRelatorWitnesses: composed.witnesses.phiRelatorWitnesses,
      psiRelatorWitnesses: composed.witnesses.psiRelatorWitnesses.map(relabelToUser),
      psiPhiIdentityWitnesses:
        composed.witnesses.psiPhiIdentityWitnesses.map(relabelToUser),
      phiPsiIdentityWitnesses: composed.witnesses.phiPsiIdentityWitnesses,
    };
  }

  return {
    standard,
    toStandard,
    fromStandard,
    eliminatedAbbreviations,
    witnesses,
  };
}

/**
 * Standardizes a raw presentation and deterministically computes the exact
 * conjugate-product witness bundle proving the raw <-> standard isomorphism.
 */
export function standardizePresentationWithWitnesses(
  input: RawPresentation
): StandardizationResult & { witnesses: IsomorphismWitnessBundle } {
  const res = standardizePresentation(input, { includeWitnesses: true });
  return res as StandardizationResult & { witnesses: IsomorphismWitnessBundle };
}

/**
 * Builds an exact identity standardization result (with zero-search witnesses)
 * for a presentation that is already in canonical standard form.
 */
export function buildIdentityStandardizationWithWitnesses(
  standard: StandardPresentation
): StandardizationResult & { witnesses: IsomorphismWitnessBundle } {
  const flat = flattenStandardPresentation(standard);
  const id = buildIdentityIsomorphismWitness(flat);
  return {
    standard,
    toStandard: id.phi,
    fromStandard: id.psi,
    eliminatedAbbreviations: [],
    witnesses: id.witnesses,
  };
}

/**
 * Checks whether a parsed raw presentation is already literally in canonical
 * standard form (generators 1..rank in order and relators matching the
 * flattened canonical standard presentation verbatim).
 * Returns the StandardPresentation if already standard, or null otherwise.
 */
export function checkRawPresentationStandard(
  raw: RawPresentation
): StandardPresentation | null {
  const n = raw.generators.length;
  for (let i = 0; i < n; i++) {
    if (raw.generators[i] !== i + 1) return null;
  }
  for (let i = 0; i < raw.relators.length; i++) {
    if (raw.relators[i].length === 0) return null;
  }

  const std = standardizePresentation(raw, { includeWitnesses: false }).standard;
  const flat = flattenStandardPresentation(std);
  if (flat.generators.length !== n) return null;
  if (flat.relators.length !== raw.relators.length) return null;
  for (let i = 0; i < raw.relators.length; i++) {
    if (!wordsEqual(raw.relators[i], flat.relators[i])) return null;
  }
  return std;
}
