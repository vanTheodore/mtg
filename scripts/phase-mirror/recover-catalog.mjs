// Import only the exact successful run's output; retain its validation reports.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {downloadBundle} from './git-object-bundle.mjs';
const tree=process.argv[2];
if (!/^[a-f0-9]{40}$/.test(tree ?? '')) throw Error('Usage: recover-catalog.mjs TREE');
const {manifest,bundle}=downloadBundle(tree);
const head=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const phase=JSON.parse(readFileSync('docs/PHASE-UPSTREAM-PIN.json','utf8')).commit;
if(manifest.kind!=='phase-catalog' || manifest.phase!==phase || !/^\d+$/.test(manifest.run) || !/^[a-f0-9]{40}$/.test(manifest.head)) throw Error('Catalog provenance mismatch');
if (manifest.head!==head) {
  // Only an archive-digest correction is immaterial to the parser/build inputs.
  // All other differences still require a new catalog build, and the recorded
  // source revision is preserved in provenance rather than relabelled.
  execFileSync('git',['merge-base','--is-ancestor',manifest.head,head]);
  const changed=execFileSync('git',['diff','--name-only',manifest.head,head],{encoding:'utf8'}).trim();
  if(changed!=='docs/PHASE-UPSTREAM-PIN.json') throw Error('Catalog source revision differs from current build inputs');
  const old=JSON.parse(execFileSync('git',['show',`${manifest.head}:docs/PHASE-UPSTREAM-PIN.json`],{encoding:'utf8'}));
  const current=JSON.parse(readFileSync('docs/PHASE-UPSTREAM-PIN.json','utf8'));
  delete old.tarballSha256; delete current.tarballSha256;
  if(JSON.stringify(old)!==JSON.stringify(current)) throw Error('Catalog pin differs beyond archive digest');
}
const run=JSON.parse(execFileSync('gh',['run','view',manifest.run,'--repo','vanTheodore/mtg','--json','headSha,workflowName,jobs'],{encoding:'utf8',maxBuffer:8*1024*1024}));
if(run.headSha!==manifest.head || run.workflowName!=='Phase catalog rebuild' || run.jobs.find(j=>j.name==='Regenerate and validate Phase catalogs')?.conclusion!=='success') throw Error('Catalog job not successful for its recorded head');
const dir=resolve('.cache/phase-catalog-recovery',head); mkdirSync(dir,{recursive:true}); writeFileSync(`${dir}/catalog.tar.gz`,bundle);
const expected=['cards.json','card-meta.json','catalog/index.json','catalog/packs/fixture.json','catalog/packs/10e.json','reports/fixture.json','reports/10e.json'].sort();
const names=execFileSync('tar',['-tzf',`${dir}/catalog.tar.gz`],{encoding:'utf8'}).trim().split('\n').sort();
if(JSON.stringify(names)!==JSON.stringify(expected)) throw Error('Unexpected catalog archive');
const verbose=execFileSync('tar',['-tvzf',`${dir}/catalog.tar.gz`],{encoding:'utf8'}).trim().split('\n');
if(verbose.some(line=>line[0]!=='-')) throw Error('Unsafe catalog archive entry');
execFileSync('tar',['-xzf',`${dir}/catalog.tar.gz`,'-C',dir,'--no-same-owner','--no-same-permissions']);
const index=JSON.parse(readFileSync(`${dir}/catalog/index.json`));
for(const pack of index.packs) {
  const bytes=readFileSync(`${dir}/catalog/packs/${pack.id}.json`);
  if(createHash('sha256').update(bytes).digest('hex')!==pack.sha256 || bytes.length!==pack.bytes || !pack.verified) throw Error(`Invalid certified pack: ${pack.id}`);
}
// Never overwrite the historical evidence of a different Phase pin.
const evidence=phase==='ed241e9a2f79e0483a4bd0963d1d3a247ce59d69'
  ? 'docs/evidence/phase-experience/mirror-4-work-in-progress/catalog-ed241e9'
  : `docs/evidence/phase-experience/mirror-5-upstream/catalog-${phase.slice(0,8)}`;
for(const name of ['fixture.json','10e.json']) {
  const report=JSON.parse(readFileSync(`${dir}/reports/${name}`));
  if(report.engine_source!==`phase ${phase}`||!report.loaded||!report.game_over||!Array.isArray(report.unresolved_names)||report.unresolved_names.length) throw Error(`Invalid certification report: ${name}`);
}
for(const name of expected.filter(n=>!n.startsWith('reports/'))) {const dest=`static/data/${name}`; mkdirSync(resolve(dest,'..'),{recursive:true}); copyFileSync(`${dir}/${name}`,dest);}
mkdirSync(evidence,{recursive:true});
for(const name of ['fixture.json','10e.json']) copyFileSync(`${dir}/reports/${name}`,`${evidence}/${name}`);
writeFileSync(`${evidence}/provenance.json`,JSON.stringify({...manifest,tree},null,2)+'\n');
console.log(`Recovered catalog from run ${manifest.run} for ${phase}; inspect diff and validate before committing.`);
