import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codeState } from '../../src/evidence/code-state.js';
import { Store } from '../../src/evidence/store.js';
import { tempDir, tempRepo } from '../helpers.js';

const rec = { id: 'run_20260101T000000_abc123', origin: 'tool', kind: 'command', status: 'PASS' } as never;
describe('evidence store', () => {
  it('round-trips a record and ignores itself in git', () => {
    const store = new Store(tempDir());
    store.save(rec);
    expect(store.load('run_20260101T000000_abc123')).toMatchObject({ status: 'PASS' });
    expect(readFileSync(join(store.root, '.gitignore'), 'utf8')).toContain('*');
  });
  it('detects edited evidence', () => {
    const store = new Store(tempDir());
    const file = join(store.save(rec), 'record.json');
    writeFileSync(file, readFileSync(file, 'utf8').replace('PASS', 'FAIL'));
    expect(() => store.load('run_20260101T000000_abc123')).toThrow(/changed after/);
  });
  it.each(['../../etc', 'run_1/../../x', '/etc/passwd', '..\\x', ''])('rejects the id %j', (id) =>
    expect(() => new Store(tempDir()).load(id)).toThrow(/not a valid/),
  );
  it('refuses a symlinked evidence folder', () => {
    const dir = tempDir();
    mkdirSync(join(dir, 'elsewhere'));
    symlinkSync(join(dir, 'elsewhere'), join(dir, '.raadkit'), 'junction');
    expect(() => new Store(dir).save(rec)).toThrow(/symbolic link/);
  });
});

describe('code state', () => {
  it('changes with uncommitted edits and new files, but not with RaadKit output', async () => {
    const dir = tempRepo();
    const a = await codeState(dir);
    new Store(dir).save(rec);
    expect((await codeState(dir)).tree).toBe(a.tree);
    writeFileSync(join(dir, 'new.js'), '1');
    const b = await codeState(dir);
    expect(b.commit).toBe(a.commit);
    expect(b.tree).not.toBe(a.tree);
  });
  it('is unknown outside git', async () =>
    expect(await codeState(tempDir())).toEqual({ commit: null, tree: null }));
});
