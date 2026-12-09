// Publish a verified production WASM in temporary Git objects when the Actions
// artifact CDN is inaccessible. The ordinary CI job remains authoritative.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync} from 'node:fs';
import {publishBundle} from './git-object-bundle.mjs';
const head=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
if(process.env.GITHUB_REPOSITORY!=='vanTheodore/mtg' || head!==process.env.MIRROR_EXPECTED_HEAD || !process.env.GITHUB_RUN_ID || !process.env.RUNNER_TEMP) throw Error('Untrusted or mismatched checkout');
execFileSync('bun',['scripts/engine-cache.ts','verify','--kind','wasm-prod','--dir','static/wasm','--require-ci'],{stdio:'inherit'});
const manifest=JSON.parse(readFileSync('static/wasm/manifest.json','utf8'));
const wasm=readFileSync('static/wasm/mtg_engine_wasm.wasm');
const wasmSha256=createHash('sha256').update(wasm).digest('hex');
const folder=`${process.env.RUNNER_TEMP}/prod-recovery`; mkdirSync(folder,{recursive:true});
execFileSync('tar',['-czf',`${folder}/wasm.tar.gz`,'-C','static/wasm','mtg_engine_wasm.wasm','manifest.json','mtg_engine_wasm.wasm.sha256','Cargo.lock.sha256','rustc-version.txt']);
const {treeSha,manifest:info}=publishBundle(readFileSync(`${folder}/wasm.tar.gz`),{kind:'wasm-prod',head,inputKey:manifest.inputKey,wasmSha256});
console.log(`::notice title=Verified production WASM recovery::tree=${treeSha} head=${head} run=${info.run} inputKey=${info.inputKey} wasmSha256=${info.wasmSha256} bundleSha256=${info.bundleSha256} chunks=${info.chunks}`);
