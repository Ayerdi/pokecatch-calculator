#!/bin/sh
# Compila el combate a WebAssembly. Necesita Rust con el destino wasm32-unknown-unknown.
set -e
cd "$(dirname "$0")"
cargo build --release --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/kernel.wasm ../src/engine/kernel.wasm
ls -l ../src/engine/kernel.wasm
