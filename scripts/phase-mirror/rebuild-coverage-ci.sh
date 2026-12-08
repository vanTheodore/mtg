#!/usr/bin/env bash
set -euo pipefail
export CARGO_BUILD_JOBS=1 CARGO_INCREMENTAL=0
export RUSTFLAGS='-Zcrate-attr=feature(if_let_guard) -Zcrate-attr=feature(let_chains) -Zcrate-attr=feature(slice_as_chunks) -Zthreads=1 -Zshare-generics -Zmir-opt-level=0'
# Coverage cannot relabel an old parser/game as evidence for a newer pin. The
# catalog recovery records the new build and native certification separately.
base=$(node <<'NODE'
const fs=require('fs');
const pin=JSON.parse(fs.readFileSync('docs/PHASE-UPSTREAM-PIN.json')).commit;
const base=pin==='ed241e9a2f79e0483a4bd0963d1d3a247ce59d69'
  ? 'docs/evidence/phase-experience/mirror-4-work-in-progress/catalog-ed241e9'
  : `docs/evidence/phase-experience/mirror-5-upstream/catalog-${pin.slice(0,8)}`;
const provenance=JSON.parse(fs.readFileSync(`${base}/provenance.json`));
if(provenance.phase!==pin || provenance.kind!=='phase-catalog') throw Error('Catalog provenance belongs to a different Phase pin');
for(const pack of ['fixture','10e']) {
  const report=JSON.parse(fs.readFileSync(`${base}/${pack}.json`));
  if(report.engine_source!==`phase ${pin}` || !report.loaded || !report.game_over || !Array.isArray(report.unresolved_names) || report.unresolved_names.length)
    throw Error(`Missing genuine current-pin certification game: ${pack}`);
}
console.log(base);
NODE
)
cargo build --locked -p mtg-engine-wasm --bin coveragepack -j 1
bun scripts/build-coverage.ts --bin target/debug/coveragepack --exercised "$base/10e.json"
node - "$base" <<'NODE'
const fs=require('fs');
const base=process.argv[2], path='docs/engine-coverage.json';
const record=JSON.parse(fs.readFileSync(path));
const pin=JSON.parse(fs.readFileSync('docs/PHASE-UPSTREAM-PIN.json')).commit;
record.engine_source=`phase ${pin}`;
for(const pack of record.packs) {
  const run=JSON.parse(fs.readFileSync(`${base}/${pack.id}.json`));
  if(run.engine_source!==`phase ${pin}` || !run.loaded || run.unresolved_names.length || !run.game_over) throw Error('Missing current-pin certification game');
  const parse=pack.evidence.find(e=>e.kind==='parse');
  const game=pack.evidence.find(e=>e.kind==='game');
  parse.detail=`Phase ${pin} regeneró y deserializó el pack ${pack.id} con SHA-256 ${pack.sha256}; las fuentes y la procedencia constan en ${base}/provenance.json.`;
  game.detail=`${base}/${pack.id}.json: partida nativa completa, semilla ${run.seed}, ${run.steps} pasos, sin nombres sin resolver. Una partida ejercita sólo una parte del pack.`;
  delete game.reexecuted_this_commit;
  pack.note='Cobertura por carta calculada por Phase sobre los bytes del pack; una partida completa sólo ejercita una parte y no certifica exhaustivamente las reglas.';
}
fs.writeFileSync(path,JSON.stringify(record,null,1)+'\n');
NODE
mkdir -p "$RUNNER_TEMP/coverage-output/coverage"
node - "$RUNNER_TEMP/coverage-output" <<'NODE'
const fs=require('fs'), path=require('path'), out=process.argv[2];
const index=JSON.parse(fs.readFileSync('static/data/catalog/index.json'));
for(const p of index.packs){const n=`${p.id}.${p.sha256.slice(0,8)}.json`;fs.copyFileSync(`static/data/catalog/coverage/${n}`,path.join(out,'coverage',n));}
fs.copyFileSync('docs/engine-coverage.json',path.join(out,'engine-coverage.json'));
NODE
tar -czf "$RUNNER_TEMP/coverage-output.tar.gz" -C "$RUNNER_TEMP/coverage-output" engine-coverage.json coverage
node scripts/phase-mirror/transfer-coverage-ci.mjs
