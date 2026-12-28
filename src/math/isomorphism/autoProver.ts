import { flattenStandardPresentation } from '../representation/standardId';
import type {
  ConjugateFactor,
  ConjugateProductWitness,
  GeneratorMap,
  IsomorphismWitnessBundle,
  RawPresentation,
  SignedWord,
  StandardPresentation,
  VerificationResult,
  VerifyOptions,
} from '../representation/contracts';
import {
  concatWords,
  freelyReduce,
  lenlexLess,
  wordsEqual,
} from '../representation/freeGroup';
import {
  buildRawIsomorphismObligations,
  validateRawGeneratorMap,
  verifyRawIsomorphismCertificate,
} from './verifyCertificate';

// ============================================================================
// Proof-Carrying DAG Representation (O(1) during Knuth-Bendix search)
// ============================================================================

type ProofNode =
  | { kind: 'empty' }
  | { kind: 'relator'; relatorIndex: number; sign: 1 | -1 }
  | { kind: 'concat'; left: ProofNode; right: ProofNode }
  | { kind: 'inv'; inner: ProofNode }
  | { kind: 'conj'; prefix: number[]; inner: ProofNode };

const EMPTY_PROOF: ProofNode = { kind: 'empty' };

function pConcat(a: ProofNode, b: ProofNode): ProofNode {
  if (a.kind === 'empty') return b;
  if (b.kind === 'empty') return a;
  return { kind: 'concat', left: a, right: b };
}

function pInv(a: ProofNode): ProofNode {
  if (a.kind === 'empty') return EMPTY_PROOF;
  if (a.kind === 'inv') return a.inner;
  if (a.kind === 'relator') {
    return {
      kind: 'relator',
      relatorIndex: a.relatorIndex,
      sign: a.sign === 1 ? -1 : 1,
    };
  }
  return { kind: 'inv', inner: a };
}

function pConj(prefix: number[], inner: ProofNode): ProofNode {
  if (inner.kind === 'empty' || prefix.length === 0) return inner;
  return { kind: 'conj', prefix, inner };
}

/**
 * Flattens a ProofNode DAG into a simplified ConjugateProductWitness,
 * cancelling adjacent inverse conjugate factors on the fly.
 */
function flattenProof(
  root: ProofNode,
  maxFactors = 50_000
): ConjugateProductWitness {
  const out: ConjugateFactor[] = [];

  interface Frame {
    node: ProofNode;
    prefix: number[];
    inverted: boolean;
  }

  const stack: Frame[] = [{ node: root, prefix: [], inverted: false }];

  while (stack.length > 0) {
    const { node, prefix, inverted } = stack.pop()!;
    switch (node.kind) {
      case 'empty':
        break;
      case 'relator': {
        const sign: 1 | -1 = inverted
          ? node.sign === 1
            ? -1
            : 1
          : node.sign;
        const conj = freelyReduce(prefix);
        // Cancel immediately with previous factor if exact inverse
        if (out.length > 0) {
          const prev = out[out.length - 1];
          if (
            prev.relatorIndex === node.relatorIndex &&
            prev.sign === -sign &&
            wordsEqual(prev.conjugator, conj)
          ) {
            out.pop();
            break;
          }
        }
        if (out.length >= maxFactors) {
          throw new Error(
            `Synthesized witness exceeded maximum factor limit (${maxFactors})`
          );
        }
        out.push({ conjugator: conj, relatorIndex: node.relatorIndex, sign });
        break;
      }
      case 'inv':
        stack.push({ node: node.inner, prefix, inverted: !inverted });
        break;
      case 'conj': {
        const nextPrefix = freelyReduce(concatWords(prefix, node.prefix));
        stack.push({ node: node.inner, prefix: nextPrefix, inverted });
        break;
      }
      case 'concat':
        // LIFO stack: push second operand first so first operand executes first
        if (!inverted) {
          stack.push({ node: node.right, prefix, inverted: false });
          stack.push({ node: node.left, prefix, inverted: false });
        } else {
          // (A * B)^-1 = B^-1 * A^-1
          stack.push({ node: node.left, prefix, inverted: true });
          stack.push({ node: node.right, prefix, inverted: true });
        }
        break;
    }
  }

  return out;
}

// ============================================================================
// Proof-Carrying Knuth-Bendix Rewriting System
// ============================================================================

interface ProofRule {
  lhs: number[];
  rhs: number[];
  /** Proof invariant: eval(proof) =_{F} lhs * inv(rhs) */
  proof: ProofNode;
}

class ProofRewritingSystem {
  rules: ProofRule[] = [];

  constructor(generators: readonly number[], relators: readonly SignedWord[]) {
    // Free-group cancellation rules (zero relator witness needed)
    for (const g of generators) {
      this.pushRule([g, -g], [], EMPTY_PROOF);
      this.pushRule([-g, g], [], EMPTY_PROOF);
    }
    // Presentation relator rules: r_j -> ε with witness [{ conj: [], relatorIndex: j, sign: +1 }]
    for (let j = 0; j < relators.length; j++) {
      const rel = Array.from(relators[j]);
      if (rel.length > 0) {
        this.pushRule(rel, [], { kind: 'relator', relatorIndex: j, sign: 1 });
      }
    }
  }

  /**
   * Rewrites `w` using current rules, returning `{ word: w', proof }`
   * such that `eval(proof) =_{F} w * inv(w')`.
   */
  rewriteWithProof(w: SignedWord): { word: number[]; proof: ProofNode } {
    const out: number[] = [];
    // Pending letters stored reversed so pop() takes the next front letter in O(1)
    const pending: number[] = [];
    for (let i = w.length - 1; i >= 0; i--) {
      pending.push(w[i]);
    }
    let proof: ProofNode = EMPTY_PROOF;

    while (pending.length > 0) {
      out.push(pending.pop()!);
      for (let r = 0; r < this.rules.length; r++) {
        const rule = this.rules[r];
        const lhs = rule.lhs;
        const m = lhs.length;
        if (m > out.length) continue;

        let match = true;
        const start = out.length - m;
        for (let k = 0; k < m; k++) {
          if (out[start + k] !== lhs[k]) {
            match = false;
            break;
          }
        }
        if (match) {
          // Prefix before matched lhs is out[0..start-1]
          if (rule.proof.kind !== 'empty') {
            const prefix = start === 0 ? [] : out.slice(0, start);
            proof = pConcat(proof, pConj(prefix, rule.proof));
          }
          out.length = start;
          // Push rhs onto pending (reversed so rhs[0] pops next)
          const rhs = rule.rhs;
          for (let k = rhs.length - 1; k >= 0; k--) {
            pending.push(rhs[k]);
          }
          break;
        }
      }
    }

    return { word: out, proof };
  }

  /**
   * Adds equation p = q backed by `eqProof` (eval(eqProof) =_{F} p * inv(q)).
   */
  pushRule(p: SignedWord, q: SignedWord, eqProof: ProofNode): void {
    if (wordsEqual(p, q)) return;
    const ra = this.rewriteWithProof(p); // eval(ra.proof) = p * inv(a)
    const rb = this.rewriteWithProof(q); // eval(rb.proof) = q * inv(b)
    if (wordsEqual(ra.word, rb.word)) return;

    if (lenlexLess(ra.word, rb.word)) {
      // Orient b -> a; need b * inv(a) = (b * q^-1)(q * p^-1)(p * a^-1)
      const ruleProof = pConcat(pConcat(pInv(rb.proof), pInv(eqProof)), ra.proof);
      this.rules.push({ lhs: rb.word, rhs: ra.word, proof: ruleProof });
    } else {
      // Orient a -> b; need a * inv(b) = (a * p^-1)(p * q^-1)(q * b^-1)
      const ruleProof = pConcat(pConcat(pInv(ra.proof), eqProof), rb.proof);
      this.rules.push({ lhs: ra.word, rhs: rb.word, proof: ruleProof });
    }
  }

  resolveOverlaps(r1: ProofRule, r2: ProofRule): void {
    const p1 = r1.lhs;
    const q1 = r1.rhs;
    const p2 = r2.lhs;
    const q2 = r2.rhs;

    for (let start = 0; start < p1.length; start++) {
      const suffixLen = p1.length - start;

      // Case 1: suffix of p1 is a prefix of p2 (p1 = a*s, p2 = s*b)
      if (suffixLen <= p2.length) {
        let isPref = true;
        for (let k = 0; k < suffixLen; k++) {
          if (p1[start + k] !== p2[k]) {
            isPref = false;
            break;
          }
        }
        if (isPref) {
          const a = p1.slice(0, start);
          const b = p2.slice(suffixLen);
          // (q1 * b)(a * q2)^-1 = eval(inv(r1.proof) * conj(a, r2.proof))
          const eqProof = pConcat(pInv(r1.proof), pConj(a, r2.proof));
          this.pushRule(concatWords(q1, b), concatWords(a, q2), eqProof);
        }
      }

      // Case 2: p2 is a subword of p1 starting at `start` (p1 = a*p2*b)
      if (p2.length <= suffixLen) {
        let isSub = true;
        for (let k = 0; k < p2.length; k++) {
          if (p1[start + k] !== p2[k]) {
            isSub = false;
            break;
          }
        }
        if (isSub) {
          const a = p1.slice(0, start);
          const b = p1.slice(start + p2.length);
          // q1 * (a * q2 * b)^-1 = eval(inv(r1.proof) * conj(a, r2.proof))
          const eqProof = pConcat(pInv(r1.proof), pConj(a, r2.proof));
          this.pushRule(q1, concatWords(a, q2, b), eqProof);
        }
      }
    }
  }
}

/**
 * Strips maximal conjugating prefix u from a freely reduced word w = u * v * u^-1.
 */
function splitCyclicConjugator(w: SignedWord): {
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

interface WordTrivialityOutcome {
  status: 'verified' | 'invalid' | 'timeout';
  witness?: ConjugateProductWitness;
}

/**
 * Runs proof-carrying Knuth-Bendix completion on a batch of words in a presentation
 * over arbitrary positive generator indices `generators`.
 */
export function proveWordsTrivialForGenerators(
  words: readonly SignedWord[],
  generators: readonly number[],
  relators: readonly SignedWord[],
  options: VerifyOptions = {}
): {
  status: 'verified' | 'invalid' | 'timeout';
  witnesses?: ConjugateProductWitness[];
  failedIndex?: number;
  error?: string;
} {
  const timeoutMs = options.timeoutMs ?? 3000;
  const maxRules = options.maxRules ?? 1500;
  const deadline = Date.now() + timeoutMs;

  const rws = new ProofRewritingSystem(generators, relators);
  const queue: Array<[number, number]> = [];
  for (let j = 0; j < rws.rules.length; j++) {
    for (let i = 0; i <= j; i++) {
      queue.push([i, j]);
    }
  }
  let nextPair = 0;

  const witnesses: ConjugateProductWitness[] = [];

  for (let wIdx = 0; wIdx < words.length; wIdx++) {
    const { conjugator, core } = splitCyclicConjugator(words[wIdx]);
    if (core.length === 0) {
      witnesses.push([]);
      continue;
    }

    let cur = rws.rewriteWithProof(core);
    let outcome: WordTrivialityOutcome;

    if (cur.word.length === 0) {
      outcome = {
        status: 'verified',
        witness: flattenProof(pConj(conjugator, cur.proof)),
      };
    } else {
      outcome = { status: 'timeout' };
      while (true) {
        if (Date.now() > deadline || rws.rules.length > maxRules) {
          outcome = { status: 'timeout' };
          break;
        }
        if (nextPair >= queue.length) {
          outcome = { status: 'invalid' };
          break;
        }

        const [i, j] = queue[nextPair++];
        const r1 = rws.rules[i];
        const r2 = rws.rules[j];
        const oldCount = rws.rules.length;

        rws.resolveOverlaps(r1, r2);
        if (i !== j) {
          rws.resolveOverlaps(r2, r1);
        }

        const newCount = rws.rules.length;
        if (newCount > oldCount) {
          for (let k = oldCount; k < newCount; k++) {
            for (let existing = 0; existing <= k; existing++) {
              queue.push([existing, k]);
            }
          }
          const step = rws.rewriteWithProof(cur.word);
          cur = {
            word: step.word,
            proof: pConcat(cur.proof, step.proof),
          };
          if (cur.word.length === 0) {
            try {
              outcome = {
                status: 'verified',
                witness: flattenProof(pConj(conjugator, cur.proof)),
              };
            } catch (err) {
              return {
                status: 'timeout',
                failedIndex: wIdx,
                error: err instanceof Error ? err.message : String(err),
              };
            }
            break;
          }
        }
      }
    }

    if (outcome.status !== 'verified') {
      return { status: outcome.status, failedIndex: wIdx };
    }
    witnesses.push(outcome.witness!);
  }

  return { status: 'verified', witnesses };
}

/**
 * Convenience wrapper for standard presentations over generators 1..rank.
 */
export function proveWordsTrivial(
  words: readonly SignedWord[],
  rank: number,
  relators: readonly SignedWord[],
  options: VerifyOptions = {}
): {
  status: 'verified' | 'invalid' | 'timeout';
  witnesses?: ConjugateProductWitness[];
  failedIndex?: number;
  error?: string;
} {
  const gens = Array.from({ length: rank }, (_, i) => i + 1);
  return proveWordsTrivialForGenerators(words, gens, relators, options);
}

/**
 * Semi-decidable auto-prover for arbitrary raw presentations (source, target) and
 * candidate maps (phi, psi). Synthesizes a complete IsomorphismWitnessBundle using
 * proof-carrying Knuth-Bendix completion, then runs the independent deterministic
 * verifier (`verifyRawIsomorphismCertificate`) as a mandatory soundness gate.
 */
export function autoProveRawIsomorphism(
  source: RawPresentation,
  target: RawPresentation,
  phi: GeneratorMap,
  psi: GeneratorMap,
  options: VerifyOptions = {}
): VerificationResult {
  const phiErr = validateRawGeneratorMap(
    phi,
    source.generators,
    target.generators,
    'phi'
  );
  if (phiErr) {
    return { valid: false, status: 'invalid', error: phiErr };
  }
  const psiErr = validateRawGeneratorMap(
    psi,
    target.generators,
    source.generators,
    'psi'
  );
  if (psiErr) {
    return { valid: false, status: 'invalid', error: psiErr };
  }

  const obligations = buildRawIsomorphismObligations(source, target, phi, psi);

  // Split timeout budget cleanly across the two target groups (Q and P)
  const totalTimeout = options.timeoutMs ?? 4000;
  const maxRules = options.maxRules ?? 2000;
  const startTime = Date.now();

  // 1) Prove all target-side words in Q: phi(r_i) = 1 and phi(psi(y_l)) * y_l^-1 = 1
  const targetWords = [
    ...obligations.phiRelators.map((o) => o.word),
    ...obligations.phiPsiIds.map((o) => o.word),
  ];
  const targetRes = proveWordsTrivialForGenerators(
    targetWords,
    target.generators,
    target.relators,
    { timeoutMs: Math.max(200, Math.floor(totalTimeout * 0.5)), maxRules }
  );
  if (targetRes.status !== 'verified') {
    const isRel =
      targetRes.failedIndex !== undefined &&
      targetRes.failedIndex < obligations.phiRelators.length;
    return {
      valid: false,
      status: targetRes.status,
      error:
        targetRes.error ??
        (targetRes.status === 'invalid'
          ? isRel
            ? `phi fails to preserve source relator #${(targetRes.failedIndex ?? 0) + 1}`
            : `phi ∘ psi is not the identity on target generator #${(targetRes.failedIndex ?? 0) - obligations.phiRelators.length + 1}`
          : 'Auto-verifier timed out on target group obligations. Try providing manual witnesses or increasing the budget.'),
    };
  }

  // 2) Prove all source-side words in P: psi(s_j) = 1 and psi(phi(x_k)) * x_k^-1 = 1
  const elapsed = Date.now() - startTime;
  const remainingMs = Math.max(200, totalTimeout - elapsed);
  const sourceWords = [
    ...obligations.psiRelators.map((o) => o.word),
    ...obligations.psiPhiIds.map((o) => o.word),
  ];
  const sourceRes = proveWordsTrivialForGenerators(
    sourceWords,
    source.generators,
    source.relators,
    { timeoutMs: remainingMs, maxRules }
  );
  if (sourceRes.status !== 'verified') {
    const isRel =
      sourceRes.failedIndex !== undefined &&
      sourceRes.failedIndex < obligations.psiRelators.length;
    return {
      valid: false,
      status: sourceRes.status,
      error:
        sourceRes.error ??
        (sourceRes.status === 'invalid'
          ? isRel
            ? `psi fails to preserve target relator #${(sourceRes.failedIndex ?? 0) + 1}`
            : `psi ∘ phi is not the identity on source generator #${(sourceRes.failedIndex ?? 0) - obligations.psiRelators.length + 1}`
          : 'Auto-verifier timed out on source group obligations. Try providing manual witnesses or increasing the budget.'),
    };
  }

  const phiRelCount = obligations.phiRelators.length;
  const psiRelCount = obligations.psiRelators.length;

  const bundle: IsomorphismWitnessBundle = {
    phiRelatorWitnesses: targetRes.witnesses!.slice(0, phiRelCount),
    phiPsiIdentityWitnesses: targetRes.witnesses!.slice(phiRelCount),
    psiRelatorWitnesses: sourceRes.witnesses!.slice(0, psiRelCount),
    psiPhiIdentityWitnesses: sourceRes.witnesses!.slice(psiRelCount),
  };

  // Mandatory soundness gate: every auto-synthesized witness must pass the deterministic verifier
  return verifyRawIsomorphismCertificate(source, target, phi, psi, bundle);
}

/**
 * Semi-decidable auto-prover: given standard presentations (source, target) and
 * candidate maps (phi, psi), attempts to synthesize a complete IsomorphismWitnessBundle
 * using proof-carrying Knuth-Bendix completion, then runs the independent deterministic
 * verifier (`verifyIsomorphismCertificate`) as a final soundness gate.
 */
export function autoProveIsomorphism(
  source: StandardPresentation,
  target: StandardPresentation,
  phi: GeneratorMap,
  psi: GeneratorMap,
  options: VerifyOptions = {}
): VerificationResult {
  return autoProveRawIsomorphism(
    flattenStandardPresentation(source),
    flattenStandardPresentation(target),
    phi,
    psi,
    options
  );
}
