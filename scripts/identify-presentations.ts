import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { autoProveIsomorphism } from '../src/math/isomorphism/autoProver';
import {
  buildStandardPresentation,
  decodeStandardId,
} from '../src/math/representation/standardId';
import type {
  GeneratorMap,
  IsomorphismCertificate,
  StandardPresentation,
} from '../src/math/representation/contracts';
import { generateGlobalEnumeration } from '../src/math/enumeration/enumerate';
import {
  computeAbelianization,
  computeDecidableInvariants,
  detectInvariantConflicts,
} from '../src/math/invariants/invariants';
import { computeSampleStatistics } from '../src/math/graph/statistics';
import {
  comparePresentationSimplicity,
  composeGeneratorMaps,
  findTietzeSubwordSwaps,
  simplifyWithTietze,
  type TietzeReachableEntry,
} from '../src/math/isomorphism/tietzeSimplify';
import { StringUnionFind } from '../src/math/graph/unionFind';
import {
  deserializeCertificate,
  formatConnectionsJson,
  serializeCertificate,
  StaticJsonGraphStore,
  type ConnectionsFileSchema,
  type SerializedEdge,
} from '../src/storage/staticJsonStore';

/**
 * Discovers, auto-proves, and deterministically verifies isomorphism certificates
 * across the first N standard presentations in the global enumeration using
 * Havas substring-search + Nielsen/Tietze simplification and meet-in-the-middle
 * matching inside invariant buckets.
 */

const TARGET_COUNT = Number(process.argv[2] ?? 1000);
const CONNECTIONS_PATH = resolve(process.cwd(), 'public/data/connections.json');
const CREATED_AT = '2026-12-28T00:00:00Z';

function heapMB(): string {
  return (process.memoryUsage().heapUsed / (1024 * 1024)).toFixed(1);
}

function witnessFactorCount(cert: IsomorphismCertificate): number {
  const w = cert.witnesses;
  return (
    w.phiRelatorWitnesses.reduce((s, x) => s + x.length, 0) +
    w.psiRelatorWitnesses.reduce((s, x) => s + x.length, 0) +
    w.psiPhiIdentityWitnesses.reduce((s, x) => s + x.length, 0) +
    w.phiPsiIdentityWitnesses.reduce((s, x) => s + x.length, 0)
  );
}

async function main(): Promise<void> {
  const tStart = performance.now();

  // 1) Load existing curated starter edges (drop any previously auto-generated tietze edges so script is idempotent)
  const existingData = JSON.parse(
    readFileSync(CONNECTIONS_PATH, 'utf8')
  ) as ConnectionsFileSchema;

  const starterEdges: SerializedEdge[] = (existingData.edges ?? []).filter(
    (e) => !e.id.startsWith('auto_tietze_')
  );
  console.log(
    `Loaded ${starterEdges.length} curated starter edges from public/data/connections.json.`
  );

  const uf = new StringUnionFind();
  for (const raw of starterEdges) {
    uf.ensure(raw.sourceId);
    uf.ensure(raw.targetId);
    uf.union(raw.sourceId, raw.targetId);
  }

  // 2) Enumerate first TARGET_COUNT presentations
  const tEnum0 = performance.now();
  const items: StandardPresentation[] = [];
  for (const comp of generateGlobalEnumeration(2)) {
    items.push(buildStandardPresentation([comp]));
    if (items.length >= TARGET_COUNT) break;
  }
  console.log(
    `Enumerated first ${items.length} presentations in ${Math.round(
      performance.now() - tEnum0
    )} ms (heap ${heapMB()} MB).`
  );

  const newEdges: SerializedEdge[] = [];
  let provedCount = 0;
  let skippedAlreadyConnected = 0;
  let failedAutoProve = 0;
  let totalFactors = 0;

  const tryAddVerifiedEdge = (
    src: StandardPresentation,
    tgt: StandardPresentation,
    phi: GeneratorMap,
    psi: GeneratorMap,
    note: string,
    maxWitnessFactors = 120
  ): boolean => {
    if (src.id === tgt.id) return false;
    uf.ensure(src.id);
    uf.ensure(tgt.id);
    if (uf.connected(src.id, tgt.id)) {
      skippedAlreadyConnected++;
      return false;
    }

    // Soundness check 1: invariants must NEVER conflict on a candidate isomorphism
    const invSrc = computeDecidableInvariants(src);
    const invTgt = computeDecidableInvariants(tgt);
    const conflicts = detectInvariantConflicts(invSrc, invTgt);
    if (conflicts.length > 0) {
      throw new Error(
        `INVARIANT SOUNDNESS BUG detected between ${src.id} and ${tgt.id}: ${conflicts[0].message}`
      );
    }

    // Soundness check 2: proof-carrying Knuth-Bendix + deterministic van Kampen verifier
    const res = autoProveIsomorphism(src, tgt, phi, psi, {
      timeoutMs: 3000,
      maxRules: 3500,
    });
    if (!res.valid || !res.witnesses) {
      failedAutoProve++;
      return false;
    }

    const cert: IsomorphismCertificate = {
      id: `auto_tietze_${src.id}__${tgt.id}`,
      sourceId: src.id,
      targetId: tgt.id,
      phi,
      psi,
      witnesses: res.witnesses,
      verifiedBy: 'tietze-kb-v1',
      createdAt: CREATED_AT,
      note,
    };

    const factors = witnessFactorCount(cert);
    if (factors > maxWitnessFactors) {
      return false;
    }

    totalFactors += factors;
    provedCount++;
    uf.union(src.id, tgt.id);
    newEdges.push(serializeCertificate(cert));
    return true;
  };

  // 3) Pass 1: Direct Havas + Nielsen/Tietze simplification for every sampled presentation
  console.log('\n--- Pass 1: Direct Havas + Nielsen/Tietze simplification ---');
  const tPass1 = performance.now();

  for (let i = 0; i < items.length; i++) {
    const cp = items[i];
    const sim = simplifyWithTietze(cp, {
      maxStates: 80,
      maxLengthIncrease: 0,
      maxDepth: 6,
    });

    if (sim.improved) {
      tryAddVerifiedEdge(
        cp,
        sim.best,
        sim.phi,
        sim.psi,
        `Havas/Nielsen Tietze simplification: ${cp.id} ≅ ${sim.best.id}`
      );
    }

    if ((i + 1) % 100 === 0 || i + 1 === items.length) {
      console.log(
        `  Pass 1: ${i + 1}/${items.length} | proved=${provedCount} skipped=${skippedAlreadyConnected} failed=${failedAutoProve} | elapsed=${Math.round(
          performance.now() - tPass1
        )} ms | heap=${heapMB()} MB`
      );
    }
  }

  // 4) Pass 2: Meet-in-the-middle & wider (length + 1) search on remaining colliding buckets
  console.log('\n--- Pass 2: Meet-in-the-middle on remaining ambiguous buckets ---');
  const tPass2 = performance.now();

  // Map each sampled item to its current component's simplest known representative
  const getCompReps = (): Map<string, StandardPresentation> => {
    const compBest = new Map<string, StandardPresentation>();
    for (const cp of items) {
      uf.ensure(cp.id);
      const root = uf.find(cp.id);
      const existing = compBest.get(root);
      if (!existing || comparePresentationSimplicity(cp, existing) < 0) {
        compBest.set(root, cp);
      }
    }
    // Also check if a simpler target outside the sample is in the same component
    const allComps = uf.getComponents();
    for (const [root, members] of allComps.entries()) {
      if (!compBest.has(root)) continue;
      let best = compBest.get(root)!;
      for (const m of members) {
        const mcp = decodeStandardId(m);
        if (comparePresentationSimplicity(mcp, best) < 0) best = mcp;
      }
      compBest.set(root, best);
    }
    return compBest;
  };

  const compReps = getCompReps();
  // Group representatives by abelianization, then partition each abelianization
  // group into connected components of the non-conflict relation (so classes with
  // differing ranks/rank-gated invariants that do not conflict are still paired).
  const byAb = new Map<string, StandardPresentation[]>();
  for (const rep of compReps.values()) {
    const ab = computeAbelianization(rep).formatted;
    let list = byAb.get(ab);
    if (!list) {
      list = [];
      byAb.set(ab, list);
    }
    list.push(rep);
  }

  const ambiguousBuckets: StandardPresentation[][] = [];
  for (const group of byAb.values()) {
    if (group.length < 2) continue;
    const invs = group.map((cp) => computeDecidableInvariants(cp));
    const bucketUf = new StringUnionFind();
    for (const cp of group) bucketUf.ensure(cp.id);
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        if (detectInvariantConflicts(invs[i], invs[j]).length === 0) {
          bucketUf.union(group[i].id, group[j].id);
        }
      }
    }
    const idToCp = new Map(group.map((cp) => [cp.id, cp]));
    for (const members of bucketUf.getComponents().values()) {
      if (members.length >= 2) {
        ambiguousBuckets.push(members.map((id) => idToCp.get(id)!));
      }
    }
  }
  console.log(
    `  Found ${ambiguousBuckets.length} ambiguous invariant buckets (${ambiguousBuckets.reduce(
      (s, b) => s + b.length,
      0
    )} classes).`
  );

  let pass2Merges = 0;
  for (let bIdx = 0; bIdx < ambiguousBuckets.length; bIdx++) {
    const bucket = ambiguousBuckets[bIdx].sort(comparePresentationSimplicity);
    // Run wider search (length + 1, maxStates 180) on each representative in this ambiguous bucket
    const seenTargetToOwner = new Map<
      string,
      { owner: StandardPresentation; entry: TietzeReachableEntry }
    >();
    const bucketSimResults: Array<{
      rep: StandardPresentation;
      visited: Map<string, TietzeReachableEntry>;
    }> = [];

    for (const rep of bucket) {
      const sim = simplifyWithTietze(rep, {
        maxStates: 180,
        maxLengthIncrease: 1,
        maxDepth: 6,
      });
      bucketSimResults.push({ rep, visited: sim.visited });

      // First check if wider search found a strictly simpler presentation
      if (sim.improved && !uf.connected(rep.id, sim.best.id)) {
        if (
          tryAddVerifiedEdge(
            rep,
            sim.best,
            sim.phi,
            sim.psi,
            `Extended Tietze simplification: ${rep.id} ≅ ${sim.best.id}`
          )
        ) {
          pass2Merges++;
        }
      }

      // Check meet-in-the-middle against all previously expanded reps in this bucket
      for (const [midId, entry] of sim.visited.entries()) {
        const hit = seenTargetToOwner.get(midId);
        if (hit && !uf.connected(rep.id, hit.owner.id)) {
          // Compose rep -> mid -> hit.owner
          const phi = composeGeneratorMaps(entry.phi, hit.entry.psi, rep.rank);
          const psi = composeGeneratorMaps(hit.entry.phi, entry.psi, hit.owner.rank);
          if (
            tryAddVerifiedEdge(
              rep,
              hit.owner,
              phi,
              psi,
              `Meet-in-the-middle Tietze isomorphism via ${midId}`
            )
          ) {
            pass2Merges++;
            break;
          }
        } else if (!hit) {
          seenTargetToOwner.set(midId, { owner: rep, entry });
        }
      }
    }

    // Sub-pass 2b: If representatives in this bucket remain unconnected, expand
    // non-Nielsen T3+T4 subword-swap neighbors from the simplest visited states
    // and re-check meet-in-the-middle.
    const distinctRoots = new Set(bucket.map((r) => uf.find(r.id)));
    if (distinctRoots.size >= 2) {
      for (const { rep, visited } of bucketSimResults) {
        const topVisited = Array.from(visited.values())
          .sort((a, b) => comparePresentationSimplicity(a.standard, b.standard))
          .slice(0, 40);

        for (const base of topVisited) {
          const swaps = findTietzeSubwordSwaps(base.standard, {
            maxSubwordLength: 4,
            maxLengthIncrease: 2,
          });
          for (const [swapId, sw] of swaps.entries()) {
            const compEntry: TietzeReachableEntry = {
              standard: sw.standard,
              phi: composeGeneratorMaps(base.phi, sw.phi, rep.rank),
              psi: composeGeneratorMaps(sw.psi, base.psi, sw.standard.rank),
              depth: base.depth + 1,
            };

            const hit = seenTargetToOwner.get(swapId);
            if (hit && !uf.connected(rep.id, hit.owner.id)) {
              const phi = composeGeneratorMaps(compEntry.phi, hit.entry.psi, rep.rank);
              const psi = composeGeneratorMaps(hit.entry.phi, compEntry.psi, hit.owner.rank);
              if (
                tryAddVerifiedEdge(
                  rep,
                  hit.owner,
                  phi,
                  psi,
                  `Non-Nielsen T3/T4 subword-swap Tietze isomorphism via ${swapId}`,
                  180
                )
              ) {
                pass2Merges++;
              }
            } else if (!hit) {
              seenTargetToOwner.set(swapId, { owner: rep, entry: compEntry });
            }
          }
        }
      }
    }
  }
  console.log(
    `  Pass 2 complete in ${Math.round(
      performance.now() - tPass2
    )} ms: +${pass2Merges} verified merges.`
  );

  // 5) Write updated public/data/connections.json
  const allEdges = [...starterEdges, ...newEdges];
  const output: ConnectionsFileSchema = {
    schemaVersion: 1,
    edges: allEdges,
    invariants: existingData.invariants,
  };

  // Multi-line formatting keeps edge metadata human-readable and Git-diffable
  // while keeping individual witness rows compact on single lines.
  const serializedJson = formatConnectionsJson(output);
  writeFileSync(CONNECTIONS_PATH, serializedJson, 'utf8');
  console.log(
    `\nWrote ${CONNECTIONS_PATH}: ${allEdges.length} total verified edges (${(
      serializedJson.length / 1024
    ).toFixed(1)} KB, avg witness factors ${(
      totalFactors / Math.max(1, provedCount)
    ).toFixed(1)}).`
  );

  // 6) Reload fresh StaticJsonGraphStore & verify EVERY edge + compute final sample statistics!
  const tReload0 = performance.now();
  const parsed = JSON.parse(
    readFileSync(CONNECTIONS_PATH, 'utf8')
  ) as ConnectionsFileSchema;
  const store = new StaticJsonGraphStore({
    initialData: parsed,
    enableLocalStorage: false,
  });
  const loadMs = performance.now() - tReload0;
  const loadedCount = store.listAllEdges().length;
  if (loadedCount !== allEdges.length) {
    throw new Error(
      `Reload verification mismatch: expected ${allEdges.length} valid edges, got ${loadedCount}`
    );
  }

  // Also verify ZERO invariant conflicts on every single edge in connections.json
  for (const raw of parsed.edges) {
    const cert = deserializeCertificate(raw);
    const conflicts = detectInvariantConflicts(
      computeDecidableInvariants(decodeStandardId(cert.sourceId)),
      computeDecidableInvariants(decodeStandardId(cert.targetId))
    );
    if (conflicts.length > 0) {
      throw new Error(
        `Edge ${cert.id} (${cert.sourceId} <-> ${cert.targetId}) has invariant conflict: ${conflicts[0].message}`
      );
    }
  }

  const tStats0 = performance.now();
  const stats = await computeSampleStatistics(items, store, 0);
  const statsMs = performance.now() - tStats0;

  const uncertainty = stats.efficiencyMax - stats.efficiencyMin;
  console.log('\n=== FINAL STATISTICS ON FIRST', TARGET_COUNT, 'ENTRIES ===');
  console.log({
    sampleSize: stats.sampleSize,
    knownClassCount: stats.knownClassCount,
    provablyDistinctCount: stats.provablyDistinctCount,
    efficiencyMin: `${(stats.efficiencyMin * 100).toFixed(2)}%`,
    efficiencyMax: `${(stats.efficiencyMax * 100).toFixed(2)}%`,
    uncertainty: `${(uncertainty * 100).toFixed(2)}%`,
    infiniteGroupCountMin: stats.infiniteGroupCountMin,
    infiniteGroupCountMax: stats.infiniteGroupCountMax,
    knownFiniteClassCount: stats.knownFiniteClassCount,
    unknownFinitenessClassCount: stats.unknownFinitenessClassCount,
    infiniteShareMin: `${(stats.infiniteShareMin * 100).toFixed(2)}%`,
    infiniteShareMax: `${(stats.infiniteShareMax * 100).toFixed(2)}%`,
    storeLoadAndVerifyMs: Math.round(loadMs),
    statsAnalysisMs: Math.round(statsMs),
    totalScriptMs: Math.round(performance.now() - tStart),
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
