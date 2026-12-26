import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { activityMonth, latestActivity, tokensOf } from '../../src/lib/data';

// Catalog files written before 2026-12-27 hold bot listing events: 63,178 of December's 63,571 rows.
describe('listing events in older catalog files', () => {
  let dir: string;
  const before = process.env.CATALOG_DIR;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'catalog-'));
    mkdirSync(join(dir, 'activity'));
    mkdirSync(join(dir, 'tokens'));
    const rows = [{ id: 'a', kind: 'listed' }, { id: 'b', kind: 'sale' }, { id: 'c', kind: 'transfer' }];
    writeFileSync(join(dir, 'activity', '2026-12.json'), JSON.stringify(rows));
    writeFileSync(join(dir, 'activity', '2026-11.json'), JSON.stringify([{ id: 'd', kind: 'mint' }]));
    writeFileSync(join(dir, 'tokens', 'x.json'), JSON.stringify([{ id: '1', recent: rows }]));
    process.env.CATALOG_DIR = dir;
  });
  afterEach(() => {
    if (before === undefined) delete process.env.CATALOG_DIR;
    else process.env.CATALOG_DIR = before;
    rmSync(dir, { recursive: true, force: true });
  });

  it('are left out of the ledger, the month pages and the work pages', () => {
    // the ledger goes on into the months before
    expect(latestActivity().map((r) => r.id)).toEqual(['b', 'c', 'd']);
    expect(activityMonth('2026-12').map((r) => r.id)).toEqual(['b', 'c']);
    expect(tokensOf('x')[0]!.recent.map((r) => r.id)).toEqual(['b', 'c']);
  });
});
