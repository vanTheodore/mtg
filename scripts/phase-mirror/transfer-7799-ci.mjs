// Recover only the separately built candidate oracle; never a production pin.
// Uses the existing content-addressed Git object transfer, not a Git ref.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {publishBundle} from './git-object-bundle.mjs';
const sourceRun='47969142322';
const sourceHead='291ca8b59112b7732cf79c4f82d9a979cec28975';
const phase='7799bb6fca248b98a1ae7812edbf4e9d77c203aa';
if(process.env.GITHUB_REPOSITORY!=='vanTheodore/mtg'||!process.env.GITHUB_RUN_ID||!process.env.RUNNER_TEMP) throw Error('Unexpected recovery runner');
const run=JSON.parse(execFileSync('gh',['run','view',sourceRun,'--json','headSha,jobs'],{encoding:'utf8'}));
const identity=JSON.parse(execFileSync('gh',['api',`repos/vanTheodore/mtg/actions/runs/${sourceRun}`],{encoding:'utf8'}));
const job=run.jobs.find(j=>j.name==='Original 7799 WASM and client');
if(run.headSha!==sourceHead || identity.path!=='.github/workflows/phase-upstream-candidate.yml' || !job) throw Error('Unexpected source run');
for(const name of ['Verify original checkout','Build original WASM engines','Record provenance and verify tracked source']) {
  if(job.steps.find(s=>s.name===name)?.conclusion!=='success') throw Error(`Source step not successful: ${name}`);
}
const dir=`${process.env.RUNNER_TEMP}/phase-7799`;
const provenance=JSON.parse(readFileSync(`${dir}/mirror-provenance.json`));
if(provenance.phaseCommit!==phase||provenance.referenceRun!==sourceRun) throw Error('Candidate artifact provenance mismatch');
const files=['engine_wasm.js','engine_wasm_bg.wasm','draft_wasm.js','draft_wasm_bg.wasm','mirror-provenance.json'];
const digests=Object.fromEntries(files.map(name=>[name,createHash('sha256').update(readFileSync(`${dir}/${name}`)).digest('hex')]));
const out=`${process.env.RUNNER_TEMP}/candidate.tar.gz`;
execFileSync('tar',['-czf',out,'-C',dir,...files]);
const {treeSha,manifest}=publishBundle(readFileSync(out),{kind:'phase-7799-candidate-wasm',phase,sourceRun,sourceHead,digests});
console.log(`::notice title=Verified 7799 candidate WASM recovery::tree=${treeSha} phase=${phase} sourceRun=${sourceRun} recoveryRun=${manifest.run} bundleSha256=${manifest.bundleSha256} chunks=${manifest.chunks}`);
