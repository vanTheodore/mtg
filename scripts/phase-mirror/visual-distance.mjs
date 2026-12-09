// Compare two paired capture runs of the SAME position and settings.
// See docs/evidence/phase-experience/mirror-4-work-in-progress/LECTURA.md.
// ImageMagick is required. These distances are diagnostics, not parity gates.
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
// Historical reports predate explicit settings and used the same dark defaults.
const settings = r=>r.measurement ?? {theme:'dark', phaseTheme:'upstream-default', artwork:'blocked', locale:'es-419', reducedMotion:true};
if (JSON.stringify(settings(b))!==JSON.stringify(settings(a))) throw new Error('Measurement settings differ');
const key = r=>`${r.viewport.width}x${r.viewport.height}`;
if (b.sourceChanged || a.sourceChanged) throw new Error('Source changed during capture');
if (b.rows.some(r=>r.status!=='captured') || a.rows.some(r=>r.status!=='captured')) throw new Error('Incomplete capture cannot be used for before/after');
const beforeKeys=b.rows.map(key).sort(), afterKeys=a.rows.map(key).sort();
if (!beforeKeys.length || new Set(beforeKeys).size!==beforeKeys.length || JSON.stringify(beforeKeys)!==JSON.stringify(afterKeys)) throw new Error('Capture viewport sets differ');
await mkdir(out,{recursive:true});
const rows=[];
const rgb = (file, bytes) => {
  const result=execFileSync('convert',[file,'-alpha','off','-depth','8','rgb:-'],{maxBuffer:bytes+1024});
  if(result.length!==bytes) throw new Error(`Unexpected raw RGB length for ${file}: ${result.length}`);
  return result;
};
// Fixed 3×3 spatial buckets expose concentrated failures hidden by a large,
// matching background. All pixels belong to exactly one bucket. The maximum
// is not a perceptual metric and must be interpreted alongside full captures.
const grid = (phase,mesa,w,h) => {
  const x=rgb(phase,w*h*3), y=rgb(mesa,w*h*3), sum=Array(9).fill(0), count=Array(9).fill(0);
  for(let row=0;row<h;row++) for(let col=0;col<w;col++) {
    const cell=Math.min(2,Math.floor(row*3/h))*3+Math.min(2,Math.floor(col*3/w)), i=(row*w+col)*3;
    sum[cell]+=Math.abs(x[i]-y[i])+Math.abs(x[i+1]-y[i+1])+Math.abs(x[i+2]-y[i+2]); count[cell]+=3;
  }
  const cells=sum.map((s,i)=>s/count[i]/255);
  return {cells,worst:Math.max(...cells),worstCell:cells.indexOf(Math.max(...cells))};
};
for (const r of a.rows) {
  const w=r.viewport.width, h=r.viewport.height, name=key(r);
  const files=[join(before,`${name}-phase.png`),join(before,`${name}-mesa.png`),join(after,`${name}-phase.png`),join(after,`${name}-mesa.png`)];
  for(const f of files) {
    const dims=execFileSync('identify',['-format','%w %h',f],{encoding:'utf8'}).trim();
    if(dims!==`${w} ${h}`) throw new Error(`Wrong dimensions for ${f}`);
  }
  const metric=(phase,mesa)=>{
    const result=spawnSync('compare',['-metric','MAE',phase,mesa,'null:'],{encoding:'utf8'});
    if(result.status!==0 && result.status!==1) throw new Error(result.stderr);
    const match=result.stderr.match(/\(([^)]+)\)/);
    if(!match || !Number.isFinite(Number(match[1]))) throw new Error(`Invalid MAE: ${result.stderr}`);
    return Number(match[1]);
  };
  const oldMae=metric(files[0],files[1]), newMae=metric(files[2],files[3]);
  const beforeGrid=grid(files[0],files[1],w,h), afterGrid=grid(files[2],files[3],w,h);
  for(const [label,phase,mesa] of [['before',files[0],files[1]],['after',files[2],files[3]]]) {
    execFileSync('convert',[phase,mesa,'-define','compose:args=50,50','-compose','blend','-composite',join(out,`${name}-${label}-overlay.png`)]);
    execFileSync('convert',[phase,mesa,'-compose','difference','-composite',join(out,`${name}-${label}-difference.png`)]);
  }
  const old=b.rows.find(item=>key(item)===name);
  const semantic = item => ({publicDifferences:item.publicDifferences?.length ?? null, matched:item.geometry?.matched ?? null,
    total:item.geometry?.total ?? null, missing:item.geometry?.missing?.length ?? null,
    visibilityMismatches:item.geometry?.visibilityMismatches ?? null, centerHitMismatches:item.geometry?.centerHitMismatches ?? null,
    meanAbsolute:item.geometry?.meanAbsolute ?? null, p95Absolute:item.geometry?.p95Absolute ?? null, maxAbsolute:item.geometry?.maxAbsolute ?? null});
  rows.push({viewport:r.viewport,beforeMae:oldMae,afterMae:newMae,delta:newMae-oldMae,beforeGrid,afterGrid,worstGridDelta:afterGrid.worst-beforeGrid.worst,
    beforeSemantic:semantic(old),afterSemantic:semantic(r)});
}
const report={pin:a.pin,fixtureSha256:a.fixtureSha256,mesaWasmSha256:a.mesaWasmSha256,browser:a.browser,measurement:settings(a),beforeCommit:b.mesaCommit,afterCommit:a.mesaCommit,beforeSource:b.mesaServerSource,afterSource:a.mesaServerSource,afterDirty:a.mesaDirty,rows,
  worst:{beforeMae:Math.max(...rows.map(r=>r.beforeMae)),afterMae:Math.max(...rows.map(r=>r.afterMae)),beforeGrid:Math.max(...rows.map(r=>r.beforeGrid.worst)),afterGrid:Math.max(...rows.map(r=>r.afterGrid.worst)),largestViewportRegression:Math.max(...rows.map(r=>r.delta)),largestGridRegression:Math.max(...rows.map(r=>r.worstGridDelta))},
  limitations:'Full-image RGB MAE normalized by ImageMagick quantum range; 3×3 cell MAEs use 8-bit RGB normalized by 255. Lower is closer in pixels, not proof of perceptual, semantic or interactive parity. Backgrounds and blocked art dominate. Reference screenshots are separate captures; transitions, fonts and runtime differences can affect numbers. Examine captures, geometry, hit tests and action traces independently.'};
await writeFile(join(out,'distance.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
