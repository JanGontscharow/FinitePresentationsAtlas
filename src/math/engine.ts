import { autoProveIsomorphism } from './isomorphism/autoProver';
import type {
  AtlasMathEngine,
  EnumerateResult,
  GeneratorMap,
  InvariantRecord,
  IsomorphismWitnessBundle,
  PartitionSpec,
  RawPresentation,
  StandardizationResult,
  StandardPresentation,
  VerificationResult,
  VerifyOptions,
} from './representation/contracts';
import { enumeratePartitionSlice } from './enumeration/enumerate';
import { computeDecidableInvariants } from './invariants/invariants';
import { standardizePresentation } from './enumeration/standardize';
import { verifyIsomorphismCertificate } from './isomorphism/verifyCertificate';

/**
 * Pure TypeScript reference implementation of all 4 AtlasMathEngine contracts.
 * Can be swapped independently of UI components (e.g. for Web Worker or remote backend).
 */
export const localMathEngine: AtlasMathEngine = {
  standardize(presentation: RawPresentation): StandardizationResult {
    return standardizePresentation(presentation);
  },

  async enumerate(
    spec: PartitionSpec,
    offset: number,
    limit: number
  ): Promise<EnumerateResult> {
    return enumeratePartitionSlice(spec, offset, limit);
  },

  async verifyIsomorphism(
    source: StandardPresentation,
    target: StandardPresentation,
    phi: GeneratorMap,
    psi: GeneratorMap,
    witnesses?: IsomorphismWitnessBundle,
    options?: VerifyOptions
  ): Promise<VerificationResult> {
    if (witnesses) {
      return verifyIsomorphismCertificate(source, target, phi, psi, witnesses);
    }
    return autoProveIsomorphism(source, target, phi, psi, options);
  },

  async computeInvariants(
    presentation: StandardPresentation
  ): Promise<InvariantRecord[]> {
    return computeDecidableInvariants(presentation);
  },
};

let activeEngine: AtlasMathEngine = localMathEngine;

export function getMathEngine(): AtlasMathEngine {
  return activeEngine;
}

export function setMathEngine(engine: AtlasMathEngine): void {
  activeEngine = engine;
}
