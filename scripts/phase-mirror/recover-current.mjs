// Recover the exact CI WASM exported by transfer-current-ci.mjs without the
// Actions artifact CDN. The tree SHA comes from that successful job's notice.
// Outputs live in ignored .cache/ until verification succeeds; no Git commit.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {downloadBundle} from './git-object-bundle.mjs';

const [treeSha] = process.argv.slice(2);
if (!/^[a-f0-9]{40}$/.test(treeSha ?? '')) throw new Error('Usage: node scripts/phase-mirror/recover-current.mjs <CI tree SHA>');
const repo = 'vanTheodore/mtg';
const {manifest,bundle}=downloadBundle(treeSha);
const head = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
if (manifest.kind !== 'wasm-e2e' || manifest.head !== head || !/^\d+$/.test(manifest.run)) throw new Error('Recovery provenance does not match the current checkout');
const run = JSON.parse(execFileSync('gh',['run','view',manifest.run,'--repo',repo,'--json','headSha,workflowName,jobs'],{encoding:'utf8',maxBuffer:8*1024*1024}));
const recoveryJob = run.workflowName === 'Mesa CI'
  ? run.jobs.find(job => job.name === 'Verified E2E WASM recovery')
  : run.workflowName === 'Phase Mirror initial observations'
    ? (run.jobs.find(job => job.name === 'Verified WASM recovery channel') ?? run.jobs.find(job => job.name === 'mesa'))
    : undefined;
if (run.headSha !== head || recoveryJob?.conclusion !== 'success') throw new Error('Producing CI job is not successful at this exact head');
const hash = data => createHash('sha256').update(data).digest('hex');
const dir=resolve('.cache/phase-mirror-recovery',head);
mkdirSync(dir,{recursive:true});
writeFileSync(`${dir}/wasm.tar.gz`,bundle);
const names=execFileSync('tar',['-tzf',`${dir}/wasm.tar.gz`],{encoding:'utf8'}).trim().split('\n').sort();
const expected=['manifest.json','mtg_engine_wasm_e2e.wasm'].sort();
if (JSON.stringify(names)!==JSON.stringify(expected)) throw new Error('Unexpected archive members');
execFileSync('tar',['-xzf',`${dir}/wasm.tar.gz`,'-C',dir]);
if (hash(readFileSync(`${dir}/mtg_engine_wasm_e2e.wasm`))!==manifest.wasmSha256) throw new Error('WASM digest mismatch');
const inner=JSON.parse(readFileSync(`${dir}/manifest.json`,'utf8'));
if(inner.inputKey!==manifest.inputKey) throw new Error('Input key mismatch');
execFileSync('bun',['scripts/engine-cache.ts','verify','--kind','wasm-e2e','--dir',dir,'--require-ci'],{stdio:'inherit'});
mkdirSync('static/wasm-e2e',{recursive:true});
for (const name of expected) copyFileSync(`${dir}/${name}`,`static/wasm-e2e/${name}`);
writeFileSync('static/wasm-e2e/mtg_engine_wasm_e2e.wasm.sha256', `${manifest.wasmSha256}  static/wasm-e2e/mtg_engine_wasm_e2e.wasm\n`);
console.log(JSON.stringify({...manifest,treeSha,verifiedDirectory:dir},null,2));
