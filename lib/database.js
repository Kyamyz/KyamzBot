import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DB_FILE = path.resolve(process.env.KYAMZ_DATABASE_PATH || fileURLToPath(new URL("../database/users.json", import.meta.url)));
const DEFAULT_DB = { owners: [], premium: [], users: {}, updatedAt: null };
let queue = Promise.resolve();

function normalizeTelegramId(id) {
  const value = String(id ?? "");
  const numeric = Number(value);
  if (!/^\\d+$/.test(value) || !Number.isSafeInteger(numeric) || numeric <= 0) {
    throw new Error("Telegram ID harus berupa bilangan bulat positif yang aman.");
  }
  return numeric;
}

async function ensureFile() {
  await fs.mkdir(path.dirname(DB_FILE), { recursive: true });
  try {
    const stat = await fs.lstat(DB_FILE);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      throw new Error("Lokasi database harus berupa file biasa, bukan symlink atau direktori.");
    }
    await fs.chmod(DB_FILE, 0o600);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    await fs.writeFile(DB_FILE, JSON.stringify(DEFAULT_DB, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  }
}

export async function readDB() {
  await ensureFile();
  const raw = await fs.readFile(DB_FILE, "utf8");
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("Database JSON rusak atau tidak valid. Pulihkan dari backup; file tidak di-reset otomatis.");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Format database tidak valid: root harus object JSON.");
  if (data.owners !== undefined && !Array.isArray(data.owners)) throw new Error("Format database tidak valid: owners harus array.");
  if (data.premium !== undefined && !Array.isArray(data.premium)) throw new Error("Format database tidak valid: premium harus array.");
  if (data.users !== undefined && (!data.users || typeof data.users !== "object" || Array.isArray(data.users))) throw new Error("Format database tidak valid: users harus object.");
  return { ...DEFAULT_DB, ...data };
}

function mutateDB(mutator) {
  const task = queue.then(async () => {
    const db = await readDB();
    const result = await mutator(db);
    db.updatedAt = new Date().toISOString();
    const temp = DB_FILE + ".tmp";
    await fs.writeFile(temp, JSON.stringify(db, null, 2) + "\n", { mode: 0o600 });
    await fs.chmod(temp, 0o600);
    await fs.rename(temp, DB_FILE);
    return result;
  });
  queue = task.catch(() => {});
  return task;
}

export async function touchUser(ctx) {
  if (!ctx.from) return;
  return mutateDB((db) => {
    const id = String(ctx.from.id);
    db.users[id] = {
      id: ctx.from.id,
      username: ctx.from.username || null,
      firstName: ctx.from.first_name || null,
      lastName: ctx.from.last_name || null,
      lastSeen: new Date().toISOString()
    };
  });
}

export async function isOwner(id, configuredOwners = []) {
  const db = await readDB();
  return configuredOwners.includes(Number(id)) || db.owners.map(String).includes(String(id));
}

export async function isPremium(id, configuredOwners = []) {
  if (await isOwner(id, configuredOwners)) return true;
  const db = await readDB();
  const entry = db.premium.find((item) => String(item.id) === String(id));
  return Boolean(entry && (!entry.expiresAt || Date.parse(entry.expiresAt) > Date.now()));
}

export async function addPremium(id, days = 30) {
  const numericId = normalizeTelegramId(id);
  if (!Number.isInteger(days) || days < 1 || days > 3650) {
    throw new Error("Durasi premium harus berupa 1-3650 hari.");
  }
  return mutateDB((db) => {
    const expiresAt = days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : null;
    db.premium = db.premium.filter((item) => String(item.id) !== String(numericId));
    db.premium.push({ id: numericId, expiresAt, addedAt: new Date().toISOString() });
    return expiresAt;
  });
}

export async function removePremium(id) {
  return mutateDB((db) => {
    const before = db.premium.length;
    db.premium = db.premium.filter((item) => String(item.id) !== String(id));
    return before !== db.premium.length;
  });
}

export async function addOwner(id) {
  const numericId = normalizeTelegramId(id);
  return mutateDB((db) => {
    if (!db.owners.map(String).includes(String(numericId))) db.owners.push(numericId);
  });
}

export async function removeOwner(id, configuredOwners = []) {
  const numericId = normalizeTelegramId(id);
  if (configuredOwners.includes(numericId)) return false;
  return mutateDB((db) => {
    const before = db.owners.length;
    db.owners = db.owners.filter((item) => String(item) !== String(numericId));
    return before !== db.owners.length;
  });
}

export async function listAccess() {
  const db = await readDB();
  return {
    owners: db.owners,
    premium: db.premium,
    users: Object.values(db.users).sort((a, b) => Date.parse(a.lastSeen || 0) - Date.parse(b.lastSeen || 0))
  };
}
