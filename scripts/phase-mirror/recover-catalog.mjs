// Import only the exact successful run's output; retain its validation reports.
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {downloadBundle} from './git-object-bundle.mjs';
const tree=process.argv[2];
if (!/^[a-f0-9]{40}$/.test(tree ?? '')) throw Error('Usage: recover-catalog.mjs TREE');
const {manifest,bundle}=downloadBundle(tree);
const head=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const phase=JSON.parse(readFileSync('docs/PHASE-UPSTREAM-PIN.json','utf8')).commit;
if(manifest.kind!=='phase-catalog' || manifest.head!==head || manifest.phase!==phase || !/^\d+$/.test(manifest.run)) throw Error('Catalog provenance mismatch');
const run=JSON.parse(execFileSync('gh',['run','view',manifest.run,'--repo','vanTheodore/mtg','--json','headSha,workflowName,jobs'],{encoding:'utf8',maxBuffer:8*1024*1024}));
if(run.headSha!==head || run.workflowName!=='Phase catalog rebuild' || run.jobs.find(j=>j.name==='Regenerate and validate Phase catalogs')?.conclusion!=='success') throw Error('Catalog job not successful for this head');
const dir=resolve('.cache/phase-catalog-recovery',head); mkdirSync(dir,{recursive:true}); writeFileSync(`${dir}/catalog.tar.gz`,bundle);
const expected=['cards.json','card-meta.json','catalog/index.json','catalog/packs/fixture.json','catalog/packs/10e.json','reports/fixture.json','reports/10e.json'].sort();
const names=execFileSync('tar',['-tzf',`${dir}/catalog.tar.gz`],{encoding:'utf8'}).trim().split('\n').sort();
if(JSON.stringify(names)!==JSON.stringify(expected)) throw Error('Unexpected catalog archive');
execFileSync('tar',['-xzf',`${dir}/catalog.tar.gz`,'-C',dir]);
for(const name of expected.filter(n=>!n.startsWith('reports/'))) {const dest=`static/data/${name}`; mkdirSync(resolve(dest,'..'),{recursive:true}); copyFileSync(`${dir}/${name}`,dest);}
const evidence='docs/evidence/phase-experience/mirror-4-work-in-progress/catalog-ed241e9'; mkdirSync(evidence,{recursive:true});
for(const name of ['fixture.json','10e.json']) copyFileSync(`${dir}/reports/${name}`,`${evidence}/${name}`);
writeFileSync(`${evidence}/provenance.json`,JSON.stringify({...manifest,tree},null,2)+'\n');
console.log(`Recovered catalog from run ${manifest.run} for ${phase}; inspect diff and validate before committing.`);
