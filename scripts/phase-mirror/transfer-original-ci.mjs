// Independently recover the original client binary even if Mesa fixtures fail.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {publishBundle} from './git-object-bundle.mjs';
const head=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const phase=JSON.parse(readFileSync('docs/PHASE-UPSTREAM-PIN.json')).commit;
const dir=`${process.env.RUNNER_TEMP}/phase-original`;
if(process.env.GITHUB_REPOSITORY!=='vanTheodore/mtg'||head!==process.env.MIRROR_EXPECTED_HEAD||!process.env.GITHUB_RUN_ID||!process.env.RUNNER_TEMP) throw Error('Untrusted original checkout');
const provenance=JSON.parse(readFileSync(`${dir}/mirror-provenance.json`));
if(provenance.phaseCommit!==phase || !/^\d+$/.test(provenance.referenceRun)) throw Error('Original artifact provenance mismatch');
const files=['engine_wasm.js','engine_wasm_bg.wasm','draft_wasm.js','draft_wasm_bg.wasm','mirror-provenance.json'];
const digests=Object.fromEntries(files.map(name=>[name,createHash('sha256').update(readFileSync(`${dir}/${name}`)).digest('hex')]));
execFileSync('tar',['-czf',`${process.env.RUNNER_TEMP}/original.tar.gz`,'-C',dir,...files]);
const {treeSha,manifest}=publishBundle(readFileSync(`${process.env.RUNNER_TEMP}/original.tar.gz`),{kind:'phase-original-wasm',head,phase,digests});
console.log(`::notice title=Verified original WASM recovery::tree=${treeSha} head=${head} phase=${phase} run=${manifest.run} bundleSha256=${manifest.bundleSha256} chunks=${manifest.chunks}`);
