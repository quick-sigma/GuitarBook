#!/usr/bin/env bash
# Build / test GuitarBook with Blood. Stages the needed Blood packages from a local checkout
# (BLOOD_SRC, default /tmp/opencode/blood) so nothing is fetched at build time.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
blood_src="${BLOOD_SRC:-/tmp/opencode/blood}"
stage="${GB_STAGE:-/tmp/opencode/gb_stage}"
export PATH="$HOME/.blood/bin:$HOME/.local/bin:$PATH"
export BLOOD_STD_STORE=0
blood="${BLOOD:-blood}"

stage_all() {
  rm -rf "$stage"
  mkdir -p "$stage/pkg" "$stage/guitarbook"
  rsync -a --delete "$blood_src/std/" "$stage/std/"
  for d in abi color gpu motion verify xml zip; do
    [ -d "$blood_src/pkg/$d" ] && rsync -a "$blood_src/pkg/$d/" "$stage/pkg/$d/"
  done
  rsync -a "$blood_src/pkg/ui/" "$stage/pkg/ui/"
  for d in core formats fretboard sheet app web; do
    [ -d "$here/packages/$d" ] && rsync -a "$here/packages/$d/" "$stage/guitarbook/$d/"
  done
  cat > "$stage/workspace.blood" <<'EOF'
Workspace {
    members: [
        "std", "pkg/abi", "pkg/color", "pkg/gpu", "pkg/motion", "pkg/verify", "pkg/xml", "pkg/zip",
        "pkg/ui", "pkg/ui/tokens", "pkg/ui/authority", "pkg/ui/doc", "pkg/ui/handoff",
        "pkg/ui/render_plan", "pkg/ui/web",
        "guitarbook/core", "guitarbook/formats", "guitarbook/fretboard", "guitarbook/sheet", "guitarbook/app", "guitarbook/web",
    ]
}
EOF
}

case "${1:-test}" in
  stage)
    stage_all
    (cd "$stage" && "$blood" --db db load .)
    ;;
  test)
    [ -f "$stage/workspace.blood" ] || { stage_all; (cd "$stage" && "$blood" --db db load .); }
    rsync -a "$here/packages/" "$stage/guitarbook/"
    shift || true
    (cd "$stage" && "$blood" --db db test "$@")
    ;;
  web)
    stage_all
    cd "$stage"
    "$blood" --db db load . >/dev/null
    "$blood" --db db build guitarbook.web --cdylib --target wasm32-unknown-unknown -o "$stage/surface.wasm"
    mkdir -p "$here/web"
    cp "$blood_src/pkg/ui/web/js/"{abi.js,trap.js,host.js,window.js,render.js,editor.js} "$here/web/"
    python3 "$here/scripts/patch_host.py" "$here/web"
    cp "$stage/pkg/ui/linux/shaders.wgsl.inc" "$here/web/ui.wgsl"
    cp "$stage/surface.wasm" "$here/web/surface.wasm"
    echo "built $here/web/surface.wasm ($(stat -c%s "$here/web/surface.wasm") bytes)"
    ;;
  *)
    echo "usage: $0 stage|test [args]|web" >&2; exit 2 ;;
esac
