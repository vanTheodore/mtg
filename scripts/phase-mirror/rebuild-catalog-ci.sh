#!/usr/bin/env bash
# Regenerate the shipped exports using the pinned Phase parser. Fail closed if
# a real game cannot be completed from each resulting pack combination.
set -euo pipefail
export CARGO_BUILD_JOBS=1 CARGO_INCREMENTAL=0
export RUSTFLAGS='-Zcrate-attr=feature(if_let_guard) -Zcrate-attr=feature(let_chains) -Zcrate-attr=feature(slice_as_chunks) -Zthreads=1 -Zshare-generics -Zmir-opt-level=0'
old_version=$(node -p "require('./static/data/catalog/index.json').version")
# build-catalog.ts adds these same Rust flags itself; don't repeat feature
# attributes when invoking it. The direct packcheck invocation still needs them.
env -u RUSTFLAGS bun run catalog:build
bun scripts/import-set.ts --set-file data/mtgjson/10E.es.json --out "$RUNNER_TEMP/10e.atomic.json"
env -u RUSTFLAGS bun run catalog:build "$RUNNER_TEMP/10e.atomic.json" "$RUNNER_TEMP/10e"
mkdir -p "$RUNNER_TEMP/new-catalog"
bun scripts/catalog-packs.ts --input static/data/cards.json --out "$RUNNER_TEMP/new-catalog" --pack-id fixture --pack-label 'Catálogo de demostración' --core 'Plains,Island,Swamp,Mountain,Forest' --source 'Fixture de Phase (data/mtgjson/test_fixture.json)'
bun scripts/catalog-packs.ts --set-file "$RUNNER_TEMP/10e/cards.json" --out "$RUNNER_TEMP/new-catalog" --set-code 10E --pack-id 10e --append --source 'MTGJSON 10E.es.json (v3) → scripts/import-set.ts → bin catalog (Phase export)'
mkdir -p "$RUNNER_TEMP/catalog-reports"
cargo run -p mtg-engine-wasm --bin packcheck -j 1 -- "$RUNNER_TEMP/new-catalog/packs/fixture.json" static/data/decks.json 42 4000 > "$RUNNER_TEMP/catalog-reports/fixture.json"
cargo run -p mtg-engine-wasm --bin packcheck -j 1 -- "$RUNNER_TEMP/new-catalog/packs/fixture.json,$RUNNER_TEMP/new-catalog/packs/10e.json" docs/packcheck-10e-decks.json 7 4000 > "$RUNNER_TEMP/catalog-reports/10e.json"
node - "$RUNNER_TEMP/new-catalog/index.json" "$old_version" "$RUNNER_TEMP/catalog-reports/fixture.json" "$RUNNER_TEMP/catalog-reports/10e.json" <<'NODE'
const fs=require('fs');
const [path,version,...reports]=process.argv.slice(2);
for (const path of reports) { const r=JSON.parse(fs.readFileSync(path)); if(!r.loaded || r.unresolved_names.length || !r.steps || !r.game_over) throw Error(`Certification game incomplete: ${path}`); }
const index=JSON.parse(fs.readFileSync(path));
if(index.packs.length!==2 || index.packs.map(p=>p.id).join(',')!=='fixture,10e') throw Error('Unexpected pack inventory');
index.version=Number(version)+1;
for (const pack of index.packs) pack.verified=true;
fs.writeFileSync(path,JSON.stringify(index,null,2)+'\n');
NODE
mkdir -p "$RUNNER_TEMP/catalog-output/catalog/packs" "$RUNNER_TEMP/catalog-output/reports"
cp static/data/{cards.json,card-meta.json} "$RUNNER_TEMP/catalog-output/"
cp "$RUNNER_TEMP/new-catalog/index.json" "$RUNNER_TEMP/catalog-output/catalog/"
cp "$RUNNER_TEMP/new-catalog/packs/"*.json "$RUNNER_TEMP/catalog-output/catalog/packs/"
cp "$RUNNER_TEMP/catalog-reports/"*.json "$RUNNER_TEMP/catalog-output/reports/"
tar -czf "$RUNNER_TEMP/catalog-output.tar.gz" -C "$RUNNER_TEMP/catalog-output" cards.json card-meta.json catalog/index.json catalog/packs/fixture.json catalog/packs/10e.json reports/fixture.json reports/10e.json
node scripts/phase-mirror/transfer-catalog-ci.mjs
