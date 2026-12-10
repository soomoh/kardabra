/**
 * Backup and restore over a real (fake-indexeddb) database: the round trip
 * is exact, saved PDF passwords travel inside the encryption and are sealed
 * again on the device that restores them, a refused or failed restore leaves the data alone,
 * and the device's one passphrase is made once and reused.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { IDBPDatabase } from 'idb';
import {
  eraseAllData,
  getAllPdfPasswords,
  getStoredData,
  openKardabraDb,
  putPdfPassword,
  replaceStoredData,
} from '../../src/db/db';
import type { KardabraSchema } from '../../src/db/schema';
import {
  MAX_BACKUP_BYTES,
  backupFileName,
  loadPassphrase,
  makeBackup,
  rememberFirstPassphrase,
  readBackupFile,
  rememberPassphrase,
  restoreBackup,
  UnrestorableBackup,
} from '../../src/backup/backup';
import { MIN_ITERATIONS, openBackup } from '../../src/backup/envelope';
import {
  forgetSavedPasswords,
  loadSavedPasswords,
  sealRestoredPasswords,
} from '../../src/import/savedPasswords';
import { sampleData } from './sample';

const PASS = 'acid acorn acre acts afar'; // pragma: allowlist secret
const NOW = new Date('2026-10-30T08:00:00.000Z');
/** Real backups use 600k rounds; the floor keeps the suite fast. */
const FAST = MIN_ITERATIONS;

let db: IDBPDatabase<KardabraSchema>;
beforeEach(async () => {
  db = await openKardabraDb();
});
afterEach(async () => {
  db.close();
  await new Promise<void>((resolve) => {
    indexedDB.deleteDatabase('kardabra').onsuccess = () => resolve();
  });
});

const fileOf = (text: string) => new Blob([text], { type: 'application/json' });
/** Save a real (sealed) password for a card, as an import would. */
async function saveFor(
  db: IDBPDatabase<KardabraSchema>,
  cardId: string,
  text: string,
) {
  const [record] = await sealRestoredPasswords(db, [
    { cardId, password: text },
  ]);
  await putPdfPassword(db, record);
}
const password = (cardId: string) => ({
  cardId,
  iv: new Uint8Array(12),
  data: new ArrayBuffer(20),
});
const sorted = (data: Awaited<ReturnType<typeof getStoredData>>) => ({
  cards: [...data.cards].sort((a, b) => a.id.localeCompare(b.id)),
  statements: [...data.statements].sort((a, b) => a.id.localeCompare(b.id)),
  transactions: [...data.transactions].sort((a, b) => a.id.localeCompare(b.id)),
  cycles: [...data.cycles].sort((a, b) => a.cardId.localeCompare(b.cardId)),
  merchantNames: data.merchantNames,
});

describe('backup → restore', () => {
  it('brings back exactly what was stored, on a fresh device', async () => {
    await replaceStoredData(db, sampleData());
    const text = await makeBackup(db, PASS, NOW, FAST);

    // "Another device": an empty database.
    await replaceStoredData(db, {
      cards: [],
      statements: [],
      transactions: [],
      cycles: [],
      merchantNames: [],
    });
    const opened = await readBackupFile(fileOf(text), PASS);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.data.createdAt).toBe(NOW.toISOString());
    await restoreBackup(db, opened.data, PASS);
    expect(sorted(await getStoredData(db))).toEqual(sorted(sampleData()));
  });

  it('colours the cards of a backup made before cards had colours', async () => {
    const old = sampleData();
    for (const card of old.cards) delete card.colour;
    await replaceStoredData(db, old);
    const cards = (await getStoredData(db)).cards;
    // Oldest first: card-a was made a day before card-b.
    expect(cards.map((c) => [c.id, c.colour]).sort()).toEqual([
      ['card-a', 0],
      ['card-b', 1],
    ]);
  });

  it('carries saved PDF passwords, sealed again on the new device; never keys or settings', async () => {
    await replaceStoredData(db, sampleData());
    await saveFor(db, 'card-a', 'JANE2010'); // pragma: allowlist secret
    await rememberPassphrase(db, PASS);
    const text = await makeBackup(db, PASS, NOW, FAST);
    const opened = await openBackup(text, PASS);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const inside = JSON.parse(new TextDecoder().decode(opened.plaintext));
    expect(Object.keys(inside).sort()).toEqual(
      [
        'createdAt',
        'cards',
        'cycles',
        'statements',
        'transactions',
        'merchantNames',
        'pdfPasswords',
      ].sort(),
    );
    expect(inside.pdfPasswords).toEqual([
      { cardId: 'card-a', password: 'JANE2010' }, // pragma: allowlist secret
    ]);
    const raw = new TextDecoder().decode(opened.plaintext);
    expect(raw).not.toContain(PASS);
    expect(raw).not.toMatch(/backupPassphrase|"keys"/);
    // Outside the encryption, the password is nowhere in the file.
    expect(text).not.toContain('JANE2010');

    // A new device: nothing stored, no key.
    await eraseAllData(db);
    const read = await readBackupFile(fileOf(text), PASS);
    if (!read.ok) throw new Error('backup did not open');
    await restoreBackup(db, read.data, PASS);
    expect(await loadSavedPasswords(db)).toEqual(['JANE2010']);
    // Stored sealed, as on import: never as plain text.
    const [record] = await getAllPdfPasswords(db);
    expect(Object.keys(record).sort()).toEqual(['cardId', 'data', 'iv']);
  });

  it('replaces the saved passwords with the backup’s', async () => {
    await replaceStoredData(db, sampleData());
    await saveFor(db, 'card-b', 'FROMBACKUP'); // pragma: allowlist secret
    const backup = await makeBackup(db, PASS, NOW, FAST);
    // Since then the device saved others, for card-a and a local card.
    await forgetSavedPasswords(db);
    await saveFor(db, 'card-a', 'LOCAL1'); // pragma: allowlist secret
    const opened = await readBackupFile(fileOf(backup), PASS);
    if (!opened.ok) throw new Error('backup did not open');
    await restoreBackup(db, opened.data, PASS);
    const saved = (await getAllPdfPasswords(db)).map((p) => p.cardId);
    expect(saved).toEqual(['card-b']);
    expect(await loadSavedPasswords(db)).toEqual(['FROMBACKUP']);
  });

  it('an older backup (no passwords in it) keeps saved passwords of the cards it brings', async () => {
    const backup = await (async () => {
      await replaceStoredData(db, sampleData());
      return makeBackup(db, PASS, NOW, FAST);
    })();
    // The device now has a different card, with a saved password, and
    // card-a's saved password.
    await replaceStoredData(db, {
      cards: [
        {
          id: 'card-local',
          last4: '9999',
          nickname: 'Local only',
          createdAt: '2026-10-01T00:00:00.000Z',
        },
      ],
      statements: [],
      transactions: [],
      cycles: [],
      merchantNames: [],
    });
    await putPdfPassword(db, password('card-local'));
    await putPdfPassword(db, password('card-a'));

    const opened = await readBackupFile(fileOf(backup), PASS);
    if (!opened.ok) throw new Error('backup did not open');
    const older = { ...opened.data };
    delete older.pdfPasswords;
    await restoreBackup(db, older, PASS);

    const cards = (await getStoredData(db)).cards.map((c) => c.id).sort();
    expect(cards).toEqual(['card-a', 'card-b']);
    const saved = (await getAllPdfPasswords(db)).map((p) => p.cardId);
    expect(saved).toEqual(['card-a']);
  });

  it('a refused file changes nothing', async () => {
    await replaceStoredData(db, sampleData());
    const before = sorted(await getStoredData(db));
    const backup = await makeBackup(db, PASS, NOW, FAST);
    expect(
      await readBackupFile(fileOf(backup), 'acid acorn acre acts afro'),
    ).toEqual({ ok: false, problem: 'wrong-passphrase' });
    expect(await readBackupFile(fileOf('not a backup'), PASS)).toEqual({
      ok: false,
      problem: 'not-a-backup',
    });
    expect(sorted(await getStoredData(db))).toEqual(before);
  });

  it('a write that fails halfway leaves the old data whole', async () => {
    await replaceStoredData(db, sampleData());
    const before = sorted(await getStoredData(db));
    const broken = sampleData();
    // Bypasses the parser: two statements for one (card, period) break the
    // unique index mid-transaction.
    broken.statements[1].cardId = 'card-a';
    await expect(replaceStoredData(db, broken)).rejects.toThrow();
    expect(sorted(await getStoredData(db))).toEqual(before);
  });

  it('restores a bill whose refunds outweigh its spend', async () => {
    const data = sampleData();
    data.cycles[1].spend = -250; // netSpend: a refund-only month
    await replaceStoredData(db, data);
    const opened = await readBackupFile(
      fileOf(await makeBackup(db, PASS, NOW, FAST)),
      PASS,
    );
    expect(opened.ok).toBe(true);
  });

  it('refuses to make a backup that would not restore', async () => {
    const data = sampleData();
    data.transactions[0].amount = Infinity;
    await replaceStoredData(db, data);
    await expect(makeBackup(db, PASS, NOW, FAST)).rejects.toThrow(
      new UnrestorableBackup('Transaction 1 has an amount that isn’t a number'),
    );
  });

  it('refuses an oversized file before reading it', async () => {
    const huge = {
      size: MAX_BACKUP_BYTES + 1,
      text: () => {
        throw new Error('read');
      },
    } as unknown as Blob;
    expect(await readBackupFile(huge, PASS)).toEqual({
      ok: false,
      problem: 'too-big',
    });
  });

  it('a damaged payload names its first problem', async () => {
    const { sealBackup } = await import('../../src/backup/envelope');
    const payload = { createdAt: NOW.toISOString(), ...sampleData() };
    (payload.transactions[0] as { amount: unknown }).amount = '12';
    const text = await sealBackup(
      new TextEncoder().encode(JSON.stringify(payload)),
      PASS,
      FAST,
    );
    expect(await readBackupFile(fileOf(text), PASS)).toEqual({
      ok: false,
      problem: 'damaged',
      detail: 'Transaction 1 has an amount that isn’t a number',
    });
  });
});

describe('the device passphrase', () => {
  it('keeps the first one offered, and only that one', async () => {
    expect(await loadPassphrase(db)).toBeNull();
    expect(await rememberFirstPassphrase(db, PASS)).toBe(PASS);
    // A second tab offering another one gets the stored one back.
    expect(
      await rememberFirstPassphrase(db, 'brisk camel dense eagle fable'),
    ).toBe(PASS);
    expect(await loadPassphrase(db)).toBe(PASS);
  });

  it('replaces a stored one that no longer opens (its key erased)', async () => {
    await rememberFirstPassphrase(db, 'brisk camel dense eagle fable');
    await db.delete('keys', 'backup-passphrase');
    expect(await rememberFirstPassphrase(db, PASS)).toBe(PASS);
    expect(await loadPassphrase(db)).toBe(PASS);
  });

  it('is stored sealed, never as plain text', async () => {
    await rememberFirstPassphrase(db, PASS);
    const stored = await db.getAll('settings');
    expect(JSON.stringify(stored)).not.toContain('acorn');
    expect(stored.some((s) => s.value === PASS)).toBe(false);
  });

  it('after a change, old files open only with the old one', async () => {
    await replaceStoredData(db, sampleData());
    const old = await rememberFirstPassphrase(db, PASS);
    const oldFile = await makeBackup(db, old, NOW, FAST);
    await rememberPassphrase(db, 'brisk camel dense eagle fable');
    const next = await loadPassphrase(db);
    expect(next).toBe('brisk camel dense eagle fable');
    expect((await readBackupFile(fileOf(oldFile), next!)).ok).toBe(false);
    expect((await readBackupFile(fileOf(oldFile), old)).ok).toBe(true);
  });

  it('a device with no passphrase keeps the one that opened the file', async () => {
    await replaceStoredData(db, sampleData());
    const text = await makeBackup(db, PASS, NOW, FAST);
    const opened = await readBackupFile(fileOf(text), PASS);
    if (!opened.ok) throw new Error('backup did not open');
    await restoreBackup(db, opened.data, '  Acid acorn acre acts afar');
    expect(await loadPassphrase(db)).toBe(PASS);
  });

  it('a device with its own passphrase keeps it (an old or someone else’s file can’t replace it)', async () => {
    await replaceStoredData(db, sampleData());
    const text = await makeBackup(db, PASS, NOW, FAST);
    await rememberPassphrase(db, 'brisk camel dense eagle fable');
    const opened = await readBackupFile(fileOf(text), PASS);
    if (!opened.ok) throw new Error('backup did not open');
    await restoreBackup(db, opened.data, PASS);
    expect(await loadPassphrase(db)).toBe('brisk camel dense eagle fable');
  });

  it('survives "Forget saved passwords"', async () => {
    await rememberFirstPassphrase(db, PASS);
    await forgetSavedPasswords(db);
    expect(await loadPassphrase(db)).toBe(PASS);
  });
});

it('backupFileName uses the local calendar day', () => {
  expect(backupFileName(new Date(2026, 9, 3, 23, 30))).toBe(
    'kardabra-backup-2026-10-03.json',
  );
});
