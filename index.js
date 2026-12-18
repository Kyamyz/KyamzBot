import "dotenv/config";
import { isIP } from "node:net";
import { Telegraf, Markup } from "telegraf";
import config from "./config.js";
import {
  touchUser, isOwner, isPremium, addPremium, removePremium,
  addOwner, removeOwner, listAccess
} from "./lib/database.js";
import { runPreflight } from "./lib/installer.js";

if (!config.botToken) throw new Error("BOT_TOKEN belum diisi pada file .env");
const bot = new Telegraf(config.botToken);
const sessions = new Map();

const escapeHTML = (value = "") => String(value).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const isOwnerUser = (ctx) => isOwner(ctx.from?.id, config.ownerIds);
const mainMenu = Markup.inlineKeyboard([
  [Markup.button.callback("🚀 Install Panel", "install:start")],
  [Markup.button.callback("👤 Status Akun", "account:status")]
]);

async function ownerOnly(ctx, next) {
  if (ctx.chat?.type !== "private") return ctx.reply("🔒 Perintah Owner hanya bisa digunakan di chat pribadi bot.");
  if (!(await isOwnerUser(ctx))) return ctx.reply("⛔ Perintah ini khusus Owner.");
  return next();
}

bot.use(async (ctx, next) => {
  if (ctx.from) await touchUser(ctx);
  return next();
});

bot.start(async (ctx) => {
  const premium = await isPremium(ctx.from.id, config.ownerIds);
  await ctx.reply(
    "🚀 <b>KyamzzPanel</b>\nBot installer Pterodactyl berbasis Node.js.\n\n" +
    (premium ? "Status: <b>Premium/Owner aktif</b>" : "Status: <b>Free</b>") +
    "\nGunakan tombol di bawah atau /installpanel.",
    { parse_mode: "HTML", ...mainMenu }
  );
});

bot.command("help", (ctx) => ctx.reply(
  "<b>Perintah KyamzzPanel</b>\n/start - Menu utama\n/installpanel - Mulai wizard\n/cancel - Batalkan wizard\n/me - Status akun\n\n<b>Owner:</b> /addpremium ID hari, /delpremium ID, /addowner ID, /delowner ID, /listaccess, /listpremium, /listusers",
  { parse_mode: "HTML" }
));

bot.command("me", async (ctx) => {
  const owner = await isOwnerUser(ctx);
  const premium = await isPremium(ctx.from.id, config.ownerIds);
  ctx.reply("ID: <code>" + ctx.from.id + "</code>\nRole: <b>" + (owner ? "OWNER" : premium ? "PREMIUM" : "FREE") + "</b>", { parse_mode: "HTML" });
});

bot.command("addpremium", ownerOnly, async (ctx) => {
  const [, id, daysRaw = "30"] = ctx.message.text.trim().split(/\s+/);
  const days = Number(daysRaw);
  if (!/^\d+$/.test(id || "") || !Number.isInteger(days) || days < 1 || days > 3650) return ctx.reply("Format: /addpremium ID hari");
  const expiry = await addPremium(id, days);
  ctx.reply("✅ Premium diberikan ke " + id + " selama " + days + " hari.\nBerakhir: " + expiry);
});

bot.command("delpremium", ownerOnly, async (ctx) => {
  const id = ctx.message.text.trim().split(/\s+/)[1];
  if (!/^\d+$/.test(id || "")) return ctx.reply("Format: /delpremium ID");
  ctx.reply((await removePremium(id) ? "✅ Premium dihapus." : "ℹ️ ID tidak ditemukan di daftar premium."));
});

bot.command("addowner", ownerOnly, async (ctx) => {
  const id = ctx.message.text.trim().split(/\s+/)[1];
  if (!/^\d+$/.test(id || "")) return ctx.reply("Format: /addowner ID");
  await addOwner(id); ctx.reply("✅ Owner ditambahkan: " + id);
});

bot.command("delowner", ownerOnly, async (ctx) => {
  const id = ctx.message.text.trim().split(/\s+/)[1];
  if (!/^\d+$/.test(id || "")) return ctx.reply("Format: /delowner ID");
  ctx.reply(await removeOwner(id, config.ownerIds) ? "✅ Owner database dihapus." : "⛔ Tidak dapat menghapus owner dari OWNER_IDS atau ID tidak ditemukan.");
});

bot.command("listaccess", ownerOnly, async (ctx) => {
  const data = await listAccess();
  ctx.reply("<b>Access database</b>\nOwners DB: " + data.owners.length + "\nPremium: " + data.premium.length + "\nUsers: " + data.users.length, { parse_mode: "HTML" });
});

bot.command("listpremium", ownerOnly, async (ctx) => {
  const data = await listAccess();
  if (!data.premium.length) return ctx.reply("Belum ada member premium.");
  const lines = data.premium.map((item) => {
    const active = !item.expiresAt || Date.parse(item.expiresAt) > Date.now();
    return "• " + item.id + " — " + (active ? "aktif sampai " + (item.expiresAt || "permanen") : "expired");
  });
  return ctx.reply("<b>Daftar Premium</b>\n" + lines.join("\n"), { parse_mode: "HTML" });
});

bot.command("listusers", ownerOnly, async (ctx) => {
  const data = await listAccess();
  if (!data.users.length) return ctx.reply("Belum ada pengguna tercatat.");
  const lines = data.users.slice(-50).map((user) => "• " + user.id + " — " + escapeHTML(user.username ? "@" + user.username : user.firstName || "User"));
  return ctx.reply("<b>Pengguna (maks. 50 terbaru)</b>\n" + lines.join("\n"), { parse_mode: "HTML" });
});

async function beginInstall(ctx) {
  if (ctx.chat?.type !== "private") return ctx.reply("🔒 Jalankan /installpanel melalui chat pribadi bot agar data VPS tidak terlihat anggota grup.");
  if (!(await isPremium(ctx.from.id, config.ownerIds))) {
    return ctx.reply("🔒 Fitur install hanya untuk Owner/Premium. Hubungi owner bot.");
  }
  sessions.set(ctx.from.id, { step: "ip", data: {}, expiresAt: Date.now() + 15 * 60 * 1000 });
  return ctx.reply("Masukkan IP publik VPS:");
}

bot.command("installpanel", beginInstall);
bot.action("install:start", async (ctx) => { await ctx.answerCbQuery(); await beginInstall(ctx); });
bot.action("account:status", async (ctx) => {
  await ctx.answerCbQuery();
  const owner = await isOwnerUser(ctx);
  const premium = await isPremium(ctx.from.id, config.ownerIds);
  await ctx.reply("ID: <code>" + ctx.from.id + "</code>\nRole: <b>" + (owner ? "OWNER" : premium ? "PREMIUM" : "FREE") + "</b>", { parse_mode: "HTML" });
});

bot.command("cancel", async (ctx) => {
  sessions.delete(ctx.from.id);
  await ctx.reply("Sesi dibatalkan. Data sementara dibersihkan.");
});

bot.on("text", async (ctx, next) => {
  const state = sessions.get(ctx.from.id);
  if (!state) return next();
  if (ctx.chat?.type !== "private") return next();
  if (state.expiresAt <= Date.now()) {
    sessions.delete(ctx.from.id);
    return ctx.reply("⌛ Sesi install kedaluwarsa. Jalankan /installpanel lagi.");
  }
  const value = ctx.message.text.trim();
  if (value.startsWith("/")) return next();

  if (state.step === "ip") {
    if (!isIP(value)) return ctx.reply("IP tidak valid. Masukkan IPv4 atau IPv6 yang benar.");
    state.data.ip = value; state.step = "domain";
    return ctx.reply("Masukkan domain panel (contoh panel.example.com):");
  }
  if (state.step === "domain") {
    if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(value)) return ctx.reply("Domain tidak valid. Coba lagi.");
    state.data.domain = value.toLowerCase(); state.step = "ram";
    return ctx.reply("Masukkan RAM VPS dalam GB (contoh: 8):");
  }
  if (state.step === "ram") {
    if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 2048) return ctx.reply("RAM harus angka 1-2048 GB.");
    state.data.ram = Number(value); state.step = "email";
    return ctx.reply("Masukkan email admin panel:");
  }
  if (state.step === "email") {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return ctx.reply("Email tidak valid.");
    state.data.email = value; state.step = "username";
    return ctx.reply("Masukkan username admin (3-32 karakter, huruf/angka/underscore):");
  }
  if (state.step === "username") {
    if (!/^[a-z0-9_]{3,32}$/i.test(value)) return ctx.reply("Username tidak valid.");
    state.data.username = value; state.step = "version";
    return ctx.reply("Pilih versi Panel:\n\n[1] Panel v1 — versi 1.x.\n[2] Panel v2 — rilis stabil resmi Pterodactyl 2.x.", Markup.inlineKeyboard([
      [Markup.button.callback("Panel v1", "version:1")],
      [Markup.button.callback("Panel v2 (STABLE)", "version:2")]
    ]));
  }
  return ctx.reply("Gunakan tombol yang tersedia.");
});

bot.action(/^version:([12])$/, async (ctx) => {
  await ctx.answerCbQuery();
  if (ctx.chat?.type !== "private") return ctx.reply("🔒 Wizard hanya tersedia di chat pribadi.");
  if (!(await isPremium(ctx.from.id, config.ownerIds))) {
    sessions.delete(ctx.from.id);
    return ctx.reply("🔒 Akses Owner/Premium tidak lagi aktif.");
  }
  const state = sessions.get(ctx.from.id);
  if (!state || state.step !== "version" || state.expiresAt <= Date.now()) {
    sessions.delete(ctx.from.id);
    return ctx.reply("Sesi tidak ditemukan atau sudah kedaluwarsa. Jalankan /installpanel lagi.");
  }
  state.data.version = ctx.match[1];
  state.step = "confirm";
  const d = state.data;
  await ctx.editMessageText(
    "<b>Konfirmasi data VPS</b>\nIP: <code>" + escapeHTML(d.ip) + "</code>\nDomain: <code>" +
    escapeHTML(d.domain) + "</code>\nRAM: " + d.ram + " GB\nEmail: " + escapeHTML(d.email) +
    "\nUsername: " + escapeHTML(d.username) + "\nVersi: Panel v" + d.version +
    "\n\n" + (d.version === "2" ? "ℹ️ <b>Panel v2 rilis stabil resmi.</b> " : "") + "Tekan LANJUTKAN untuk pemeriksaan VPS. Tahap ini belum memasang paket apa pun.",
    { parse_mode: "HTML", ...Markup.inlineKeyboard([
      [Markup.button.callback("✏️ Batalkan & ulangi", "install:restart")],
      [Markup.button.callback("▶️ LANJUTKAN", "install:confirm")]
    ]) }
  );
});

bot.action("install:restart", async (ctx) => {
  await ctx.answerCbQuery();
  sessions.delete(ctx.from.id);
  await beginInstall(ctx);
});

bot.action("install:confirm", async (ctx) => {
  await ctx.answerCbQuery();
  if (ctx.chat?.type !== "private") return ctx.reply("🔒 Wizard hanya tersedia di chat pribadi.");
  if (!(await isPremium(ctx.from.id, config.ownerIds))) {
    sessions.delete(ctx.from.id);
    return ctx.reply("🔒 Akses Owner/Premium tidak lagi aktif.");
  }
  const state = sessions.get(ctx.from.id);
  if (!state || state.step !== "confirm" || state.expiresAt <= Date.now()) {
    sessions.delete(ctx.from.id);
    return ctx.reply("Sesi tidak ditemukan atau sudah kedaluwarsa. Jalankan /installpanel lagi.");
  }
  state.step = "running";
  await ctx.editMessageText("⏳ Memeriksa SSH, fingerprint, OS, RAM, disk, dan arsitektur VPS...");
  try {
    const result = await runPreflight({
      ...state.data,
      onProgress: async (message) => {
        try { await ctx.editMessageText("🔧 " + escapeHTML(message)); } catch {}
      }
    });
    const r = result.report;
    await ctx.reply(
      "✅ <b>Preflight VPS berhasil.</b>\n" +
      "Panel: v" + result.version + (result.version === "2" ? " (STABLE)" : "") +
      "\nOS: " + escapeHTML(r.OS_ID + " " + r.OS_VERSION) +
      "\nArsitektur: " + escapeHTML(r.ARCH) +
      "\nRAM: " + escapeHTML(r.RAM_MB) + " MB" +
      "\nDisk kosong (/): " + (Number(r.DISK_KB) / 1048576).toFixed(1) + " GB" +
      "\nVirtualisasi: " + escapeHTML(r.VIRT || "unknown") +
      "\nDocker: " + escapeHTML(r.DOCKER || "unknown") +
      "\nPort listen: " + escapeHTML(r.LISTENING_PORTS || "unknown") +
      "\n\n<b>Catatan:</b> Belum ada instalasi atau perubahan sistem. Provisioning Panel, MariaDB, Redis, Nginx, SSL, Docker, Wings, node/allocation, dan Egg belum selesai.",
      { parse_mode: "HTML" }
    );
  } catch (error) {
    await ctx.reply("❌ Preflight gagal: " + escapeHTML(error.message), { parse_mode: "HTML" });
  } finally {
    sessions.delete(ctx.from.id);
  }
});

bot.catch((error, ctx) => {
  console.error("Bot error:", error);
  ctx.reply("Terjadi kesalahan internal. Periksa log server.").catch(() => {});
});

const shutdown = (signal) => {
  console.log("Received", signal, "- stopping bot...");
  bot.stop(signal);
  process.exit(0);
};
process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));

await bot.launch();
console.log("KyamzzPanel Telegram bot is running.");
