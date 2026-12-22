// Small Thunder (small.mjs) as LLVM text, which clang turns into machine code for the computer it runs on. (docs/experiments.md)
//
// The layout others can rely on (`cHeader` writes it for C):
//   int32_t thunder_refund(int64_t amount, int64_t days, int32_t *answer, thunder_run *run);
//     gives 0 and fills `answer`, or gives 1 and fills run->site and run->value. Money is whole cents.
//   thunder_run { int64_t rounds (how many rounds of loops are left); int64_t value; int32_t site; }   24 bytes
// No memory is asked for and nothing is called from outside, so there is nothing to free. Every sum, difference, product, and
// division is checked. Each instruction carries its Thunder line, so a debugger shows the .thunder file. Browser-safe.
import { isWide } from './small.mjs';
import { MIN } from './small-run.mjs';

const ty = (k) => (isWide(k) ? 'i64' : 'i32');
export const symbol = (name) => `thunder_${name.replace(/[^A-Za-z0-9_]/g, (c) => `_u${c.codePointAt(0).toString(16)}_`)}`;
const CMP = { eq: 'eq', ne: 'ne', lt: 'slt', le: 'sle', gt: 'sgt', ge: 'sge' }, quote = (s) => `"${[...new TextEncoder().encode(s)].map((b) => (b >= 32 && b < 127 && b !== 34 && b !== 92 ? String.fromCharCode(b) : `\\${b.toString(16).padStart(2, '0').toUpperCase()}`)).join('')}"`;

/** The module as text. `folder`: where the .thunder file is, for a debugger. */
export function toLlvm(small, { folder = '.' } = {}) {
  const out = [], meta = [], note = (text) => meta.push(text) - 1;
  const unit = note(''), file = note(`!DIFile(filename: ${quote(small.file)}, directory: ${quote(folder)})`);
  meta[unit] = `distinct !DICompileUnit(language: DW_LANG_C11, file: !${file}, producer: "thunder", isOptimized: true, runtimeVersion: 0, emissionKind: FullDebug)`;
  const flags = [note('!{i32 2, !"Debug Info Version", i32 3}'), note('!{i32 7, !"Dwarf Version", i32 4}')];
  const types = { whole: note('!DIBasicType(name: "whole number", size: 64, encoding: DW_ATE_signed)'), money: note('!DIBasicType(name: "money, in cents", size: 64, encoding: DW_ATE_signed)'), yesno: note('!DIBasicType(name: "yes/no", size: 32, encoding: DW_ATE_signed)'), text: note('!DIBasicType(name: "text, its number", size: 32, encoding: DW_ATE_signed)') };

  const func = (f) => {
    const scope = note(`distinct !DISubprogram(name: ${quote(f.says)}, linkageName: ${quote(symbol(f.name))}, scope: !${file}, file: !${file}, line: ${f.at}, type: !DISubroutineType(types: !{null}), scopeLine: ${f.at}, unit: !${unit}, spFlags: DISPFlagDefinition | DISPFlagOptimized)`);
    let n = 0, done = false; const lines = [], places = new Map(), fresh = () => `%t${++n}`, label = () => `l${++n}`;
    const where = (at) => { if (!places.has(at)) places.set(at, note(`!DILocation(line: ${at ?? f.at}, scope: !${scope})`)); return `!dbg !${places.get(at)}`; };
    let at = f.at; const put = (t) => { if (!done) lines.push(`  ${t}, ${where(at)}`); }, make = (t) => { const v = fresh(); put(`${v} = ${t}`); return v; };
    const start = (l) => { lines.push(`${l}:`); done = false; }, go = (l) => { put(`br label %${l}`); done = true; }, fork = (c, a, b) => { put(`br i1 ${c}, label %${a}, label %${b}`); done = true; };
    const val = (v) => (v.c != null ? String(v.c) : make(`load ${ty(v.k)}, ptr %v${v.i}`)), save = (to, v) => put(`store ${ty(f.locals[to].k)} ${v}, ptr %v${to}`);
    const halt = (site, value = null) => { put(`store i32 ${site}, ptr %site`); if (value != null) put(`store i64 ${value}, ptr %value`); put('ret i32 1'); done = true; };
    const stopWhen = (c, site) => { const bad = label(), ok = label(); fork(c, bad, ok); start(bad); halt(site); start(ok); };
    const checked = (op, a, b, site) => { const p = make(`call { i64, i1 } @llvm.s${op}.with.overflow.i64(i64 ${a}, i64 ${b})`), r = make(`extractvalue { i64, i1 } ${p}, 0`); stopWhen(make(`extractvalue { i64, i1 } ${p}, 1`), site); return r; };
    const loops = [];
    const arith = (s) => {
      const a = val(s.a), b = val(s.b); if (['add', 'sub', 'mul'].includes(s.f)) return checked(s.f, a, b, s.site);
      stopWhen(make(`icmp eq i64 ${b}, 0`), s.zero);
      const least = make(`icmp eq i64 ${a}, ${MIN}`), minus1 = make(`icmp eq i64 ${b}, -1`);
      if (s.f === 'quot' || s.f === 'floor') stopWhen(make(`and i1 ${least}, ${minus1}`), s.site);
      // (The remainder of anything by -1 is 0. Asked as "by 1", because the smallest number by -1 is not allowed in LLVM.)
      const by = s.f === 'rem' || s.f === 'mod' ? make(`select i1 ${minus1}, i64 1, i64 ${b}`) : b, q = s.f === 'rem' || s.f === 'mod' ? null : make(`sdiv i64 ${a}, ${by}`); if (s.f === 'quot') return q;
      const r = make(`srem i64 ${a}, ${by}`); if (s.f === 'rem') return r;
      const some = make(`icmp ne i64 ${r}, 0`), x = make(`xor i64 ${a}, ${b}`), signs = make(`icmp slt i64 ${x}, 0`), off = make(`and i1 ${some}, ${signs}`);
      return s.f === 'floor' ? make(`sub i64 ${q}, ${make(`zext i1 ${off} to i64`)}`) : make(`add i64 ${r}, ${make(`select i1 ${off}, i64 ${b}, i64 0`)}`);
    };
    const block = (steps) => { for (const s of steps) { if (done) return; at = s.at ?? at; step(s); } };
    const step = (s) => {
      switch (s.op) {
        case 'copy': save(s.to, val(s.a)); return;
        case 'not': save(s.to, make(`xor i32 ${val(s.a)}, 1`)); return;
        case 'step': save(s.to, make(`add nsw i64 ${val({ k: 'whole', i: s.to })}, 1`)); return;
        case 'neg': save(s.to, checked('sub', '0', val(s.a), s.site)); return;
        case 'abs': { const v = val(s.a); stopWhen(make(`icmp eq i64 ${v}, ${MIN}`), s.site); save(s.to, make(`call i64 @llvm.abs.i64(i64 ${v}, i1 false)`)); return; }
        case 'arith': save(s.to, arith(s)); return;
        case 'cmp': { const a = val(s.a), b = val(s.b); save(s.to, make(`zext i1 ${make(`icmp ${CMP[s.f]} ${ty(s.a.k)} ${a}, ${b}`)} to i32`)); return; }
        case 'call': { const args = s.args.map((a) => `${ty(a.k)} ${val(a)}`), no = label(), ok = label(), c = make(`call i32 @${symbol(s.name)}(${[...args, `ptr %v${s.to}`, 'ptr %run'].join(', ')})`); fork(make(`icmp ne i32 ${c}, 0`), no, ok); start(no); put('ret i32 1'); done = true; start(ok); return; }
        case 'if': {
          const yes = label(), no = label(), end = label(); fork(make(`icmp ne i32 ${val(s.cond)}, 0`), yes, no); let open = false;
          for (const [l, steps] of [[yes, s.then], [no, s.otherwise]]) { start(l); block(steps); if (!done) { open = true; go(end); } }
          if (open) start(end); return;
        }
        case 'loop': {
          const again = label(), L = { next: label(), out: label(), left: false }; loops.push(L); const here = at; go(again); start(again);
          const left = make('load i64, ptr %rounds'), less = make(`sub i64 ${left}, 1`); put(`store i64 ${less}, ptr %rounds`); stopWhen(make(`icmp slt i64 ${less}, 0`), s.long);
          block(s.body); if (!done) go(L.next); start(L.next); at = here; block(s.next); if (!done) go(again); loops.pop(); start(L.out); return; // (a block nothing jumps to is allowed)
        }
        case 'leave': go(loops.at(-s.loops).out); return;
        case 'skip': go(loops.at(-1).next); return;
        case 'give': put(`store ${ty(s.a.k)} ${val(s.a)}, ptr %answer`); put('ret i32 0'); done = true; return;
        case 'stop': { const v = val(s.a); halt(s.site, isWide(s.a.k) ? v : s.a.c != null ? v : make(`zext i32 ${v} to i64`)); return; }
        default: throw new Error(`No LLVM for "${s.op}".`);
      }
    };
    block(f.steps); if (!done) { lines.push('  unreachable'); }
    out.push(`define i32 @${symbol(f.name)}(${[...f.inputs.map((p, i) => `${ty(p.k)} %a${i}`), 'ptr %answer', 'ptr %run'].join(', ')}) !dbg !${scope} {`);
    f.locals.forEach((l, i) => out.push(`  %v${i} = alloca ${ty(l.k)}`));
    out.push('  %rounds = getelementptr i8, ptr %run, i64 0', '  %value = getelementptr i8, ptr %run, i64 8', '  %site = getelementptr i8, ptr %run, i64 16');
    f.inputs.forEach((p, i) => out.push(`  store ${ty(p.k)} %a${i}, ptr %v${i}`));
    f.locals.forEach((l, i) => { if (!l.says) return; const v = note(`!DILocalVariable(name: ${quote(l.says)}, ${i < f.inputs.length ? `arg: ${i + 1}, ` : ''}scope: !${scope}, file: !${file}, line: ${f.at}, type: !${types[l.k]})`); out.push(`    #dbg_declare(ptr %v${i}, !${v}, !DIExpression(), !${(where(f.at), places.get(f.at))})`); });
    out.push(...lines, '}', '');
  };
  small.functions.forEach(func);
  return [`; Made by Thunder from ${small.file.replace(/[\r\n]/g, ' ')}. An experiment: see docs/experiments.md.`, `source_filename = ${quote(small.file)}`, '', ...out,
    ...['add', 'sub', 'mul'].map((o) => `declare { i64, i1 } @llvm.s${o}.with.overflow.i64(i64, i64)`), 'declare i64 @llvm.abs.i64(i64, i1)', '',
    `!llvm.dbg.cu = !{!${unit}}`, `!llvm.module.flags = !{${flags.map((x) => `!${x}`).join(', ')}}`, ...meta.map((m, i) => `!${i} = ${m}`), ''].join('\n');
}

const C = { whole: 'int64_t', money: 'int64_t', yesno: 'int32_t', text: 'int32_t' };
/** The functions, for a C, C++, Rust, or Swift program to call. */
export function cHeader(small) {
  const safe = (t) => t.replace(/\*\//g, '* /').replace(/[\r\n]/g, ' ');
  return ['/* Made by Thunder. An experiment: see docs/experiments.md. Money is whole cents. */', '#ifndef THUNDER_SMALL_H', '#define THUNDER_SMALL_H', '#include <stdint.h>', '', 'typedef struct {', '  int64_t rounds; /* how many rounds of loops may still run: set it before each call */', '  int64_t value;  /* after a stop: the value it stopped with */', '  int32_t site;   /* after a stop: its number in "sites" */', '} thunder_run;', '',
    ...small.functions.flatMap((f) => [`/* ${safe(f.says)} (line ${f.at}). Gives 0 and fills answer, or 1 and fills run. */`, `int32_t ${symbol(f.name)}(${[...f.inputs.map((p) => `${C[p.k]} ${symbol(p.name).slice(8)}_`), `${C[f.gives]} *answer`, 'thunder_run *run'].join(', ')});`, '']),
    ...(small.texts.length ? ['/* Texts, by number:', ...small.texts.map((t, i) => `   ${i}  ${safe(JSON.stringify(t))}`), '*/', ''] : []), '#endif', ''].join('\n');
}
/** A small C program that answers lines of "<function number> <input> …", to test with. Nothing in it comes from the Thunder file but names. */
export function cTester(small) {
  return ['#include "thunder_small.h"', '#include <inttypes.h>', '#include <stdio.h>', '#include <stdlib.h>', 'int main(int argc, char **argv) {', '  int64_t rounds = argc > 1 ? strtoll(argv[1], 0, 10) : 100000; int f;', '  while (scanf("%d", &f) == 1) {', '    int64_t a[32]; thunder_run run = { rounds, 0, 0 }; int32_t bad = 0; int64_t gives = 0;', '    switch (f) {',
    ...small.functions.map((f, i) => `    case ${i}: { for (int i = 0; i < ${f.inputs.length}; i++) if (scanf("%" SCNd64, &a[i]) != 1) return 2; ${C[f.gives]} g = 0; bad = ${symbol(f.name)}(${[...f.inputs.map((p, j) => `(${C[p.k]})a[${j}]`), '&g', '&run'].join(', ')}); gives = g; break; }`),
    '    default: return 2;', '    }', '    if (bad) printf("1 %d %" PRId64 "\\n", run.site, run.value); else printf("0 %" PRId64 "\\n", gives);', '  }', '  return 0;', '}', ''].join('\n');
}
