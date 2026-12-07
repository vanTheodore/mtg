// Temporary, unreferenced Git objects for environments without Actions CDN.
// Both the Git object hashes and an outer SHA-256 are checked on recovery.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const repo='vanTheodore/mtg';
const digest=(algorithm,bytes)=>createHash(algorithm).update(bytes).digest('hex');
const api=path=>JSON.parse(execFileSync('gh',['api',`repos/${repo}/${path}`],{encoding:'utf8',maxBuffer:8*1024*1024}));
export function publishBundle(bundle, metadata) {
  if(process.env.GITHUB_REPOSITORY!==repo || !process.env.GITHUB_RUN_ID) throw new Error('Unexpected repository or CI run');
  const blob=data=>JSON.parse(execFileSync('gh',['api','--method','POST',`repos/${repo}/git/blobs`,'--input','-'],{input:JSON.stringify({content:data.toString('base64'),encoding:'base64'}),encoding:'utf8'})).sha;
  const chunks=[]; const size=2*1024*1024;
  for(let offset=0,i=0;offset<bundle.length;offset+=size,i++) chunks.push({path:`part-${String(i).padStart(4,'0')}`,mode:'100644',type:'blob',sha:blob(bundle.subarray(offset,offset+size))});
  const manifest={schema:1,...metadata,run:process.env.GITHUB_RUN_ID,bundleSha256:digest('sha256',bundle),bundleBytes:bundle.length,chunks:chunks.length};
  const tree=[...chunks,{path:'manifest.json',mode:'100644',type:'blob',sha:blob(Buffer.from(JSON.stringify(manifest)))}];
  const result=JSON.parse(execFileSync('gh',['api','--method','POST',`repos/${repo}/git/trees`,'--input','-'],{input:JSON.stringify({tree}),encoding:'utf8'}));
  return {treeSha:result.sha,manifest};
}
export function downloadBundle(treeSha) {
  if(!/^[a-f0-9]{40}$/.test(treeSha ?? '')) throw new Error('Invalid tree SHA');
  const tree=api(`git/trees/${treeSha}`);
  if(tree.sha!==treeSha || tree.truncated) throw new Error('Incomplete recovery tree');
  const blob=entry=>{
    if(entry.type!=='blob'||entry.mode!=='100644') throw new Error('Unexpected tree entry');
    const result=api(`git/blobs/${entry.sha}`);
    if(result.encoding!=='base64'||result.sha!==entry.sha) throw new Error('Invalid blob');
    const bytes=Buffer.from(result.content.replace(/\s/g,''),'base64');
    if(digest('sha1',Buffer.concat([Buffer.from(`blob ${bytes.length}\0`),bytes]))!==entry.sha || bytes.length!==result.size) throw new Error('Blob hash mismatch');
    return bytes;
  };
  const entry=tree.tree.find(e=>e.path==='manifest.json');
  if(!entry) throw new Error('Missing recovery manifest');
  const manifest=JSON.parse(blob(entry));
  const chunks=tree.tree.filter(e=>/^part-\d{4}$/.test(e.path)).sort((a,b)=>a.path.localeCompare(b.path));
  if(manifest.schema!==1 || tree.tree.length!==chunks.length+1 || chunks.length!==manifest.chunks || chunks.some((e,i)=>e.path!==`part-${String(i).padStart(4,'0')}`)) throw new Error('Recovery chunks are incomplete');
  const bundle=Buffer.concat(chunks.map(blob));
  if(bundle.length!==manifest.bundleBytes || digest('sha256',bundle)!==manifest.bundleSha256) throw new Error('Recovery bundle mismatch');
  return {manifest,bundle};
}
