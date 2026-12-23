import { createHash, randomBytes } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { RaadError } from '../errors.js';

type Prefix = 'run' | 'cmd' | 'rec' | 'rep';
const ID = /^(run|cmd|rec|rep)_\d{8}T\d{6}_[a-z0-9]{6}$/;

export function newId(prefix: Prefix): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
  return `${prefix}_${stamp}_${randomBytes(3).toString('hex')}`;
}

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** Plain files under .raadkit/ in the project. Hashes reveal accidental edits, not deliberate forgery. */
export class Store {
  readonly root: string;
  constructor(projectDir: string) {
    this.root = join(resolve(projectDir), '.raadkit');
  }

  private folder(id: string): string {
    if (!ID.test(id))
      throw new RaadError(
        'EVIDENCE_INVALID',
        `"${id}" is not a valid evidence ID.`,
        'Copy the ID from a RaadKit result.',
      );
    for (const path of [this.root, join(this.root, id)]) {
      if (existsSync(path) && lstatSync(path).isSymbolicLink())
        throw new RaadError(
          'EVIDENCE_INVALID',
          `${path} is a symbolic link.`,
          'Replace it with a normal folder.',
        );
    }
    return join(this.root, id);
  }

  /** Creates the folder for a record and returns its path. */
  open(id: string): string {
    const folder = this.folder(id);
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const ignore = join(this.root, '.gitignore');
    if (!existsSync(ignore))
      writeFileSync(ignore, '# Evidence stays local unless you decide otherwise.\n*\n');
    return folder;
  }

  save(record: { id: string }, files: Record<string, string> = {}): string {
    const folder = this.open(record.id);
    const clean = JSON.parse(JSON.stringify(record)) as object;
    writeFileSync(
      join(folder, 'record.json'),
      `${JSON.stringify({ sha256: digest(clean), record: clean }, null, 2)}\n`,
    );
    for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
    return folder;
  }

  load<T>(id: string): T {
    const file = join(this.folder(id), 'record.json');
    if (!existsSync(file))
      throw new RaadError(
        'EVIDENCE_INVALID',
        `No evidence with ID ${id} in this project.`,
        'Run the scenario first, or check the ID.',
      );
    let saved: { sha256: string; record: T };
    try {
      saved = JSON.parse(readFileSync(file, 'utf8')) as typeof saved;
    } catch {
      throw new RaadError('EVIDENCE_INVALID', `Evidence ${id} cannot be read.`, 'Run the scenario again.');
    }
    if (digest(saved.record) !== saved.sha256)
      throw new RaadError(
        'EVIDENCE_INVALID',
        `Evidence ${id} was changed after it was collected.`,
        'Run the scenario again.',
      );
    return saved.record;
  }

  /** Newest first. */
  list(prefix: Prefix): string[] {
    if (!existsSync(this.root)) return [];
    return readdirSync(this.root)
      .filter((name) => ID.test(name) && name.startsWith(`${prefix}_`))
      .sort()
      .reverse();
  }
}
