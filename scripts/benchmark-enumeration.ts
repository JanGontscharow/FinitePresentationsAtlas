import { performance } from 'node:perf_hooks';
import { buildStandardPresentation } from '../src/math/representation/standardId';
import { generatePresentationsOrderlyByPartition } from '../src/math/enumeration/enumerate';
import { computeAbelianization } from '../src/math/invariants/invariants';
import { standardizePresentation } from '../src/math/enumeration/standardize';
import { parsePresentation } from '../src/math/representation/parser';

interface CaseSpec {
  label: string;
  maxgen: number;
  partition: number[];
  sampleLimit: number;
}

const cases: CaseSpec[] = [
  { label: 'r=2, λ=(6)', maxgen: 2, partition: [6], sampleLimit: 50 },
  { label: 'r=2, λ=(8)', maxgen: 2, partition: [8], sampleLimit: 50 },
  { label: 'r=2, λ=(10)', maxgen: 2, partition: [10], sampleLimit: 50 },
  { label: 'r=2, λ=(6,6)', maxgen: 2, partition: [6, 6], sampleLimit: 50 },
  { label: 'r=3, λ=(8)', maxgen: 3, partition: [8], sampleLimit: 50 },
  { label: 'r=3, λ=(6,4)', maxgen: 3, partition: [6, 4], sampleLimit: 50 },
  { label: 'r=4, λ=(8)', maxgen: 4, partition: [8], sampleLimit: 50 },
  { label: 'r=4, λ=(6,4)', maxgen: 4, partition: [6, 4], sampleLimit: 50 },
  { label: 'r=5, λ=(10)', maxgen: 5, partition: [10], sampleLimit: 25 },
  { label: 'r=5, λ=(6,6)', maxgen: 5, partition: [6, 6], sampleLimit: 25 },
  { label: 'r=6, λ=(12)', maxgen: 6, partition: [12], sampleLimit: 15 },
  { label: 'r=6, λ=(6,6)', maxgen: 6, partition: [6, 6], sampleLimit: 15 },
  { label: 'r=8, λ=(16)', maxgen: 8, partition: [16], sampleLimit: 10 },
];

console.log('=== Enumeration & SNF Filter Feasibility Benchmark ===');
for (const c of cases) {
  const t0 = performance.now();
  const gen = generatePresentationsOrderlyByPartition(c.partition, c.maxgen);
  let tFirst = -1;
  let count = 0;
  let snfTotalMs = 0;
  const distinctAb = new Set<string>();

  for (const comp of gen) {
    if (count === 0) tFirst = performance.now() - t0;
    const cp = buildStandardPresentation([comp]);
    const tSnf0 = performance.now();
    const ab = computeAbelianization(cp);
    snfTotalMs += performance.now() - tSnf0;
    distinctAb.add(ab.formatted);

    count++;
    if (count >= c.sampleLimit) break;
  }

  const totalMs = performance.now() - t0;
  const perItemMs = count > 0 ? (totalMs - Math.max(0, tFirst)) / Math.max(1, count - 1) : 0;
  const snfPerItemMs = count > 0 ? snfTotalMs / count : 0;

  console.log(
    `${c.label.padEnd(16)} | items=${String(count).padStart(2)} | first=${tFirst.toFixed(1).padStart(7)}ms | total=${totalMs.toFixed(1).padStart(7)}ms | perItem=${perItemMs.toFixed(2).padStart(6)}ms | SNF=${snfPerItemMs.toFixed(3)}ms/item | distinctAb=${distinctAb.size}`
  );
}

console.log('\n=== Standardization Latency Benchmark (ranks 2..10) ===');
const stdCases = [
  { label: 'r=2, len=6 (B3)', expr: 'a, b | aba = bab' },
  { label: 'r=3, len=12', expr: 'a, b, c | aabbcc, abcbC, a^2' },
  { label: 'r=5, len=20', expr: 'a, b, c, d, e | abAB, bcBC, cdCD, deDE, eaEA' },
  { label: 'r=8, len=31', expr: 'a, b, c, d, e, f, g, h | abAB, bcBC, cdCD, deDE, efEF, fgFG, ghGH, h^3' },
  { label: 'r=10, len=39', expr: 'a, b, c, d, e, f, g, h, i, j | abAB, bcBC, cdCD, deDE, efEF, fgFG, ghGH, hiHI, ijIJ, j^3' },
];
for (const sc of stdCases) {
  const parsed = parsePresentation(sc.expr);
  const t0 = performance.now();
  const res = standardizePresentation(parsed);
  const dt = performance.now() - t0;
  console.log(`${sc.label.padEnd(18)} | ${dt.toFixed(2).padStart(7)}ms | id=${res.standard.id}`);
}
