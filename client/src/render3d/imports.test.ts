import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { read, specifiers, SRC } from '../testutil/importWalk';

const listTs = (d: string) => readdirSync(join(SRC, d)).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
/** Every non-test .ts file under `d` (relative to src), subdirectories included. */
const walkTs = (d: string): string[] =>
  readdirSync(join(SRC, d), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walkTs(`${d}/${e.name}`) : e.name.endsWith('.ts') && !e.name.endsWith('.test.ts') && !e.name.endsWith('.testutil.ts') ? [`${d}/${e.name}`] : [],
  );
const render3d = walkTs('render3d');
const run = listTs('run').map((f) => `run/${f}`);

const bare = (f: string) => specifiers(read(f)).filter((s) => !s.startsWith('.'));

describe('run and render3d imports', () => {
  it('holds the module files', () => {
    expect(render3d).toContain('render3d/boot.ts');
    expect(run).toContain('run/view.ts');
  });
  it('no .ts file under src, tests included, imports phaser', () => {
    const all = (d: string): string[] => readdirSync(join(SRC, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(d ? `${d}/${e.name}` : e.name) : e.name.endsWith('.ts') ? [d ? `${d}/${e.name}` : e.name] : []));
    const users = all('')
      .filter((f) => specifiers(read(f)).some((s) => s === 'phaser' || s.startsWith('phaser/')));
    expect(users).toEqual([]);
  });
  it('package.json lists no phaser dependency', () => {
    const pkg = JSON.parse(readFileSync(join(SRC, '..', 'package.json'), 'utf8'));
    expect(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })).not.toContain('phaser');
  });
  it('main.ts has exactly one dynamic import target, ./render3d/boot', () => {
    const targets = new Set([...read('main.ts').matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1]));
    expect([...targets]).toEqual(['./render3d/boot']);
  });
  it('render3d/ uses only three/webgpu, three/tsl and the bloom addon as bare specifiers', () => {
    for (const f of render3d) for (const s of bare(f)) expect(['three/webgpu', 'three/tsl', 'three/addons/tsl/display/BloomNode.js'], `${f} imports ${s}`).toContain(s);
  });
  it('run/ has no bare specifier at all', () => {
    for (const f of run) expect(bare(f), f).toEqual([]);
  });
  it('main.ts has no static import of render3d', () => {
    const stat = [...read('main.ts').matchAll(/^\s*(?:import|export)\s[^;]*?from\s*['"]([^'"]+)['"]/gm)].map((m) => m[1]);
    expect(stat.filter((s) => s.includes('render3d'))).toEqual([]);
  });
  it('the static import graph from main.ts never reaches three', () => {
    // Static imports and re-exports only (the one `import()` is the render3d chunk); type imports are skipped by `specifiers`.
    const staticSpecs = (f: string): string[] => [...read(f).matchAll(/^\s*(?:import|export)\s(?!type\b)[^;]*?from\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]/gm)].map((m) => m[1] ?? m[2]);
    const resolve = (from: string, s: string): string | null => {
      const base = relative(SRC, join(SRC, dirname(from), s));
      return [`${base}.ts`, `${base}/index.ts`].find((c) => existsSync(join(SRC, c))) ?? null;
    };
    const seen = new Set<string>(['main.ts']), todo = ['main.ts'], path = new Map<string, string>();
    while (todo.length) {
      const f = todo.pop()!;
      for (const s of staticSpecs(f)) {
        if (!s.startsWith('.')) { expect(s, `${path.get(f) ?? 'main.ts'} -> ${f} imports ${s}`).not.toMatch(/^three(\/|$)/); continue; }
        const r = resolve(f, s);
        if (r && !seen.has(r)) { seen.add(r); path.set(r, `${path.get(f) ?? 'main.ts'} -> ${f}`); todo.push(r); }
      }
    }
    expect(seen.size).toBeGreaterThan(5);
    expect([...seen].filter((f) => f.startsWith('render3d/'))).toEqual([]);
  });
  it('render3d/skin/ imports nothing from demon/ or dragon/, type imports included', () => {
    const files = readdirSync(join(SRC, 'render3d/skin'), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
    expect(files).toContain('layer.ts');
    for (const f of files) {
      // a regex over the raw text, so `import type` and `export ... from` count too
      const from = [...read(`render3d/skin/${f}`).matchAll(/\bfrom\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
      expect(from.filter((s) => /\/(demon|dragon)(\/|$)/.test(s) || /^\.\.\/(demon|dragon)\b/.test(s)), f).toEqual([]);
    }
  });
  it('human/ imports skin/ and no figure folder; gear/ imports skin/ only; skin/ imports none of human/, gear/, ranger/', () => {
    // folders that do not exist yet count as empty; the raw-text regex counts `import type` and re-exports
    const files = (d: string) => (existsSync(join(SRC, d)) ? walkTs(d) : []);
    const froms = (f: string) => [...read(f).matchAll(/\bfrom\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
    // the folder under render3d/ that specifier `s`, written in file `f`, lands in (the file's own folder for './x'); undefined outside folders
    const folder = (f: string, s: string): string | undefined => {
      if (!s.startsWith('.')) return undefined;
      const parts = relative(SRC, join(SRC, dirname(f), s)).split('/');
      return parts[0] === 'render3d' && parts.length > 2 ? parts[1] : undefined;
    };
    expect(folder('render3d/skin/x.ts', '../ranger/x')).toBe('ranger');
    expect(folder('render3d/skin/x.ts', './mesh')).toBe('skin');
    expect(folder('render3d/skin/sub/y.ts', '../../ranger/x')).toBe('ranger');
    expect(folder('render3d/skin/sub/y.ts', '../ranger/x')).toBe('skin');
    expect(folder('render3d/skin/x.ts', '../lightNodes')).toBeUndefined();
    expect(folder('render3d/skin/x.ts', '../../../generated/defs')).toBeUndefined();
    expect(folder('render3d/skin/x.ts', 'three/webgpu')).toBeUndefined();
    const figures = ['demon', 'dragon', 'lich', 'ranger', 'paladin', 'models', 'gear'];
    for (const f of files('render3d/human')) expect(froms(f).filter((s) => figures.includes(folder(f, s) ?? '')), f).toEqual([]);
    for (const f of files('render3d/gear')) expect(froms(f).filter((s) => { const d = folder(f, s); return d !== undefined && d !== 'skin' && d !== 'gear'; }), f).toEqual([]);
    for (const f of files('render3d/skin')) expect(froms(f).filter((s) => ['human', 'gear', 'ranger', 'paladin'].includes(folder(f, s) ?? '')), f).toEqual([]);
    // the two heroes stand apart (#493): what they share is in human/, gear/ and skin/
    expect(files('render3d/paladin')).toContain('render3d/paladin/body.ts');
    for (const f of files('render3d/paladin')) expect(froms(f).filter((s) => folder(f, s) === 'ranger'), f).toEqual([]);
    for (const f of files('render3d/ranger')) expect(froms(f).filter((s) => folder(f, s) === 'paladin'), f).toEqual([]);
  });
  it('render3d/dragon/, dragonStage.ts and dragonScript.ts import nothing from the demon (its folder, stage or script), type imports included', () => {
    const files = [...walkTs('render3d/dragon'), 'render3d/dragonStage.ts', 'render3d/dragonScript.ts'];
    expect(files).toContain('render3d/dragon/figure.ts');
    // `from '../demon/x'`, `'./demon/x'`, `'./demonStage'`, `'./demonScript'`: the same raw-text regex, so `import type` and re-exports count
    const demon = /\/demon(\/|Stage|Script|$)/;
    expect(demon.test('../demon/pose')).toBe(true);
    expect(demon.test('./demonStage')).toBe(true);
    expect(demon.test('../skin/layer')).toBe(false);
    for (const f of files) {
      const from = [...read(f).matchAll(/\bfrom\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
      expect(from.filter((s) => demon.test(s)), f).toEqual([]);
    }
  });
});
