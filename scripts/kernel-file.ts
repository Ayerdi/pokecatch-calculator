import fs from 'node:fs';
export const kernelModule = () => new WebAssembly.Module(fs.readFileSync(new URL('../src/engine/kernel.wasm', import.meta.url)));
