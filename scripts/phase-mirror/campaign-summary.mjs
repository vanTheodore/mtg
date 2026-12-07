// Summarize a complete CI campaign without copying fixture identities or hands.
// The expected matrix is explicit: a missing capture is a failure, not a mean.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync,execFileSync} from 'node:child_process';
import {join,resolve} from 'node:path';
const [rootArg,outArg]=process.argv.slice(2);
if(!rootArg||!outArg) throw new Error('Usage: campaign-summary.mjs CAPTURES OUTPUT');
const root=resolve(rootArg), out=resolve(outArg);
const scenes=['developed','sacrifice'], themes=['dark','light'];
const sizes=['1440x900','390x844','320x844'];
const rows=[]; let identity, commonSettings; const fixtures={};
for(const scene of scenes) for(const theme of themes){
  const dir=join(root,`${scene}-${theme}`);
  const report=JSON.parse(await readFile(join(dir,'report.json'),'utf8'));
  const current=Object.fromEntries(['pin','phaseWasmSha256','phaseReferenceRun','mesaCommit','mesaTree','workspaceSha256','mesaWasmSha256','mesaWasmInputKey','browser','runtime'].map(k=>[k,report[k]]));
  if(Object.values(current).some(x=>!x)) throw new Error('Missing provenance');
  if(!identity) identity=current; else if(JSON.stringify(identity)!==JSON.stringify(current)) throw new Error('Mixed candidate or reference identity');
  if(report.mesaDirty || report.sourceChanged || report.fixtureChanged || report.fixtureSha256After!==report.fixtureSha256 || report.wasmBaseline!=='working tree') throw new Error('Capture is not an unchanged exact candidate');
  if(report.measurement.theme!==theme) throw new Error('Wrong theme');
  const {theme: _theme, ...settings}=report.measurement;
  if(!commonSettings) commonSettings=settings; else if(JSON.stringify(commonSettings)!==JSON.stringify(settings)) throw new Error('Mixed measurement settings');
  if(fixtures[scene] && fixtures[scene]!==report.fixtureSha256) throw new Error('Scene changed across themes');
  fixtures[scene]=report.fixtureSha256;
  const got=report.rows.map(r=>`${r.viewport.width}x${r.viewport.height}`).sort();
  if(JSON.stringify(got)!==JSON.stringify([...sizes].sort()) || report.rows.some(r=>r.status!=='captured')) throw new Error('Incomplete matrix');
  for(const row of report.rows){
    const {width:w,height:h}=row.viewport, size=`${w}x${h}`;
    const phase=join(dir,`${size}-phase.png`), mesa=join(dir,`${size}-mesa.png`);
    const images=[phase,mesa];
    const hashes=await Promise.all(images.map(async image=>createHash('sha256').update(await readFile(image)).digest('hex')));
    if(JSON.stringify(hashes)!==JSON.stringify(row.imageSha256)) throw new Error('Image digest mismatch');
    for(const image of images) if(execFileSync('identify',['-format','%w %h',image],{encoding:'utf8'}).trim()!==`${w} ${h}`) throw new Error('Image size mismatch');
    const cmp=spawnSync('compare',['-metric','MAE',phase,mesa,'null:'],{encoding:'utf8'});
    if(cmp.status!==0 && cmp.status!==1) throw new Error('ImageMagick comparison failed');
    const value=Number(cmp.stderr.match(/\(([^)]+)\)/)?.[1]);
    if(!Number.isFinite(value)) throw new Error('Invalid distance');
    const rgb=image=>execFileSync('convert',[image,'-alpha','off','-depth','8','rgb:-'],{maxBuffer:w*h*3+1024});
    const a=rgb(phase), b=rgb(mesa);
    if(a.length!==w*h*3 || b.length!==a.length) throw new Error('Invalid RGB image');
    const sums=Array(9).fill(0), counts=Array(9).fill(0);
    for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
      const cell=Math.min(2,Math.floor(y*3/h))*3+Math.min(2,Math.floor(x*3/w)), i=(y*w+x)*3;
      sums[cell]+=Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]); counts[cell]+=3;
    }
    const cells=sums.map((sum,i)=>sum/counts[i]/255), worstCell=Math.max(...cells);
    rows.push({scene,theme,viewport:row.viewport,mae:value,cells,worstCell,worstCellIndex:cells.indexOf(worstCell),
      // The source frames are synthetic but may show a hand. Preserve their
      // hashes (and public per-object geometry), not unredacted pixels.
      unredactedImageSha256:hashes, phaseGroups:row.phaseGroups, mesaGroups:row.mesaGroups,
      phaseGeometry:row.geometry.phase, mesaGeometry:row.geometry.mesa,
      publicDifferencePaths:row.publicDifferences.map(d=>d.path),matched:row.geometry.matched,total:row.geometry.total,missing:row.geometry.missing.length,visibilityMismatches:row.geometry.visibilityMismatches,centerHitMismatches:row.geometry.centerHitMismatches});
  }
}
const values=rows.map(r=>r.mae).sort((a,b)=>a-b);
const median=values.length%2 ? values[Math.floor(values.length/2)] : (values[values.length/2-1]+values[values.length/2])/2;
const worstCellRow=rows.reduce((worst,row)=>row.worstCell>worst.worstCell?row:worst);
const summary={identity,settings:commonSettings,fixtures,rows,aggregate:{count:values.length,mean:values.reduce((a,b)=>a+b,0)/values.length,median,p95:values[Math.ceil(values.length*.95)-1],worst:values.at(-1),worstCell:{scene:worstCellRow.scene,theme:worstCellRow.theme,viewport:worstCellRow.viewport,index:worstCellRow.worstCellIndex,mae:worstCellRow.worstCell}},limitations:'RGB full-image and 3×3 cell MAE, blocked artwork and upstream default Phase appearance; not perceptual or semantic parity. Cases are not weighted by play frequency. Source captures contain synthetic hands and remain separate.'};
await mkdir(out,{recursive:true});
await writeFile(join(out,'summary.json'),JSON.stringify(summary,null,2));
console.log(JSON.stringify(summary,null,2));
