import {
  intToSubscript,
  letterToString,
  wordToDisplay,
} from '../representation/alphabet';
import {
  decodeStandardId,
  flattenStandardPresentation,
} from '../representation/standardId';
import type {
  ConjugateProductWitness,
  IsomorphismCertificate,
  SignedWord,
} from '../representation/contracts';
import { buildIsomorphismObligations } from './verifyCertificate';

export type ObligationGroupKind =
  | 'phi_relators'
  | 'psi_relators'
  | 'psi_phi_id'
  | 'phi_psi_id';

export interface FormattedObligationProof {
  group: ObligationGroupKind;
  kindLabel: string;
  testedLabel: string;
  testedExpr: string;
  lhsExpr: string;
  inlineLhsExpr: string;
  targetWord: string;
  witnessExpr: string;
  expandedWitnessExpr: string;
  factorCount: number;
}

export interface FormattedObligationGroup {
  kind: ObligationGroupKind;
  title: string;
  subtitle: string;
  itemUnit: 'relator' | 'generator';
  rows: FormattedObligationProof[];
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
  const source = decodeStandardId(cert.sourceId);
  const target = decodeStandardId(cert.targetId);
  const flatSource = flattenStandardPresentation(source);
  const flatTarget = flattenStandardPresentation(target);
  const obligations = buildIsomorphismObligations(source, target, cert.phi, cert.psi);

  const rows: FormattedObligationProof[] = [];

  obligations.phiRelators.forEach((ob, i) => {
    const w = cert.witnesses.phiRelatorWitnesses[i] ?? [];
    const relWord = wordToDisplay(flatSource.relators[i] ?? [], wordStyle);
    const sub = intToSubscript(i + 1);
    rows.push({
      group: 'phi_relators',
      kindLabel: 'Φ preserves relator',
      testedLabel: `Relator r${sub}`,
      testedExpr: relWord,
      lhsExpr: `Φ(r${sub})`,
      inlineLhsExpr: `Φ(${relWord})`,
      targetWord: wordToDisplay(ob.word, wordStyle),
      witnessExpr: formatWitnessExpression(w, flatTarget.relators, 's', wordStyle, false),
      expandedWitnessExpr: formatWitnessExpression(w, flatTarget.relators, 's', wordStyle, true),
      factorCount: w.length,
    });
  });

  obligations.psiRelators.forEach((ob, j) => {
    const w = cert.witnesses.psiRelatorWitnesses[j] ?? [];
    const relWord = wordToDisplay(flatTarget.relators[j] ?? [], wordStyle);
    const sub = intToSubscript(j + 1);
    rows.push({
      group: 'psi_relators',
      kindLabel: 'Ψ preserves relator',
      testedLabel: `Relator s${sub}`,
      testedExpr: relWord,
      lhsExpr: `Ψ(s${sub})`,
      inlineLhsExpr: `Ψ(${relWord})`,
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
      group: 'psi_phi_id',
      kindLabel: 'Ψ ∘ Φ = id',
      testedLabel: `Generator ${gen}`,
      testedExpr: gen,
      lhsExpr: `Ψ(Φ(${gen}))·${gen}⁻¹`,
      inlineLhsExpr: `Ψ(Φ(${gen}))·${gen}⁻¹`,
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
      group: 'phi_psi_id',
      kindLabel: 'Φ ∘ Ψ = id',
      testedLabel: `Generator ${gen}`,
      testedExpr: gen,
      lhsExpr: `Φ(Ψ(${gen}))·${gen}⁻¹`,
      inlineLhsExpr: `Φ(Ψ(${gen}))·${gen}⁻¹`,
      targetWord: wordToDisplay(ob.word, wordStyle),
      witnessExpr: formatWitnessExpression(w, flatTarget.relators, 's', wordStyle, false),
      expandedWitnessExpr: formatWitnessExpression(w, flatTarget.relators, 's', wordStyle, true),
      factorCount: w.length,
    });
  });

  return rows;
}

/**
 * Groups certificate obligation proofs into the four canonical mathematical checks:
 *   1. Well-definedness of Φ
 *   2. Well-definedness of Ψ
 *   3. Ψ ∘ Φ = id (source generators)
 *   4. Φ ∘ Ψ = id (target generators)
 */
export function formatCertificateProofGroups(
  cert: IsomorphismCertificate,
  wordStyle: 'case' | 'inverse' = 'case'
): FormattedObligationGroup[] {
  const all = formatCertificateProofs(cert, wordStyle);
  return [
    {
      kind: 'phi_relators',
      title: '1. Well-definedness of Φ',
      subtitle: 'Each source relator maps to 1 in the target group',
      itemUnit: 'relator',
      rows: all.filter((r) => r.group === 'phi_relators'),
    },
    {
      kind: 'psi_relators',
      title: '2. Well-definedness of Ψ',
      subtitle: 'Each target relator maps to 1 in the source group',
      itemUnit: 'relator',
      rows: all.filter((r) => r.group === 'psi_relators'),
    },
    {
      kind: 'psi_phi_id',
      title: '3. Forward-then-backward composition (Ψ ∘ Φ = id)',
      subtitle: 'Each source generator maps back to itself',
      itemUnit: 'generator',
      rows: all.filter((r) => r.group === 'psi_phi_id'),
    },
    {
      kind: 'phi_psi_id',
      title: '4. Backward-then-forward composition (Φ ∘ Ψ = id)',
      subtitle: 'Each target generator maps back to itself',
      itemUnit: 'generator',
      rows: all.filter((r) => r.group === 'phi_psi_id'),
    },
  ];
}
