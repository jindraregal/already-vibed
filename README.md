# Already Vibed

> Don't vibe-code that bull#$@!% again.

A small satirical catalog of vibe-coded projects. Before you start building, it tells you who already did it,
roasts you a little and suggests a better next step. Live at https://alreadyvibed.wilido.com.

- **Search:** `GET /api/search?q=<idea>[&format=text]`. SQLite FTS5 with BM25, a synonym list and IDF reranking, no LLM.
- **Catalog:** `GET /api/projects[?tag=]`, `GET /api/projects/<slug>`, page `/p/<slug>`.
- **Add:** `POST /api/projects` (JSON or form). Link must be public (checked, no private IPs), honeypot, 3 entries per
  e-mail per day, 10 per network. The entry goes live only after the e-mail link is opened. E-mails are not stored,
  only an HMAC hash for the daily limit; unconfirmed entries are deleted after 48 hours.
- **MCP:** streamable HTTP at `/mcp`, tools `check_before_vibe_coding` and `get_project`.
- **Skill:** `curl -fsSL https://alreadyvibed.wilido.com/install.sh | sh` puts `SKILL.md` into `~/.claude/skills/already-vibed/`.

## Run

Node 22.5+ and nothing else (no dependencies): `node server.js`, test with `pnpm test`.

Environment: `BASE_URL`, `STATE_DIR` (SQLite and the hash salt), `SMTP_HOST`, `SMTP_PORT` (465, implicit TLS),
`SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`. Without SMTP the site works, adding entries answers 503.

Seed data (`data/seed.json`): popular Show HN posts about projects built with vibe coding or coding agents, plus a few
well-known public ones. Only public facts: name, link, public profile name, public numbers at the time of listing.

## Deploy

Coolify on Mary, docker compose with the `already-vibed-data` volume (owned by the `node` user). Pushing to `main` deploys.
