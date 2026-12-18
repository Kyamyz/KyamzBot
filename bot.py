#!/usr/bin/env python3
"""KyamzzPanel Telegram installer controller.

This bot deliberately uses SSH keys and strict host-key verification.
It never accepts a VPS root password in Telegram.
"""
from __future__ import annotations

import asyncio
import html
import logging
import os
import re
import shlex
import tempfile
from dataclasses import dataclass
from pathlib import Path

import paramiko
from dotenv import load_dotenv
from telegram import InlineKeyboardButton, InlineKeyboardMarkup, Update
from telegram.constants import ParseMode
from telegram.ext import (
    Application, CallbackQueryHandler, CommandHandler, ContextTypes,
    ConversationHandler, MessageHandler, filters,
)

load_dotenv()
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("kyamzzpanel")

TOKEN = os.getenv("BOT_TOKEN", "").strip()
ADMIN_IDS = {int(x.strip()) for x in os.getenv("ADMIN_IDS", "").split(",") if x.strip().isdigit()}
SSH_KEY_PATH = os.getenv("SSH_KEY_PATH", "").strip()
SSH_USERNAME = os.getenv("SSH_USERNAME", "root").strip()
SSH_PORT = int(os.getenv("SSH_PORT", "22"))
SSH_TIMEOUT = int(os.getenv("SSH_CONNECT_TIMEOUT", "15"))
KNOWN_HOSTS = os.getenv("SSH_KNOWN_HOSTS", "").strip()

IP, DOMAIN, RAM, EMAIL, USERNAME, PASSWORD, VERSION, REVIEW, RUNNING = range(9)
FIELDS = ("ip", "domain", "ram", "email", "username", "password")

@dataclass
class InstallRequest:
    ip: str = ""
    domain: str = ""
    ram: str = ""
    email: str = ""
    username: str = ""
    password: str = ""
    version: str = ""

def allowed(update: Update) -> bool:
    return bool(update.effective_user and update.effective_user.id in ADMIN_IDS)

def keyboard(rows):
    return InlineKeyboardMarkup(rows)

async def deny(update: Update):
    if update.effective_message:
        await update.effective_message.reply_text("⛔ Kamu tidak diizinkan menggunakan bot ini.")

async def start(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not allowed(update):
        return await deny(update)
    await update.message.reply_text(
        "🚀 <b>KyamzzPanel</b>\nInstaller Pterodactyl melalui SSH.\n\n"
        "Gunakan /installpanel untuk memulai atau /cancel untuk membatalkan.",
        parse_mode=ParseMode.HTML,
    )

async def begin(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not allowed(update):
        await deny(update); return ConversationHandler.END
    context.user_data["req"] = InstallRequest()
    await update.message.reply_text("Masukkan IP publik VPS (contoh: 203.0.113.10).")
    return IP

async def get_ip(update, context):
    value = update.message.text.strip()
    import ipaddress
    try: ipaddress.ip_address(value)
    except ValueError:
        await update.message.reply_text("IP tidak valid. Masukkan IPv4/IPv6 yang benar."); return IP
    context.user_data["req"].ip = value
    await update.message.reply_text("Masukkan domain panel (contoh: panel.example.com). DNS A/AAAA harus mengarah ke VPS.")
    return DOMAIN

async def get_domain(update, context):
    value = update.message.text.strip().lower()
    if len(value) > 253 or not re.fullmatch(r"(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}", value):
        await update.message.reply_text("Domain tidak valid. Contoh: panel.example.com"); return DOMAIN
    context.user_data["req"].domain = value
    await update.message.reply_text("Masukkan RAM VPS dalam GB (angka, misalnya 8). Ini hanya dicatat untuk konfigurasi node.")
    return RAM

async def get_ram(update, context):
    value = update.message.text.strip()
    if not value.isdigit() or not 1 <= int(value) <= 2048:
        await update.message.reply_text("Masukkan angka RAM antara 1 sampai 2048 GB."); return RAM
    context.user_data["req"].ram = value
    await update.message.reply_text("Masukkan email admin panel.")
    return EMAIL

async def get_email(update, context):
    value = update.message.text.strip()
    if len(value) > 254 or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value):
        await update.message.reply_text("Email tidak valid."); return EMAIL
    context.user_data["req"].email = value
    await update.message.reply_text("Masukkan username admin panel (3-32 karakter, huruf/angka/underscore).")
    return USERNAME

async def get_username(update, context):
    value = update.message.text.strip()
    if not re.fullmatch(r"[A-Za-z0-9_]{3,32}", value):
        await update.message.reply_text("Username harus 3-32 karakter: huruf, angka, underscore."); return USERNAME
    context.user_data["req"].username = value
    await update.message.reply_text("Masukkan password admin panel (minimal 12 karakter). Pesan ini akan dihapus sebisa mungkin.")
    return PASSWORD

async def get_password(update, context):
    value = update.message.text.strip()
    try: await update.message.delete()
    except Exception: pass
    if len(value) < 12 or len(value) > 128:
        await update.effective_chat.send_message("Password harus 12-128 karakter. Kirim ulang password.")
        return PASSWORD
    context.user_data["req"].password = value
    await update.effective_chat.send_message(
        "Pilih versi Pterodactyl Panel:",
        reply_markup=keyboard([
            [InlineKeyboardButton("Panel v1", callback_data="ver:1")],
            [InlineKeyboardButton("Panel v2", callback_data="ver:2")],
        ]),
    )
    return VERSION

async def choose_version(update, context):
    q = update.callback_query; await q.answer()
    version = q.data.split(":", 1)[1]
    req = context.user_data["req"]; req.version = version
    note = ("Versi v1 dipilih." if version == "1" else
            "Versi v2 dipilih. Pastikan rilis dan dokumentasi v2 yang dipakai kompatibel dengan sistem operasi VPS.")
    await q.edit_message_text(
        f"📋 <b>Konfirmasi instalasi</b>\n\n"
        f"IP: <code>{html.escape(req.ip)}</code>\n"
        f"Domain: <code>{html.escape(req.domain)}</code>\n"
        f"RAM: {req.ram} GB\nEmail: {html.escape(req.email)}\n"
        f"Username: {html.escape(req.username)}\nPassword: <tg-spoiler>tersimpan sementara</tg-spoiler>\n"
        f"Versi: Panel v{version}\n\n{note}\n\n"
        "Pastikan VPS baru/khusus, DNS benar, port 22/80/443 terbuka, dan SSH key sudah dipasang.",
        parse_mode=ParseMode.HTML,
        reply_markup=keyboard([
            [InlineKeyboardButton("✏️ Edit data", callback_data="edit")],
            [InlineKeyboardButton("▶️ LANJUTKAN", callback_data="review")],
        ]),
    )
    return REVIEW

async def review(update, context):
    q = update.callback_query; await q.answer()
    await q.edit_message_text(
        "⚠️ <b>Persetujuan terakhir</b>\nInstaller akan mengubah konfigurasi server dan memasang layanan panel. "
        "Jangan jalankan pada VPS yang berisi aplikasi penting. Password admin akan dikirim melalui chat setelah instalasi; "
        "Telegram bukan kanal rahasia.",
        parse_mode=ParseMode.HTML,
        reply_markup=keyboard([[InlineKeyboardButton("✅ YA, MULAI INSTALASI", callback_data="confirm")],
                               [InlineKeyboardButton("Batal", callback_data="abort")]]),
    )
    return RUNNING

async def edit_menu(update, context):
    q = update.callback_query; await q.answer()
    await q.edit_message_text("Untuk mengubah data, batalkan sesi ini lalu jalankan /installpanel kembali.")
    context.user_data.clear()
    return ConversationHandler.END

async def abort(update, context):
    q = update.callback_query; await q.answer()
    await q.edit_message_text("Instalasi dibatalkan. Data sementara dibersihkan.")
    context.user_data.clear()
    return ConversationHandler.END

def ssh_install(req: InstallRequest, progress):
    if not SSH_KEY_PATH or not Path(SSH_KEY_PATH).is_file():
        raise RuntimeError("SSH_KEY_PATH belum disetel atau file private key tidak ditemukan.")
    client = paramiko.SSHClient()
    if KNOWN_HOSTS and Path(KNOWN_HOSTS).is_file():
        client.load_host_keys(KNOWN_HOSTS)
    else:
        client.load_system_host_keys()
    client.set_missing_host_key_policy(paramiko.RejectPolicy())
    key = paramiko.Ed25519Key.from_private_key_file(SSH_KEY_PATH)
    client.connect(req.ip, port=SSH_PORT, username=SSH_USERNAME, pkey=key,
                   timeout=SSH_TIMEOUT, banner_timeout=SSH_TIMEOUT, auth_timeout=SSH_TIMEOUT)
    try:
        progress("SSH tersambung dan host key tervalidasi.")
        # The remote script is intentionally a separate, versioned component.
        local_script = Path(__file__).parent / "installer" / "install_panel.sh"
        if not local_script.is_file():
            raise RuntimeError("installer/install_panel.sh tidak ditemukan di repository.")
        sftp = client.open_sftp()
        remote = "/root/.kyamzzpanel-install.sh"
        sftp.put(str(local_script), remote)
        sftp.chmod(remote, 0o700)
        sftp.close()
        payload = " ".join(shlex.quote(x) for x in [
            req.version, req.domain, req.email, req.username, req.password, req.ram
        ])
        cmd = f"bash {shlex.quote(remote)} {payload}"
        stdin, stdout, stderr = client.exec_command(cmd, get_pty=False, timeout=None)
        for line in iter(stdout.readline, ""):
            line = line.rstrip()
            if line.startswith("STEP:"):
                progress(line[5:].strip())
        code = stdout.channel.recv_exit_status()
        err = stderr.read().decode("utf-8", "replace")[-3000:]
        client.exec_command(f"rm -f {shlex.quote(remote)}")
        if code != 0:
            raise RuntimeError(err or f"Installer berhenti dengan exit code {code}.")
        return "Installer selesai. Periksa URL dan status layanan pada output server."
    finally:
        client.close()

async def confirm(update, context):
    q = update.callback_query; await q.answer()
    req = context.user_data.get("req")
    if not req:
        await q.edit_message_text("Sesi tidak ditemukan. Jalankan /installpanel lagi.")
        return ConversationHandler.END
    await q.edit_message_text("⏳ Menghubungkan ke VPS…")
    async def progress(msg):
        try: await q.message.reply_text("🔧 " + html.escape(msg), parse_mode=ParseMode.HTML)
        except Exception: pass
    loop = asyncio.get_running_loop()
    def report(msg):
        asyncio.run_coroutine_threadsafe(progress(msg), loop)
    try:
        result = await asyncio.to_thread(ssh_install, req, report)
        await q.message.reply_text("✅ " + html.escape(result), parse_mode=ParseMode.HTML)
    except Exception as exc:
        log.exception("Installation failed")
        await q.message.reply_text("❌ Instalasi gagal: " + html.escape(str(exc)), parse_mode=ParseMode.HTML)
    finally:
        req.password = ""
        context.user_data.clear()
    return ConversationHandler.END

async def cancel(update, context):
    context.user_data.clear()
    await update.effective_message.reply_text("Sesi dibatalkan; data sementara dibersihkan.")
    return ConversationHandler.END

def main():
    if not TOKEN: raise SystemExit("BOT_TOKEN belum diisi.")
    if not ADMIN_IDS: raise SystemExit("ADMIN_IDS wajib diisi agar bot tidak terbuka untuk publik.")
    app = Application.builder().token(TOKEN).build()
    conv = ConversationHandler(
        entry_points=[CommandHandler("installpanel", begin)],
        states={
            IP:[MessageHandler(filters.TEXT & ~filters.COMMAND, get_ip)],
            DOMAIN:[MessageHandler(filters.TEXT & ~filters.COMMAND, get_domain)],
            RAM:[MessageHandler(filters.TEXT & ~filters.COMMAND, get_ram)],
            EMAIL:[MessageHandler(filters.TEXT & ~filters.COMMAND, get_email)],
            USERNAME:[MessageHandler(filters.TEXT & ~filters.COMMAND, get_username)],
            PASSWORD:[MessageHandler(filters.TEXT & ~filters.COMMAND, get_password)],
            VERSION:[CallbackQueryHandler(choose_version, pattern=r"^ver:[12]$")],
            REVIEW:[CallbackQueryHandler(edit_menu, pattern=r"^edit$"), CallbackQueryHandler(review, pattern=r"^review$")],
            RUNNING:[CallbackQueryHandler(confirm, pattern=r"^confirm$"), CallbackQueryHandler(abort, pattern=r"^abort$")],
        },
        fallbacks=[CommandHandler("cancel", cancel)],
        allow_reentry=True,
    )
    app.add_handler(CommandHandler("start", start))
    app.add_handler(CommandHandler("help", start))
    app.add_handler(CommandHandler("cancel", cancel))
    app.add_handler(conv)
    log.info("KyamzzPanel bot started")
    app.run_polling(allowed_updates=Update.ALL_TYPES)

if __name__ == "__main__":
    main()
