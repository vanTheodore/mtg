// Compare before/after screenshot pairs of the SAME position and viewport.
// Requires ImageMagick. Pixel MAE is a coarse feedback signal, not parity: it
// is sensitive to animation, fonts, backgrounds and inaccessible remote art.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const [beforeArg, afterArg, outArg] = process.argv.slice(2);
if (!beforeArg || !afterArg || !outArg) throw new Error('Usage: bun scripts/phase-mirror/visual-distance.mjs BEFORE AFTER OUTPUT');
const before=resolve(beforeArg), after=resolve(afterArg), out=resolve(outArg);
const load=async d=>JSON.parse(await readFile(join(d,'report.json'),'utf8'));
const b=await load(before), a=await load(after);
for (const key of ['pin','fixtureSha256','mesaWasmSha256','browser']) {
  if (!b[key] || !a[key] || b[key]!==a[key]) throw new Error(`Comparison requires identical ${key}`);
}
await mkdir(out,{recursive:true});
const rows=[];
for (const r of a.rows) {
  const w=r.viewport.width, h=r.viewport.height, name=`${w}x${h}`;
  const old=b.rows.find(x=>x.viewport.width===w && x.viewport.height===h && x.status==='captured');
  if (!old || r.status!=='captured') continue;
  const files=[join(before,`${name}-phase.png`),join(before,`${name}-mesa.png`),join(after,`${name}-phase.png`),join(after,`${name}-mesa.png`)];
  for(const f of files) {
    const dims=execFileSync('identify',['-format','%w %h',f],{encoding:'utf8'}).trim();
    if(dims!==`${w} ${h}`) throw new Error(`Wrong dimensions for ${f}`);
  }
  const metric=(phase,mesa)=>{
    const result=spawnSync('compare',['-metric','MAE',phase,mesa,'null:'],{encoding:'utf8'});
    // ImageMagick exits 1 when images differ; 2 is an actual error.
    if(result.status!==0 && result.status!==1) throw new Error(result.stderr);
    const match=result.stderr.match(/\(([^)]+)\)/);
    if(!match || !Number.isFinite(Number(match[1]))) throw new Error(`Invalid MAE: ${result.stderr}`);
    return Number(match[1]);
  };
  const oldMae=metric(files[0],files[1]), newMae=metric(files[2],files[3]);
  for(const [label,phase,mesa] of [['before',files[0],files[1]],['after',files[2],files[3]]]) {
    execFileSync('convert',[phase,mesa,'-define','compose:args=50,50','-compose','blend','-composite',join(out,`${name}-${label}-overlay.png`)]);
    execFileSync('convert',[phase,mesa,'-compose','difference','-composite',join(out,`${name}-${label}-difference.png`)]);
  }
  rows.push({viewport:r.viewport,beforeMae:oldMae,afterMae:newMae,delta:newMae-oldMae});
}
if(!rows.length) throw new Error('No common captured viewport');
const report={pin:a.pin,fixtureSha256:a.fixtureSha256,mesaWasmSha256:a.mesaWasmSha256,browser:a.browser,beforeCommit:b.mesaCommit,afterCommit:a.mesaCommit,afterDirty:a.mesaDirty,rows,
  limitations:'Normalized full-image RGB MAE; lower is closer in pixels, not proof of visual or semantic parity. Backgrounds and blocked art dominate. Before/after Phase reference screenshots are separate captures; transitions, fonts and runtime differences can affect this number.'};
await writeFile(join(out,'distance.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
