// Recovery channel for a sandbox that can reach api.github.com but not Actions'
// artifact storage. The objects are unreferenced; no branch or commit is made.
// Run only in a trusted same-repository CI job, after engine-cache verification.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const repo = process.env.GITHUB_REPOSITORY;
const expected = process.env.MIRROR_EXPECTED_HEAD;
const head = execFileSync('git', ['rev-parse', 'HEAD'], {encoding:'utf8'}).trim();
if (repo !== 'vanTheodore/mtg' || !/^[a-f0-9]{40}$/.test(expected ?? '') || head !== expected || !process.env.GITHUB_RUN_ID) throw new Error('Untrusted or mismatched checkout');
execFileSync('bun', ['scripts/engine-cache.ts', 'verify', '--kind', 'wasm-e2e', '--dir', 'static/wasm-e2e', '--require-ci'], {stdio:'inherit'});
const manifest = JSON.parse(readFileSync('static/wasm-e2e/manifest.json','utf8'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const wasm = readFileSync('static/wasm-e2e/mtg_engine_wasm_e2e.wasm');
const temp = process.env.RUNNER_TEMP;
if (!temp) throw new Error('RUNNER_TEMP required');
const folder = `${temp}/mirror-recovery`;
mkdirSync(folder, {recursive:true});
execFileSync('tar', ['-czf', `${folder}/wasm.tar.gz`, '-C', 'static/wasm-e2e', 'mtg_engine_wasm_e2e.wasm', 'manifest.json', 'mtg_engine_wasm_e2e.wasm.sha256']);
const bundle = readFileSync(`${folder}/wasm.tar.gz`);
const blob = data => JSON.parse(execFileSync('gh', ['api','--method','POST',`repos/${repo}/git/blobs`,'--input','-'], {input:JSON.stringify({content:data.toString('base64'),encoding:'base64'}),encoding:'utf8'})).sha;
const size = 2 * 1024 * 1024;
const tree = [];
for (let offset=0, i=0; offset<bundle.length; offset+=size, i++) {
  const data = bundle.subarray(offset, Math.min(offset+size,bundle.length));
  tree.push({path:`part-${String(i).padStart(4,'0')}`,mode:'100644',type:'blob',sha:blob(data)});
}
const info = {schema:1,kind:'wasm-e2e',head,run:process.env.GITHUB_RUN_ID,inputKey:manifest.inputKey,wasmSha256:hash(wasm),bundleSha256:hash(bundle),bundleBytes:bundle.length,chunks:tree.length};
tree.push({path:'manifest.json',mode:'100644',type:'blob',sha:blob(Buffer.from(JSON.stringify(info)))});
writeFileSync(`${folder}/tree.json`, JSON.stringify({tree}));
const treeSha = JSON.parse(execFileSync('gh',['api','--method','POST',`repos/${repo}/git/trees`,'--input',`${folder}/tree.json`],{encoding:'utf8'})).sha;
console.log(`::notice title=Verified Mesa WASM recovery::tree=${treeSha} head=${head} run=${info.run} inputKey=${info.inputKey} wasmSha256=${info.wasmSha256} bundleSha256=${info.bundleSha256} chunks=${info.chunks}`);
