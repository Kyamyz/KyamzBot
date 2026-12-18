# KyamzzPanel

Telegram bot for the Kyamz Project, built with **Node.js (ES modules)**.

## Stack

- Node.js 20+
- Telegraf
- SSH2
- JSON database at `database/users.json`

## Current features

- `/start`, `/help`, `/me`, `/installpanel`, `/cancel`
- Wizard for VPS IP, domain, RAM, admin email, username and Panel v1/v2 choice
- Owner and Premium access control
- Persistent owner, premium, and user records in `database/users.json`
- Owner commands: `/addpremium ID days`, `/delpremium ID`, `/addowner ID`, `/delowner ID`, `/listaccess`
- SSH key authentication with strict SHA256 host fingerprint verification and private-key permission checks
- Private-chat-only install wizard and Owner administration commands to avoid exposing VPS details or access lists in groups
- VPS preflight: OS/version, architecture, RAM, free disk, systemd, virtualization, Docker, listening ports, domain-to-IP DNS match, service states, and existing Panel directory
- Preflight refuses unsupported OS/architecture, low RAM/disk, non-root SSH, and an existing Panel directory

## Important installer status

**This is not yet a full Pterodactyl installer.** The current remote action is still a **read-only preflight**. It checks SSH identity and private-key permissions, supported OS/version for the selected branch, architecture, RAM, free disk, systemd, virtualization, Docker, listening ports, domain-to-IP DNS resolution, service states, and whether a Panel directory already exists. It does not install Panel v1/v2, MariaDB, Redis, Nginx, SSL, Docker, Wings, nodes, allocations, or import Eggs. The bot reports this limitation instead of
pretending installation succeeded.

Pterodactyl 2.x is now documented as a stable release line by the upstream project. This repository's automated installer is still incomplete; do not treat the bot's v2 selection as proof that v2 provisioning is implemented. Do not use this project as a production installer until version-specific provisioning routines and end-to-end tests have been completed on disposable VPS instances.

## Installation

```bash
git clone https://github.com/Kyamyz/KyamzBot.git
cd KyamzBot
npm install
cp .env.example .env
nano .env
npm run check
npm test
npm start
```

Set `BOT_TOKEN` and at least one trusted Telegram numeric ID in `OWNER_IDS`.
Configure an SSH private key and the target VPS host fingerprint. Verify that
fingerprint through a trusted channel before adding it to `.env`.

Never commit `.env`, SSH private keys, or real credentials.

## Database

`database/users.json` has this structure:

```json
{
  "owners": [],
  "premium": [],
  "users": {},
  "updatedAt": null
}
```

The `OWNER_IDS` environment variable is the bootstrap owner list and cannot
be removed with `/delowner`. Additional owners and premium members are stored
in the JSON database. Back up this file securely. The bot restricts database file permissions to `0600`, rejects symbolic links and invalid JSON structures, and will not silently replace a corrupted database. For isolated testing, set `KYAMZ_DATABASE_PATH` to a temporary file path.

## Security

- Do not request or store VPS root passwords in Telegram.
- Telegram spoiler formatting is not encryption.
- Restrict bot access by keeping `OWNER_IDS` private.
- SSH connections reject hosts whose fingerprint does not match
  `SSH_HOST_FINGERPRINT`.
- SSH private-key paths must point directly to a regular file (symlinks are
  rejected), be no larger than 1 MiB, and have restrictive `0600`-style
  permissions.
- Use a fresh VPS for eventual automated provisioning.

## Roadmap

- Implement and test Panel v1 and v2 installation separately (both release lines require separate provisioning and compatibility tests)
- MariaDB, Redis, PHP, Composer, Nginx and TLS provisioning
- Docker and Wings installation/configuration
- Panel API workflow for node and allocation creation
- Automated import and compatibility checks for Kyamzz Node.js/Python Eggs
- End-to-end tests and service health checks

Run `npm test` to execute the isolated database integrity/concurrency test suite.

## Official references

- [Pterodactyl Panel v1 documentation](https://docs.pterodactyl.io/v1/panel/getting-started)
- [Pterodactyl Panel v2 documentation](https://docs.pterodactyl.io/v2/panel/getting-started)
- [Pterodactyl requirements](https://docs.pterodactyl.io/v2/panel/requirements)
- [Pterodactyl Wings installation](https://docs.pterodactyl.io/v2/wings/installing)
- [Pterodactyl Panel source](https://github.com/pterodactyl/panel)
