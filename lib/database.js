import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DB_FILE = fileURLToPath(new URL("../database/users.json", import.meta.url));
const DEFAULT_DB = { owners: [], premium: [], users: {}, updatedAt: null };

let queue = Promise.resolve();

async function ensureFile() {
  await fs.mkdir(path.dirname(DB_FILE), { recursive: true });
  try {
    await fs.access(DB_FILE);
  } catch {
    await fs.writeFile(DB_FILE, JSON.stringify(DEFAULT_DB, null, 2) + "\n", { mode: 0o600 });
  }
}

export async function readDB() {
  await ensureFile();
  const raw = await fs.readFile(DB_FILE, "utf8");
  const data = JSON.parse(raw);
  return {
    ...DEFAULT_DB,
    ...data,
    owners: Array.isArray(data.owners) ? data.owners : [],
    premium: Array.isArray(data.premium) ? data.premium : [],
    users: data.users && typeof data.users === "object" ? data.users : {}
  };
}

export function writeDB(data) {
  const task = queue.then(async () => {
    await ensureFile();
    const temp = DB_FILE + ".tmp";
    data.updatedAt = new Date().toISOString();
    await fs.writeFile(temp, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
    await fs.rename(temp, DB_FILE);
  });
  queue = task.catch(() => {});
  return task;
}

export async function touchUser(ctx) {
  if (!ctx.from) return;
  const db = await readDB();
  const id = String(ctx.from.id);
  db.users[id] = {
    id: ctx.from.id,
    username: ctx.from.username || null,
    firstName: ctx.from.first_name || null,
    lastName: ctx.from.last_name || null,
    lastSeen: new Date().toISOString()
  };
  await writeDB(db);
}

export async function isOwner(id, configuredOwners = []) {
  const db = await readDB();
  const key = String(id);
  return configuredOwners.includes(Number(id)) || db.owners.map(String).includes(key);
}

export async function isPremium(id, configuredOwners = []) {
  if (await isOwner(id, configuredOwners)) return true;
  const db = await readDB();
  const entry = db.premium.find((item) => String(item.id) === String(id));
  return Boolean(entry && (!entry.expiresAt || Date.parse(entry.expiresAt) > Date.now()));
}

export async function addPremium(id, days = 30) {
  const db = await readDB();
  const expiresAt = days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : null;
  db.premium = db.premium.filter((item) => String(item.id) !== String(id));
  db.premium.push({ id: Number(id), expiresAt, addedAt: new Date().toISOString() });
  await writeDB(db);
  return expiresAt;
}

export async function removePremium(id) {
  const db = await readDB();
  const before = db.premium.length;
  db.premium = db.premium.filter((item) => String(item.id) !== String(id));
  await writeDB(db);
  return before !== db.premium.length;
}

export async function addOwner(id) {
  const db = await readDB();
  if (!db.owners.map(String).includes(String(id))) db.owners.push(Number(id));
  await writeDB(db);
}

export async function removeOwner(id, configuredOwners = []) {
  if (configuredOwners.includes(Number(id))) return false;
  const db = await readDB();
  const before = db.owners.length;
  db.owners = db.owners.filter((item) => String(item) !== String(id));
  await writeDB(db);
  return before !== db.owners.length;
}

export async function listAccess() {
  const db = await readDB();
  return { owners: db.owners, premium: db.premium, users: Object.values(db.users).sort((a, b) => Date.parse(a.lastSeen || 0) - Date.parse(b.lastSeen || 0)) };
}
