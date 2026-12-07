// Independent recovery for CI-generated scenarios, even if browser gates fail.
import {readFileSync,readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {publishBundle} from './git-object-bundle.mjs';
const head=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
if(process.env.GITHUB_REPOSITORY!=='vanTheodore/mtg'||head!==process.env.MIRROR_EXPECTED_HEAD||!process.env.GITHUB_RUN_ID||!process.env.RUNNER_TEMP) throw Error('Untrusted fixture checkout');
execFileSync('bun',['scripts/engine-cache.ts','verify','--kind','game-scenario-fixtures','--dir','static/e2e-scenarios','--require-ci'],{stdio:'inherit'});
const inner=JSON.parse(readFileSync('static/e2e-scenarios/manifest.json','utf8'));
const files=readdirSync('static/e2e-scenarios').filter(n=>n.endsWith('.json')).sort();
if(files.some(n=>!/^[a-zA-Z0-9._-]+\.json$/.test(n))) throw Error('Unsafe fixture filename');
execFileSync('tar',['-czf',`${process.env.RUNNER_TEMP}/fixtures.tar.gz`,'-C','static/e2e-scenarios',...files]);
const {treeSha,manifest}=publishBundle(readFileSync(`${process.env.RUNNER_TEMP}/fixtures.tar.gz`),{kind:'game-scenario-fixtures',head,inputKey:inner.inputKey});
console.log(`::notice title=Verified fixture recovery::tree=${treeSha} head=${head} run=${manifest.run} inputKey=${manifest.inputKey} bundleSha256=${manifest.bundleSha256} chunks=${manifest.chunks}`);
