import { autoProveIsomorphism } from './autoProver';
import type {
  AtlasMathEngine,
  CanonicalPresentation,
  EnumerateResult,
  GeneratorMap,
  InvariantRecord,
  IsomorphismWitnessBundle,
  NormalizationResult,
  PartitionSpec,
  RawPresentation,
  VerificationResult,
  VerifyOptions,
} from './contracts';
import { enumeratePartitionSlice } from './enumerate';
import { computeDecidableInvariants } from './invariants';
import { normalizePresentation } from './normalize';
import { verifyIsomorphismCertificate } from './verifyCertificate';

/**
 * Pure TypeScript reference implementation of all 4 AtlasMathEngine contracts.
 * Can be swapped independently of UI components (e.g. for Web Worker or remote backend).
 */
export const localMathEngine: AtlasMathEngine = {
  normalize(presentation: RawPresentation): NormalizationResult {
    return normalizePresentation(presentation);
  },

  async enumerate(
    spec: PartitionSpec,
    offset: number,
    limit: number
  ): Promise<EnumerateResult> {
    return enumeratePartitionSlice(spec, offset, limit);
  },

  async verifyIsomorphism(
    source: CanonicalPresentation,
    target: CanonicalPresentation,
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
    presentation: CanonicalPresentation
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
