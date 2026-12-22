import { readFileSync } from 'node:fs';
const { runWasm } = await import('./w/thunder-run.mjs'), bytes = readFileSync('w/Decide.wasm'), about = JSON.parse(readFileSync('w/Decide.json'));
const st = []; for (let i = 0; i < 200; i++) { const t = process.hrtime.bigint(); const { instance } = await WebAssembly.instantiate(bytes); instance.exports.refund(5n, 5n); st.push(Number(process.hrtime.bigint() - t) / 1000); } console.log('wasm load and first call, us: first', st[0].toFixed(0), 'median', st.sort((a, b) => a - b)[100].toFixed(0));
const { instance } = await WebAssembly.instantiate(bytes), x = instance.exports, g = await import('./generated/typescript/decide.ts'); x['thunder:rounds'].value = 1n << 60n;
const xs = Array.from({ length: 2048 }, (_, i) => [BigInt((i * 7919) % 20000), BigInt((i * 31) % 60)]); let sink = 0;
const time = (n, f) => { for (let k = 0; k < 200; k++) for (const v of xs) sink += f(v); const s = []; for (let k = 0; k < 400; k++) { const t = process.hrtime.bigint(); for (const v of xs) sink += f(v); s.push(Number(process.hrtime.bigint() - t) / xs.length); } s.sort((a, b) => a - b); console.log(n, 'median', s[200].toFixed(1), 'ns  p99', s[395].toFixed(1), 'ns'); };
time('refund, WebAssembly, called from JavaScript', (v) => x.refund(v[0], v[1]));
time('compound, WebAssembly, called from JavaScript', (v) => Number(x.compound(v[0], v[1]) & 1n));
const { call } = await runWasm(bytes, about); time('refund, WebAssembly, with thunder-run.mjs', (v) => call('refund', [{ money: String(v[0]) }, v[1]]).says.length);
