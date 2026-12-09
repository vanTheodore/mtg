import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

describe('Phase Mirror CI isolation', () => {
  test('only obsolete PR runs cancel, while manual runs have unique groups', () => {
    for (const name of ['phase-mirror', 'phase-source-regressions']) {
      const workflow = Bun.YAML.parse(readFileSync(resolve(`.github/workflows/${name}.yml`), 'utf8')) as {
        concurrency: { group: string; 'cancel-in-progress': string };
      };
      expect(workflow.concurrency['cancel-in-progress']).toContain("github.event_name == 'pull_request'");
      expect(workflow.concurrency.group).toContain('github.event.pull_request.number');
      expect(workflow.concurrency.group).toContain('github.run_id');
    }
  });
  test('manual rebuild fault injection bypasses cache and artifact without saving a rebuilt cache', () => {
    const raw = readFileSync(resolve('.github/workflows/phase-mirror.yml'), 'utf8');
    const workflow = Bun.YAML.parse(raw) as any;
    expect(workflow.on.workflow_dispatch.inputs.verify_rebuild.type).toBe('boolean');
    const steps = workflow.jobs.original.steps as Array<any>;
    expect(steps.find(s => s.id === 'original-cache').if).toContain('inputs.verify_rebuild != true');
    const restore = steps.find(s => s.id === 'reference').run as string;
    expect(restore).toContain('inputs.verify_rebuild');
    expect(restore.indexOf('restored=false')).toBeLessThan(restore.indexOf('gh run download'));
    expect(steps.find(s => s.name === 'Compile unmodified original WASM if pin changed').if).toContain("steps.reference.outputs.restored != 'true'");
    expect(steps.find(s => s.name === 'Save verified original WASM cache').if).toContain("steps.reference.outputs.restored == 'true'");
  });
});

describe('Phase Mirror temporary Git-object recovery', () => {
  test('round trips multiple chunks and rejects a corrupted blob', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mesa-recovery-'));
    const gh = join(dir, 'gh');
    writeFileSync(gh, `#!/usr/bin/env node
const fs=require('fs'),crypto=require('crypto');
const file=process.env.MOCK_GH_STORE;
const store=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{blobs:{},trees:{}};
const args=process.argv.slice(2), post=args.includes('POST');
const path=args.find(a=>a.startsWith('repos/')); let result;
if(post){
 const body=JSON.parse(fs.readFileSync(0,'utf8'));
 if(path.endsWith('/git/blobs')){
  const data=Buffer.from(body.content,'base64');
  const sha=crypto.createHash('sha1').update('blob '+data.length+'\\0').update(data).digest('hex');
  store.blobs[sha]=data.toString('base64'); result={sha};
 }else{
  const sha=crypto.createHash('sha1').update(JSON.stringify(body.tree)).digest('hex');
  store.trees[sha]=body.tree; result={sha};
 }
 fs.writeFileSync(file,JSON.stringify(store));
}else if(path.includes('/git/trees/')){
 const sha=path.split('/').at(-1); result={sha,truncated:false,tree:store.trees[sha]};
}else{
 const sha=path.split('/').at(-1), content=store.blobs[sha];
 result={sha,encoding:'base64',size:Buffer.from(content,'base64').length,content};
}
process.stdout.write(JSON.stringify(result));
`);
    chmodSync(gh, 0o755);
    const module = resolve('scripts/phase-mirror/git-object-bundle.mjs');
    const program = `
      import {publishBundle,downloadBundle} from ${JSON.stringify(`file://${module}`)};
      import {readFileSync,writeFileSync} from 'node:fs';
      const original=Buffer.alloc(2*1024*1024+123,42);
      const sent=publishBundle(original,{kind:'test',head:'abc'});
      const got=downloadBundle(sent.treeSha);
      if(!got.bundle.equals(original) || got.manifest.chunks!==2) throw Error('round trip failed');
      const store=JSON.parse(readFileSync(process.env.MOCK_GH_STORE,'utf8'));
      const chunk=store.trees[sent.treeSha].find(e=>e.path==='part-0000');
      store.blobs[chunk.sha]=Buffer.from('tampered').toString('base64');
      writeFileSync(process.env.MOCK_GH_STORE,JSON.stringify(store));
      let rejected=false; try{downloadBundle(sent.treeSha)}catch{rejected=true}
      if(!rejected) throw Error('corruption was accepted');
    `;
    const result = spawnSync('node', ['--input-type=module', '-e', program], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, MOCK_GH_STORE: join(dir, 'store.json'), GITHUB_REPOSITORY: 'vanTheodore/mtg', GITHUB_RUN_ID: '123' }
    });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });
});
