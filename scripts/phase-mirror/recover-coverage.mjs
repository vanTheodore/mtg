import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {downloadBundle} from './git-object-bundle.mjs';
const tree=process.argv[2];
if (!/^[a-f0-9]{40}$/.test(tree ?? '')) throw Error('Usage: recover-coverage.mjs TREE');
const {manifest,bundle}=downloadBundle(tree);
const head=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const phase=JSON.parse(readFileSync('docs/PHASE-UPSTREAM-PIN.json')).commit;
const indexBytes=readFileSync('static/data/catalog/index.json');
const indexSha256=createHash('sha256').update(indexBytes).digest('hex');
if(manifest.kind!=='phase-coverage'||manifest.head!==head||manifest.phase!==phase||manifest.indexSha256!==indexSha256||!/^\d+$/.test(manifest.run)) throw Error('Coverage provenance mismatch');
const run=JSON.parse(execFileSync('gh',['run','view',manifest.run,'--repo','vanTheodore/mtg','--json','headSha,workflowName,jobs'],{encoding:'utf8',maxBuffer:8*1024*1024}));
if(run.headSha!==head||run.workflowName!=='Phase catalog coverage rebuild'||run.jobs.find(j=>j.name==='Recompute Phase coverage for exact catalog bytes')?.conclusion!=='success') throw Error('Coverage job not successful at this head');
const dir=resolve('.cache/phase-coverage-recovery',head);mkdirSync(dir,{recursive:true});writeFileSync(`${dir}/coverage.tar.gz`,bundle);
const files=JSON.parse(indexBytes).packs.map(p=>`coverage/${p.id}.${p.sha256.slice(0,8)}.json`);
const expected=['engine-coverage.json','coverage/',...files].sort();
const names=execFileSync('tar',['-tzf',`${dir}/coverage.tar.gz`],{encoding:'utf8'}).trim().split('\n').sort();
if(JSON.stringify(names)!==JSON.stringify(expected)) throw Error('Unexpected archive members');
const verbose=execFileSync('tar',['-tvzf',`${dir}/coverage.tar.gz`],{encoding:'utf8'}).trim().split('\n');
if(verbose.some(line=>!['-','d'].includes(line[0]))) throw Error('Unsafe archive entry');
execFileSync('tar',['-xzf',`${dir}/coverage.tar.gz`,'-C',dir,'--no-same-owner','--no-same-permissions']);
const record=JSON.parse(readFileSync(`${dir}/engine-coverage.json`));
if(record.engine_source!==`phase ${phase}`) throw Error('Wrong coverage engine');
for(const pack of JSON.parse(indexBytes).packs){const report=JSON.parse(readFileSync(`${dir}/coverage/${pack.id}.${pack.sha256.slice(0,8)}.json`));if(report.pack_sha256!==pack.sha256||report.engine_source!==`phase ${phase}`||report.faces!==pack.faces) throw Error('Wrong pack coverage');}
for(const file of files) copyFileSync(`${dir}/${file}`,`static/data/catalog/${file}`);
copyFileSync(`${dir}/engine-coverage.json`,'docs/engine-coverage.json');
const evidence=phase==='ed241e9a2f79e0483a4bd0963d1d3a247ce59d69'
  ? 'docs/evidence/phase-experience/mirror-4-work-in-progress/catalog-ed241e9'
  : `docs/evidence/phase-experience/mirror-5-upstream/catalog-${phase.slice(0,8)}`;
mkdirSync(evidence,{recursive:true});
writeFileSync(`${evidence}/coverage-provenance.json`,JSON.stringify({...manifest,tree},null,2)+'\n');
console.log(`Recovered coverage from run ${manifest.run}; inspect changes and validate before committing.`);
