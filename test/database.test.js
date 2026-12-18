import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

test("database access, serialized writes, permissions and corruption handling", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "kyamz-db-test-"));
  const databasePath = path.join(directory, "users.json");
  process.env.KYAMZ_DATABASE_PATH = databasePath;

  try {
    const db = await import("../lib/database.js?test=" + Date.now());

    await db.addOwner("1001");
    await db.addPremium("2002", 2);
    await assert.rejects(db.addPremium("2003", 0), /Durasi premium harus/);
    await assert.rejects(db.addPremium("2003", 3651), /Durasi premium harus/);
    await assert.rejects(db.addOwner("1.5"), /Telegram ID harus/);
    assert.equal(await db.isOwner(1001), true);
    assert.equal(await db.isPremium(2002), true);
    assert.equal(await db.removeOwner(1001, [1001]), false);

    await Promise.all(
      Array.from({ length: 20 }, (_, index) => db.addOwner(String(3000 + index)))
    );
    await db.touchUser({
      from: { id: 9001, username: "tester", first_name: "Test", last_name: null }
    });

    const snapshot = await db.listAccess();
    assert.equal(snapshot.owners.length, 21);
    assert.equal(snapshot.premium.length, 1);
    assert.equal(snapshot.users.length, 1);
    assert.equal(snapshot.users[0].id, 9001);

    const stat = await fs.stat(databasePath);
    assert.equal(stat.mode & 0o777, 0o600);

    await fs.writeFile(databasePath, "{broken-json");
    await assert.rejects(
      db.readDB(),
      /Database JSON rusak atau tidak valid/
    );
  } finally {
    delete process.env.KYAMZ_DATABASE_PATH;
    await fs.rm(directory, { recursive: true, force: true });
  }
});
