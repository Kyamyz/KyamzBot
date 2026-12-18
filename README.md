# KyamzzPanel

Telegram-based Pterodactyl installation controller for Kyamz Project.

> **Status: early development / safe scaffold.** The Telegram wizard and SSH-key
> transport are implemented. The remote installer currently performs preflight
> checks only and intentionally stops before modifying the VPS. Panel/Wings
> provisioning, node/allocation creation, and Egg import are **not yet implemented**.
> Do not use this build to provision production servers.

## Implemented in this commit

- `/start`, `/help`, `/installpanel`, and `/cancel`
- Collects VPS IP, domain, RAM, admin email, username, password
- Inline choice for Panel v1 or v2, plus summary and final confirmation
- Telegram user allowlist through `ADMIN_IDS`
- SSH public-key authentication with strict host-key verification
- Best-effort deletion of the password input message
- Ubuntu 22.04/24.04 preflight; no destructive changes yet

## Setup

Requires Python 3.10+, a Telegram bot token, an SSH key, and a known_hosts
entry whose fingerprint has been independently verified.

```bash
git clone https://github.com/Kyamyz/KyamzBot.git
cd KyamzBot
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Set `BOT_TOKEN`, comma-separated numeric `ADMIN_IDS`, and `SSH_KEY_PATH` in
`.env`. Keep the private key outside this repository. Never commit `.env`
or private keys. Populate the configured known_hosts file after verifying the
server fingerprint through a trusted channel.

Run with `python bot.py`.

## Security notes

- Do not send the VPS root password to Telegram.
- Telegram spoiler formatting is not encryption. The panel password is
  temporarily held in bot memory and sent in Telegram; use a private chat and
  rotate it if exposed.
- Use a fresh VPS for future provisioning. Installation may alter Nginx,
  database, firewall, Docker, and system services.
- Never expose arbitrary shell-command execution through Telegram.

## Version status

The v1/v2 buttons record the requested version and pass it to the preflight
script. They do **not** mean either version can be installed by this build.
Implement and test each version against its official documentation before
enabling provisioning.

## Roadmap

- Version-specific Panel v1/v2 installation routines
- MariaDB, Redis, PHP, Composer, Nginx, and TLS setup
- Docker and Wings installation/configuration
- Panel API workflow for node/allocation creation
- Automated import and compatibility validation for Kyamzz Node.js/Python Eggs
- End-to-end tests on disposable Ubuntu VMs

## Official documentation

- https://github.com/pterodactyl/panel
- https://docs.pterodactyl.io/
