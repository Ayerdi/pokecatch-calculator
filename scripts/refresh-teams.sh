#!/usr/bin/env bash
# Ejecutar tras data:import. Cada búsqueda guarda un archivo por jefe y
# comprueba la huella conjunta del motor y los datos antes de reanudar.
set -euo pipefail
cd "$(dirname "$0")/.."
workers=${WORKERS:-4}
sha=$(node --input-type=module -e "import {dataSha} from './scripts/search-best.ts'; console.log(dataSha())")
mkdir -p ".search/$sha"
exec 9>.search/refresh.lock
flock -n 9 || { echo 'Ya hay una campaña de equipos en curso.' >&2; exit 1; }
check_input() {
  node --input-type=module -e "import {dataSha} from './scripts/search-best.ts'; if (dataSha() !== process.argv[1]) throw Error('Han cambiado el motor o los datos')" "$sha"
}
phase() {
  local name=$1
  shift
  check_input
  printf '%s %s\n' "$(date -Is)" "$name"
  "$@"
}
# El equipo anterior solo es candidato. Las tres modalidades se vuelven a
# buscar y se confirman con los mismos dados independientes del resto.
phase inicial npm run data:measure -- 10000 "$workers"
seeds=()
if [[ -n ${SEEDS:-} ]]; then seeds=("--seeds=$SEEDS"); fi
phase seguro npm run data:search -- "--workers=$workers" "${seeds[@]}"
phase elegir npm run data:publish-best -- --goal=safe
if [[ -f .search/better.json ]]; then
  mv .search/better.json ".search/$sha/better-before-check-$(date +%s).json"
fi
phase verificar npm run data:check-best -- "--workers=$workers" || {
  check_input
  bosses=$(node -e 'console.log(Object.keys(require("./.search/better.json")).join(","))')
  [[ -n "$bosses" ]] || exit 1
  cp .search/better.json ".search/$sha/better.json"
  phase mejorar npm run data:search -- --force "--bosses=$bosses" "--seeds=.search/$sha/better.json" "--workers=$workers"
  phase reelegir npm run data:publish-best -- --goal=safe
  phase confirmar npm run data:check-best -- "--workers=$workers"
}
for goal in fast short; do
  phase "$goal" npm run data:search -- "--goal=$goal" "--workers=$workers"
  phase "elegir-$goal" npm run data:publish-best -- "--goal=$goal"
done
phase medir npm run data:measure -- 10000 "$workers"
phase sustitutos npm run data:subs -- "--workers=$workers"
phase pruebas npm test
phase compilar npm run build
phase recorridos npm run test:e2e
phase fin echo "Equipos validados para $sha"
