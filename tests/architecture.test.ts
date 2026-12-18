import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (p.endsWith('.ts')) out.push(p);
  }
  return out;
}

const coreFiles = walk(join(process.cwd(), 'src/core'));

describe('architecture — core purity', () => {
  it('finds core files', () => {
    expect(coreFiles.length).toBeGreaterThan(10);
  });

  it('core never imports render/ui/app/content or uses DOM / wall-clock / Math.random', () => {
    const offenders: string[] = [];
    const forbiddenPatterns: [RegExp, string][] = [
      [/from\s+['"](?:\.\.\/)+(?:render|ui|app|content)\//, 'imports presentation layer'],
      [/from\s+['"][^'"]*(?:render|ui|app|content)\//, 'imports presentation layer'],
      [/\bdocument\s*\./, 'uses document'],
      [/\bwindow\s*\./, 'uses window'],
      [/\brequestAnimationFrame\s*\(/, 'uses rAF'],
      [/\bperformance\s*\.\s*now\s*\(/, 'uses performance.now'],
      [/\bDate\s*\.\s*now\s*\(/, 'uses Date.now'],
      [/\bnew\s+Date\s*\(/, 'uses Date'],
      [/\bMath\s*\.\s*random\s*\(/, 'uses Math.random'],
      [/\bsetTimeout\s*\(/, 'uses setTimeout'],
      [/\bsetInterval\s*\(/, 'uses setInterval'],
    ];
    for (const file of coreFiles) {
      const raw = readFileSync(file, 'utf8');
      // strip block & line comments so documentation mentioning these words does not trip the test
      const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
      for (const [re, why] of forbiddenPatterns) {
        if (re.test(code)) offenders.push(`${file}: ${why}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('render does not import sim systems, save or commands', () => {
    let files: string[] = [];
    try {
      files = walk(join(process.cwd(), 'src/render'));
    } catch {
      return;
    }
    const offenders: string[] = [];
    for (const file of files) {
      const raw = readFileSync(file, 'utf8');
      if (/from\s+['"][^'"]*core\/(sim|save|systems|init|data\/)/.test(raw)) offenders.push(file);
      if (/from\s+['"][^'"]*core\/(sim|save|systems|init)/.test(raw)) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });
});
