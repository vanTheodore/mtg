#!/usr/bin/env bash
# Runs only against the Phase and Mesa checkouts and verified binaries installed
# by phase-mirror.yml. Generated fixtures contain *synthetic* game information.
set -euo pipefail
: "${RUNNER_TEMP:?}" "${MIRROR_EXPECTED_HEAD:?}" "${PHASE_CHECKOUT:?}"
export PHASE_ORIGINAL_URL=http://127.0.0.1:4173
export MESA_MIRROR_URL=http://127.0.0.1:5173
export MESA_SERVER_SOURCE='CI: Vite started from the exact candidate checkout in this job'
root="$RUNNER_TEMP/phase-mirror-campaign"
mkdir -p "$root/captures" "$root/synthetic" "$root/publish"
(cd "$PHASE_CHECKOUT/client" && pnpm exec vite --host 127.0.0.1 --port 4173 --strictPort > "$root/phase.log" 2>&1) & phase_pid=$!
(bun run dev --port 5173 --strictPort > "$root/mesa.log" 2>&1) & mesa_pid=$!
trap 'kill "$phase_pid" "$mesa_pid" 2>/dev/null || true' EXIT
for port in 4173 5173; do
  ready=0
  for i in $(seq 1 90); do
    if curl -fsS "http://127.0.0.1:$port/" > /dev/null; then ready=1; break; fi
    sleep 1
  done
  if [ "$ready" != 1 ]; then echo "::error::Vite server $port did not start"; exit 1; fi
done
PHASE_MIRROR_OUTPUT="$root/synthetic" PHASE_DEVELOPED_CREATURES=5 node scripts/phase-mirror/generate-developed.mjs
export PHASE_DEVELOPED_FIXTURE="$root/synthetic/developed.json"
node scripts/phase-mirror/verify-local-restore.mjs
for scene in developed sacrifice; do
  if [ "$scene" = developed ]; then export PHASE_DEVELOPED_FIXTURE="$root/synthetic/developed.json";
  else export PHASE_DEVELOPED_FIXTURE="$PWD/tests/e2e/fixtures/genuine-sacrifice.json"; fi
  for theme in dark light; do
    PHASE_MIRROR_THEME="$theme" PHASE_MIRROR_OUTPUT="$root/captures/$scene-$theme" node scripts/phase-mirror/developed-visual.mjs
  done
done
node scripts/phase-mirror/campaign-summary.mjs "$root/captures" "$root/publish"
# Preview only: remove the entire lower 45% to avoid publishing the synthetic
# local hand. The metric is computed on the original images, not these previews.
for image in "$root"/captures/*/*.png; do
  size=$(identify -format '%w %h' "$image")
  read -r width height <<< "$size"
  top=$((height * 55 / 100))
  parent=$(basename "$(dirname "$image")")
  mkdir -p "$root/publish/$parent"
  convert "$image" -fill '#111827' -draw "rectangle 0,$top $width,$height" "$root/publish/$parent/$(basename "$image")"
done
cp "$root/synthetic/developed.json" "$root/synthetic/provenance.json" "$root/publish/"
printf '%s\n' 'The developed fixture contains only generated game data, not a user game. PNG previews redact the lower 45%; metrics use unredacted captures. Sacrifice fixture is in the checked-out source.' > "$root/publish/README.txt"
