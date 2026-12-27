import {
  intToSubscript,
  letterToString,
  wordToDisplay,
} from './alphabet';
import {
  decodeCanonicalId,
  flattenCanonicalPresentation,
} from './canonicalId';
import type {
  ConjugateProductWitness,
  IsomorphismCertificate,
  SignedWord,
} from './contracts';
import { buildIsomorphismObligations } from './verifyCertificate';

export interface FormattedObligationProof {
  kindLabel: string;
  lhsExpr: string;
  targetWord: string;
  witnessExpr: string;
  expandedWitnessExpr: string;
  factorCount: number;
}

/**
 * Formats a conjugate-product witness as a standard mathematical expression:
 *   e.g. (a)·s₁·(A) · (ba)·s₂⁻¹·(AB)
 * or with expanded relator words:
 *   e.g. (a)·(abAB)·(A) · (ba)·(b²)⁻¹·(AB)
 */
export function formatWitnessExpression(
  witness: ConjugateProductWitness,
  relators: readonly SignedWord[],
  relatorSymbol: 'r' | 's',
  wordStyle: 'case' | 'inverse' = 'case',
  expanded = false
): string {
  if (witness.length === 0) return '1';

  return witness
    .map((factor) => {
      const sub = intToSubscript(factor.relatorIndex + 1);
      const relWord = relators[factor.relatorIndex];
      const baseRel =
        expanded && relWord
          ? `(${wordToDisplay(relWord, wordStyle)})`
          : `${relatorSymbol}${sub}`;
      const signedRel = factor.sign === -1 ? `${baseRel}⁻¹` : baseRel;

      if (factor.conjugator.length === 0) {
        return signedRel;
      }
      const u = wordToDisplay(factor.conjugator, wordStyle);
      const uInv = wordToDisplay(
        factor.conjugator
          .slice()
          .reverse()
          .map((l) => -l),
        wordStyle
      );
      return `(${u})${signedRel}(${uInv})`;
    })
    .join(' · ');
}

/**
 * Formats all |R| + |S| + |X| + |Y| obligation proofs of a verified isomorphism
 * certificate into readable mathematical equations.
 */
export function formatCertificateProofs(
  cert: IsomorphismCertificate,
  wordStyle: 'case' | 'inverse' = 'case'
): FormattedObligationProof[] {
  const source = decodeCanonicalId(cert.sourceId);
  const target = decodeCanonicalId(cert.targetId);
  const flatSource = flattenCanonicalPresentation(source);
  const flatTarget = flattenCanonicalPresentation(target);
  const obligations = buildIsomorphismObligations(source, target, cert.phi, cert.psi);

  const rows: FormattedObligationProof[] = [];

  obligations.phiRelators.forEach((ob, i) => {
    const w = cert.witnesses.phiRelatorWitnesses[i] ?? [];
    rows.push({
      kindLabel: 'Φ preserves relator',
      lhsExpr: `Φ(r${intToSubscript(i + 1)})`,
      targetWord: wordToDisplay(ob.word, wordStyle),
      witnessExpr: formatWitnessExpression(w, flatTarget.relators, 's', wordStyle, false),
      expandedWitnessExpr: formatWitnessExpression(w, flatTarget.relators, 's', wordStyle, true),
      factorCount: w.length,
    });
  });

  obligations.psiRelators.forEach((ob, j) => {
    const w = cert.witnesses.psiRelatorWitnesses[j] ?? [];
    rows.push({
      kindLabel: 'Ψ preserves relator',
      lhsExpr: `Ψ(s${intToSubscript(j + 1)})`,
      targetWord: wordToDisplay(ob.word, wordStyle),
      witnessExpr: formatWitnessExpression(w, flatSource.relators, 'r', wordStyle, false),
      expandedWitnessExpr: formatWitnessExpression(w, flatSource.relators, 'r', wordStyle, true),
      factorCount: w.length,
    });
  });

  obligations.psiPhiIds.forEach((ob, k) => {
    const w = cert.witnesses.psiPhiIdentityWitnesses[k] ?? [];
    const gen = letterToString(k + 1, true);
    rows.push({
      kindLabel: 'Ψ ∘ Φ = id',
      lhsExpr: `Ψ(Φ(${gen}))·${gen}⁻¹`,
      targetWord: wordToDisplay(ob.word, wordStyle),
      witnessExpr: formatWitnessExpression(w, flatSource.relators, 'r', wordStyle, false),
      expandedWitnessExpr: formatWitnessExpression(w, flatSource.relators, 'r', wordStyle, true),
      factorCount: w.length,
    });
  });

  obligations.phiPsiIds.forEach((ob, l) => {
    const w = cert.witnesses.phiPsiIdentityWitnesses[l] ?? [];
    const gen = letterToString(l + 1, true);
    rows.push({
      kindLabel: 'Φ ∘ Ψ = id',
      lhsExpr: `Φ(Ψ(${gen}))·${gen}⁻¹`,
      targetWord: wordToDisplay(ob.word, wordStyle),
      witnessExpr: formatWitnessExpression(w, flatTarget.relators, 's', wordStyle, false),
      expandedWitnessExpr: formatWitnessExpression(w, flatTarget.relators, 's', wordStyle, true),
      factorCount: w.length,
    });
  });

  return rows;
}
