import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {publishBundle} from './git-object-bundle.mjs';
const head=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
if (process.env.GITHUB_REPOSITORY!=='vanTheodore/mtg' || !['push','workflow_dispatch'].includes(process.env.GITHUB_EVENT_NAME) || process.env.GITHUB_REF!=='refs/heads/arena/287b719b-mtg' || head!==process.env.GITHUB_SHA) throw Error('Untrusted catalog builder');
const phase=JSON.parse(readFileSync('docs/PHASE-UPSTREAM-PIN.json','utf8')).commit;
const {treeSha,manifest}=publishBundle(readFileSync(`${process.env.RUNNER_TEMP}/catalog-output.tar.gz`),{kind:'phase-catalog',head,phase});
console.log(`::notice title=Verified Phase catalog recovery::tree=${treeSha} head=${head} phase=${phase} run=${manifest.run} bundleSha256=${manifest.bundleSha256} chunks=${manifest.chunks}`);
