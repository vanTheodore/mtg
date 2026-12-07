// Export only the campaign's redacted previews, summary and synthetic fixture.
// No original screenshots or real user game data enter this temporary bundle.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {publishBundle} from './git-object-bundle.mjs';
const head=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
if(head!==process.env.MIRROR_EXPECTED_HEAD || !/^[a-f0-9]{40}$/.test(head)) throw new Error('Wrong candidate');
const root=`${process.env.RUNNER_TEMP}/phase-mirror-campaign`;
const summary=JSON.parse(readFileSync(`${root}/publish/summary.json`,'utf8'));
if(summary.identity.mesaCommit!==head || summary.rows.length!==12) throw new Error('Incomplete or mismatched campaign');
execFileSync('tar',['-czf',`${root}/publish.tar.gz`,'-C',`${root}/publish`,'.']);
const {treeSha,manifest}=publishBundle(readFileSync(`${root}/publish.tar.gz`),{kind:'redacted-campaign',head});
console.log(`::notice title=Redacted candidate campaign recovery::tree=${treeSha} head=${head} run=${manifest.run} bundleSha256=${manifest.bundleSha256} chunks=${manifest.chunks}`);
