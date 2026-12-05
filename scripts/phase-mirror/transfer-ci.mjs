// @ts-nocheck
// Move immutable CI artifacts through GitHub's API as *unreferenced* temporary
// blobs. No branch, commit, release, or user data is created. This is a fallback
// for environments where Actions' signed artifact CDN is inaccessible.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const repo = process.env.GITHUB_REPOSITORY;
const run = process.env.MIRROR_SOURCE_RUN;
if (repo !== 'vanTheodore/mtg' || run !== '47575566943') throw new Error('unexpected source repository or run');
const runData = JSON.parse(execFileSync('gh', ['run', 'view', run, '--repo', repo, '--json', 'headSha,status,conclusion,workflowName'], { encoding: 'utf8' }));
if (runData.headSha !== '0203ea2754ea38f31cba83e20609d75339b55309' || runData.status !== 'completed' || runData.conclusion !== 'success' || runData.workflowName !== 'Phase Mirror initial observations') throw new Error('source run provenance mismatch');
mkdirSync('transfer/phase/client/src/wasm', { recursive: true });
mkdirSync('transfer/mesa/static', { recursive: true });
mkdirSync('transfer/observations', { recursive: true });
for (const [name, dir] of [['phase-mirror-original-wasm', 'transfer/phase/client/src/wasm'], ['phase-mirror-mesa-binaries', 'transfer/mesa/static'], ['phase-mirror-initial-observations', 'transfer/observations']]) {
  execFileSync('gh', ['run', 'download', run, '--repo', repo, '--name', name, '--dir', dir], { stdio: 'inherit' });
}
writeFileSync('transfer/phase/client/src/wasm/mirror-provenance.json', JSON.stringify({ phaseCommit: '4aafdda3b33db2d34685cfcd9cb644b54f57f8d2', referenceRun: run, reused: true }));
execFileSync('tar', ['-czf', 'transfer.tgz', '-C', 'transfer', '.'], { stdio: 'inherit' });
const file = readFileSync('transfer.tgz');
const digest = createHash('sha256').update(file).digest('hex');
const size = 2 * 1024 * 1024;
const tree = [];
const blob = (data) => {
  writeFileSync('blob-input.json', JSON.stringify({ content: data.toString('base64'), encoding: 'base64' }));
  return execFileSync('gh', ['api', '--method', 'POST', `repos/${repo}/git/blobs`, '--input', 'blob-input.json', '--jq', '.sha'], { encoding: 'utf8' }).trim();
};
for (let offset = 0, i = 0; offset < file.length; offset += size, i++) {
  const part = file.subarray(offset, Math.min(file.length, offset + size));
  tree.push({ path: `part-${String(i).padStart(4, '0')}`, mode: '100644', type: 'blob', sha: blob(part) });
  console.log(`transferred ${i + 1}/${Math.ceil(file.length / size)}`);
}
const manifest = Buffer.from(JSON.stringify({ sha256: digest, size: file.length, chunks: tree.length, sourceRun: run, sourceHead: runData.headSha }));
tree.push({ path: 'manifest.json', mode: '100644', type: 'blob', sha: blob(manifest) });
writeFileSync('tree-input.json', JSON.stringify({ tree }));
const treeSha = execFileSync('gh', ['api', '--method', 'POST', `repos/${repo}/git/trees`, '--input', 'tree-input.json', '--jq', '.sha'], { encoding: 'utf8' }).trim();
console.log(`::notice title=Phase Mirror artifact transfer::tree=${treeSha} sha256=${digest} bytes=${statSync('transfer.tgz').size}`);
