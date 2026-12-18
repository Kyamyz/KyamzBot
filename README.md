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
- SSH key authentication with explicit SHA256 host fingerprint verification
- Ubuntu 22.04/24.04 SSH preflight

## Important installer status

**This is not yet a full Pterodactyl installer.** The current remote action only
checks SSH connectivity, OS version, disk and memory information. It does not
install Panel v1/v2, MariaDB, Redis, Nginx, SSL, Docker, Wings, nodes,
allocations, or import Eggs. The bot reports this limitation instead of
pretending installation succeeded.

Do not use it as a production installer until the version-specific provisioning
routines and end-to-end tests have been completed on disposable VPS instances.

## Installation

```bash
git clone https://github.com/Kyamyz/KyamzBot.git
cd KyamzBot
npm install
cp .env.example .env
nano .env
npm run check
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
in the JSON database. Back up this file securely.

## Security

- Do not request or store VPS root passwords in Telegram.
- Telegram spoiler formatting is not encryption.
- Restrict bot access by keeping `OWNER_IDS` private.
- SSH connections reject hosts whose fingerprint does not match
  `SSH_HOST_FINGERPRINT`.
- Use a fresh VPS for eventual automated provisioning.

## Roadmap

- Implement and test Panel v1 and v2 installation separately
- MariaDB, Redis, PHP, Composer, Nginx and TLS provisioning
- Docker and Wings installation/configuration
- Panel API workflow for node and allocation creation
- Automated import and compatibility checks for Kyamzz Node.js/Python Eggs
- End-to-end tests and service health checks

## Official references

- https://github.com/pterodactyl/panel
- https://docs.pterodactyl.io/
