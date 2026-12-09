#!/usr/bin/env node
// Lightweight review aid: compares committed upstream paths, not behavior.
import {execFileSync} from 'node:child_process';
import {readFileSync, existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export function affectedPaths(watched, changed) {
  return changed.filter(path => watched.some(root => path === root || path.startsWith(root + '/')));
}

export function inspectRegistry(registry, phaseDir, target = 'HEAD', root = process.cwd()) {
  if (registry.schema !== 1 || !Array.isArray(registry.contracts)) throw Error('Unsupported contract registry');
  const git = (...args) => execFileSync('git', ['-C', phaseDir, ...args], {encoding:'utf8', maxBuffer:32*1024*1024}).trimEnd();
  const targetSha = git('rev-parse', '--verify', `${target}^{commit}`);
  const seen = new Set(), changesByReference = new Map();
  const rows = registry.contracts.map(contract => {
    const {id, reference, upstream, mesa, evidence, observable, divergence, status} = contract;
    if (typeof id !== 'string' || !id || seen.has(id)) throw Error(`Invalid or duplicate contract id: ${id}`);
    seen.add(id);
    if (!/^[a-f0-9]{40}$/.test(reference) || !Array.isArray(upstream) || !upstream.length || !Array.isArray(mesa) || !mesa.length || !Array.isArray(evidence) || !evidence.length || !observable || !divergence || !['open','partial','verified'].includes(status)) throw Error(`Incomplete contract: ${id}`);
    for (const path of [...upstream, ...mesa, ...evidence]) {
      if (typeof path !== 'string' || !path || path.startsWith('/') || path.split('/').includes('..')) throw Error(`Invalid path in ${id}`);
    }
    for (const path of upstream) {
      try { git('cat-file', '-e', `${reference}:${path}`); }
      catch { throw Error(`Missing upstream path at ${reference}: ${path}`); }
    }
    for (const path of [...mesa,...evidence]) if (!existsSync(resolve(root, path))) throw Error(`Missing Mesa path: ${path}`);
    if (!changesByReference.has(reference)) {
      const raw = execFileSync('git',['-C',phaseDir,'diff','--no-renames','--name-only','-z',reference,targetSha,'--'],{maxBuffer:32*1024*1024});
      changesByReference.set(reference,raw.toString('utf8').split('\0').filter(Boolean));
    }
    const changed = affectedPaths(upstream,changesByReference.get(reference));
    return {id, reference, status, reevaluate:changed.length > 0, changed};
  });
  return {target:targetSha, limitations:'Path-based review hint only: does not follow transitive dependencies or prove behavior; compare committed trees, not working files.', contracts:rows};
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args=process.argv.slice(2), fail=args.includes('--fail-on-change');
    const positional=args.filter(arg=>arg!=='--fail-on-change');
    if (positional.length < 1 || positional.length > 2) throw Error('Usage: node scripts/phase-contracts.mjs <upstream-checkout> [target-commit] [--fail-on-change]');
    const registry=JSON.parse(readFileSync('docs/phase-contracts.json','utf8'));
    const report=inspectRegistry(registry,resolve(positional[0]),positional[1] ?? 'HEAD');
    console.log(JSON.stringify(report,null,2));
    if (fail && report.contracts.some(row=>row.reevaluate)) process.exitCode=2;
  } catch (error) { console.error(error.message); process.exitCode=1; }
}
