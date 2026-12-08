import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {affectedPaths, inspectRegistry} from './phase-contracts.mjs';

test('exact file and directory dependencies, not sibling prefixes', () => {
  assert.deepEqual(affectedPaths(['src/stack','a.ts'],['src/stack/x.ts','src/stack2/x.ts','a.ts','a.ts.bak']), ['src/stack/x.ts','a.ts']);
});

test('compares commits, detects deletion and rename, validates references and local evidence', () => {
  const dir=mkdtempSync(join(tmpdir(),'phase-contract-'));
  try {
    const upstream=join(dir,'upstream'), mesa=join(dir,'mesa');
    mkdirSync(upstream); mkdirSync(mesa); mkdirSync(join(upstream,'src'));
    const git=(...args)=>execFileSync('git',['-C',upstream,...args],{encoding:'utf8'}).trim();
    git('init','-q'); git('config','user.email','test@example.invalid'); git('config','user.name','Test');
    writeFileSync(join(upstream,'src','old.ts'),'a'); writeFileSync(join(mesa,'impl'),'x'); writeFileSync(join(mesa,'proof'),'x');
    git('add','.'); git('commit','-qm','base'); const base=git('rev-parse','HEAD');
    const registry={schema:1,contracts:[{id:'x',reference:base,upstream:['src/old.ts'],mesa:['impl'],evidence:['proof'],observable:'x',divergence:'y',status:'open'}]};
    assert.equal(inspectRegistry(registry,upstream,base,mesa).contracts[0].reevaluate,false);
    git('mv','src/old.ts','src/new.ts'); git('commit','-qm','rename');
    assert.deepEqual(inspectRegistry(registry,upstream,'HEAD',mesa).contracts[0].changed,['src/old.ts']);
    assert.throws(()=>inspectRegistry({...registry,contracts:[registry.contracts[0],registry.contracts[0]]},upstream,'HEAD',mesa),/duplicate/);
    assert.throws(()=>inspectRegistry({...registry,contracts:[{...registry.contracts[0],evidence:['missing']}]},upstream,'HEAD',mesa),/Missing Mesa path/);
    assert.throws(()=>inspectRegistry({...registry,contracts:[{...registry.contracts[0],upstream:['src/no.ts']}]},upstream,'HEAD',mesa),/Missing upstream path/);
  } finally {rmSync(dir,{recursive:true,force:true});}
});
