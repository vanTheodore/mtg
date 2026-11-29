import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export interface PlaywrightListReport {
  suites?: PlaywrightSuiteNode[];
  errors?: Array<{ message?: string }>;
}

export interface PlaywrightSuiteNode {
  title?: string;
  file?: string;
  suites?: PlaywrightSuiteNode[];
  specs?: Array<{
    title: string;
    file?: string;
    line?: number;
    column?: number;
    tests?: Array<{
      projectName?: string;
    }>;
  }>;
}

export interface DiscoveredTestItem {
  key: string;
  testListLine: string;
  projectName: string;
  file: string;
  titlePath: string[];
  fullTitle: string;
  line: number;
}

export interface DurationCatalog {
  schemaVersion: number;
  defaultSpecSeconds: number;
  perTestOverridesSeconds: Record<string, Record<string, number>>;
  specTotalsSeconds: Record<string, number>;
}

export interface WorkUnit {
  id: string;
  file: string;
  estimatedSeconds: number;
  tests: DiscoveredTestItem[];
}

export interface ShardAssignment {
  shardIndex: number; // 1-based
  shardTotal: number;
  estimatedSeconds: number;
  testCount: number;
  unitIds: string[];
  tests: DiscoveredTestItem[];
}

export interface ShardPlan {
  shardTotal: number;
  totalDiscoveredTests: number;
  totalEstimatedSeconds: number;
  maxShardSeconds: number;
  minShardSeconds: number;
  imbalanceRatio: number;
  shards: ShardAssignment[];
}

export const DEFAULT_BROWSER_GREP_INVERT = 'MESA_EVIDENCE_UX_(DECISION|PRIORITY)';
const UX_LAB_CHUNK_SIZE = 25;

function normalizeSpecFile(file: string): string {
  const posix = file.split('\\').join('/');
  return posix.replace(/^(\.\/)?tests\/e2e\//, '');
}

export function extractDiscoveredTests(report: PlaywrightListReport): DiscoveredTestItem[] {
  const items: DiscoveredTestItem[] = [];
  const seenKeys = new Set<string>();

  const walk = (suite: PlaywrightSuiteNode, prefixTitles: string[], inheritedFile: string) => {
    const suiteFile = suite.file ? normalizeSpecFile(suite.file) : inheritedFile;
    // Top-level file suite in Playwright has `suite.title === suite.file`; don't duplicate file in titlePath
    const isFileRootSuite = Boolean(suite.file) && (!inheritedFile || suite.title === suite.file);
    const nextTitles =
      suite.title && !isFileRootSuite ? [...prefixTitles, suite.title] : prefixTitles;

    for (const spec of suite.specs ?? []) {
      const file = spec.file ? normalizeSpecFile(spec.file) : suiteFile;
      const titlePath = [...nextTitles, spec.title];
      const fullTitle = titlePath.join(' › ');
      const projects =
        spec.tests && spec.tests.length > 0
          ? spec.tests.map((t) => t.projectName || 'chromium')
          : ['chromium'];

      for (const projectName of projects) {
        const testListLine = `[${projectName}] › ${file} › ${fullTitle}`;
        const key = `${projectName}::${file}::${fullTitle}`;
        if (seenKeys.has(key)) {
          throw new Error(`duplicate discovered Playwright test key: ${key}`);
        }
        seenKeys.add(key);
        items.push({
          key,
          testListLine,
          projectName,
          file,
          titlePath,
          fullTitle,
          line: spec.line ?? 1
        });
      }
    }

    for (const child of suite.suites ?? []) {
      walk(child, nextTitles, suiteFile);
    }
  };

  for (const rootSuite of report.suites ?? []) {
    walk(rootSuite, [], '');
  }

  return items;
}

export function buildWorkUnits(
  discovered: DiscoveredTestItem[],
  catalog: DurationCatalog
): WorkUnit[] {
  const byFile = new Map<string, DiscoveredTestItem[]>();
  for (const item of discovered) {
    const bucket = byFile.get(item.file) ?? [];
    bucket.push(item);
    byFile.set(item.file, bucket);
  }

  const units: WorkUnit[] = [];
  const sortedFiles = [...byFile.keys()].sort();

  for (const file of sortedFiles) {
    const fileTests = byFile.get(file)!;

    if (file === 'ux-themes.spec.ts') {
      const overrides = catalog.perTestOverridesSeconds[file] ?? {};
      const fallback = overrides.default ?? 65;
      fileTests.forEach((t, idx) => {
        const est = overrides[t.fullTitle] ?? fallback;
        units.push({
          id: `${file}#${idx + 1}`,
          file,
          estimatedSeconds: est,
          tests: [t]
        });
      });
      continue;
    }

    if (file === 'ux-lab.spec.ts') {
      const perTest = catalog.perTestOverridesSeconds[file]?.default ?? 2.2;
      for (let i = 0; i < fileTests.length; i += UX_LAB_CHUNK_SIZE) {
        const slice = fileTests.slice(i, i + UX_LAB_CHUNK_SIZE);
        const chunkIdx = Math.floor(i / UX_LAB_CHUNK_SIZE) + 1;
        units.push({
          id: `${file}#chunk-${chunkIdx}`,
          file,
          estimatedSeconds: Number((slice.length * perTest).toFixed(2)),
          tests: slice
        });
      }
      continue;
    }

    const estTotal = catalog.specTotalsSeconds[file] ?? catalog.defaultSpecSeconds;
    units.push({
      id: file,
      file,
      estimatedSeconds: estTotal,
      tests: fileTests
    });
  }

  return units;
}

export function createBalancedShardPlan(
  discovered: DiscoveredTestItem[],
  shardTotal: number,
  catalog: DurationCatalog
): ShardPlan {
  if (!Number.isInteger(shardTotal) || shardTotal < 1) {
    throw new Error(`shardTotal must be a positive integer; got ${String(shardTotal)}`);
  }
  if (discovered.length === 0) {
    throw new Error('cannot plan shards for 0 discovered tests');
  }

  const units = buildWorkUnits(discovered, catalog);
  // Longest Processing Time First (LPT) with deterministic lexicographic tie-breaker
  const sortedUnits = [...units].sort((a, b) => {
    if (b.estimatedSeconds !== a.estimatedSeconds) {
      return b.estimatedSeconds - a.estimatedSeconds;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const shards: ShardAssignment[] = Array.from({ length: shardTotal }, (_, idx) => ({
    shardIndex: idx + 1,
    shardTotal,
    estimatedSeconds: 0,
    testCount: 0,
    unitIds: [],
    tests: []
  }));

  for (const unit of sortedUnits) {
    // Choose shard with minimum estimatedSeconds; break ties by testCount, then shardIndex
    let target = shards[0]!;
    for (let i = 1; i < shards.length; i++) {
      const candidate = shards[i]!;
      if (
        candidate.estimatedSeconds < target.estimatedSeconds ||
        (candidate.estimatedSeconds === target.estimatedSeconds &&
          candidate.testCount < target.testCount)
      ) {
        target = candidate;
      }
    }
    target.estimatedSeconds = Number((target.estimatedSeconds + unit.estimatedSeconds).toFixed(2));
    target.testCount += unit.tests.length;
    target.unitIds.push(unit.id);
    target.tests.push(...unit.tests);
  }

  // Verify exact bijective coverage across shards
  const assignedKeys = new Set<string>();
  let totalAssigned = 0;
  for (const shard of shards) {
    // Keep tests within each shard sorted in canonical discovery order
    const orderIndex = new Map(discovered.map((d, idx) => [d.key, idx]));
    shard.tests.sort((a, b) => (orderIndex.get(a.key) ?? 0) - (orderIndex.get(b.key) ?? 0));
    for (const t of shard.tests) {
      if (assignedKeys.has(t.key)) {
        throw new Error(`shard planner invariant violation: duplicate test ${t.key}`);
      }
      assignedKeys.add(t.key);
      totalAssigned += 1;
    }
  }

  if (totalAssigned !== discovered.length || assignedKeys.size !== discovered.length) {
    throw new Error(
      `shard planner invariant violation: discovered ${discovered.length} tests but assigned ${totalAssigned}`
    );
  }

  const totalEstimatedSeconds = Number(
    shards.reduce((acc, s) => acc + s.estimatedSeconds, 0).toFixed(2)
  );
  const maxShardSeconds = Math.max(...shards.map((s) => s.estimatedSeconds));
  const minShardSeconds = Math.min(...shards.map((s) => s.estimatedSeconds));
  const idealPerShard = totalEstimatedSeconds / shardTotal;
  const imbalanceRatio = idealPerShard > 0 ? Number((maxShardSeconds / idealPerShard).toFixed(3)) : 1;

  return {
    shardTotal,
    totalDiscoveredTests: discovered.length,
    totalEstimatedSeconds,
    maxShardSeconds,
    minShardSeconds,
    imbalanceRatio,
    shards
  };
}

function parseFlag(argv: string[], flag: string): string | undefined {
  const idx = argv.indexOf(flag);
  return idx >= 0 ? argv[idx + 1] : undefined;
}

function cleanDiscoveryEnv(): Record<string, string | undefined> {
  const copy: Record<string, string | undefined> = { ...process.env };
  delete copy.PLAYWRIGHT_JSON_OUTPUT_NAME;
  delete copy.PLAYWRIGHT_JSON_OUTPUT_DIR;
  delete copy.PLAYWRIGHT_JSON_OUTPUT_FILE;
  return copy;
}

function runPlaywrightDiscovery(grepInvert: string): PlaywrightListReport {
  const args = ['--bun', 'playwright', 'test', '--list', '--reporter=json'];
  if (grepInvert) {
    args.push('--grep-invert', grepInvert);
  }
  const proc = Bun.spawnSync(['bun', ...args], {
    stdout: 'pipe',
    stderr: 'pipe',
    env: cleanDiscoveryEnv()
  });
  if (proc.exitCode !== 0) {
    const errText = new TextDecoder().decode(proc.stderr);
    throw new Error(`playwright --list failed (exit ${proc.exitCode}): ${errText}`);
  }
  const raw = new TextDecoder().decode(proc.stdout);
  const parsed = JSON.parse(raw) as PlaywrightListReport;
  if (parsed.errors && parsed.errors.length > 0) {
    throw new Error(
      `playwright discovery reported errors: ${parsed.errors.map((e) => e.message).join('; ')}`
    );
  }
  return parsed;
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const shardsCount = Number(parseFlag(argv, '--shards') ?? '2');
  const outDir = resolve(parseFlag(argv, '--out-dir') ?? 'test-results/shard-plan');
  const discoveredInputPath = parseFlag(argv, '--discovered');
  const durationsPath = resolve(
    parseFlag(argv, '--durations') ?? 'docs/ci-e2e-durations.json'
  );
  const grepInvert = parseFlag(argv, '--grep-invert') ?? DEFAULT_BROWSER_GREP_INVERT;
  const verifyPlaywright = argv.includes('--verify-playwright');

  if (!existsSync(durationsPath)) {
    console.error(`missing duration catalog: ${durationsPath}`);
    process.exit(2);
  }

  const catalog = JSON.parse(readFileSync(durationsPath, 'utf8')) as DurationCatalog;
  const listReport = discoveredInputPath
    ? (JSON.parse(readFileSync(resolve(discoveredInputPath), 'utf8')) as PlaywrightListReport)
    : runPlaywrightDiscovery(grepInvert);

  const discovered = extractDiscoveredTests(listReport);
  const plan = createBalancedShardPlan(discovered, shardsCount, catalog);

  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'discovered.json'), JSON.stringify(listReport, null, 2) + '\n');

  for (const shard of plan.shards) {
    const listFile = join(outDir, `shard-${shard.shardIndex}-of-${plan.shardTotal}.txt`);
    const content = shard.tests.map((t) => t.testListLine).join('\n') + '\n';
    writeFileSync(listFile, content);

    if (verifyPlaywright && shard.tests.length > 0) {
      const check = Bun.spawnSync(
        ['bun', '--bun', 'playwright', 'test', '--test-list', listFile, '--list', '--reporter=json'],
        { stdout: 'pipe', stderr: 'pipe', env: cleanDiscoveryEnv() }
      );
      if (check.exitCode !== 0) {
        console.error(`playwright --test-list verification failed for shard ${shard.shardIndex}`);
        process.exit(1);
      }
      const shardListed = extractDiscoveredTests(
        JSON.parse(new TextDecoder().decode(check.stdout)) as PlaywrightListReport
      );
      if (shardListed.length !== shard.tests.length) {
        console.error(
          `shard ${shard.shardIndex} listed ${shardListed.length} tests, expected ${shard.tests.length}`
        );
        process.exit(1);
      }
    }
  }

  writeFileSync(join(outDir, 'plan.json'), JSON.stringify(plan, null, 2) + '\n');

  const shardSummary = plan.shards
    .map((s) => `S${s.shardIndex}:${s.testCount}t/~${Math.round(s.estimatedSeconds)}s`)
    .join(', ');
  console.log(
    `planned ${plan.totalDiscoveredTests} tests across ${plan.shardTotal} shards (${shardSummary}, imbalance=${plan.imbalanceRatio}x)`
  );
}
