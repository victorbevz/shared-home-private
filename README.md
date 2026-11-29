# Shared Home

Shared Home is a mobile-first web app for people who live together. Phases 0-8 are implemented locally: the MVP was manually tested by the developer, the installable PWA adds icons, an offline fallback, safe static caching, and explicit update controls, Phase 6 adds expense reversals plus bills, calendar, inventory, and fair rotations, Phases 7/7.1/7.2 replace and polish the interface with an iOS-inspired mobile-first design, wider desktop layouts, a real-data dashboard and amount-first forms, and Phase 8 adds a final QA pass with verified fixes and regression tests. Live Supabase is configured locally; real-device browser/mobile, production deployment and premium visual acceptance are still pending.

## Stack

| Layer | Choice | Locked version |
| --- | --- | --- |
| Runtimes | Node.js LTS, Python | 24.x, 3.13.x |
| Frontend | Next.js App Router, React, TypeScript, Tailwind CSS | 16.4.6, 19.3.1, 5.9.3, 4.3.5 |
| Backend | FastAPI, SQLAlchemy, Alembic | 0.165.0, 2.1.9, 1.20.1 |
| Database | PostgreSQL via Docker Compose | 17 |
| Package managers | npm, uv | 11.x, 0.13.x |

Supabase Auth is configured in the local environment without committing credentials. The project signs tokens with ES256; the backend accepts both RS256 and ES256 through JWKS and validates issuer, audience, expiry, and subject. Local backend tests mock JWT verification with generated keys. For a fresh checkout, set `SUPABASE_URL`, `SUPABASE_JWKS_URL`/derived JWKS, `SUPABASE_AUDIENCE`, and frontend publishable key values in your own env files.

## Prerequisites

- Node.js 24 and npm
- Python 3.13 and [uv](https://docs.astral.sh/uv/)
- Docker with Compose v2 or newer

## Setup

From the repository root:

```bash
cp .env.example .env
cp frontend/.env.example frontend/.env.local

cd frontend && npm install && cd ..
cd backend && uv sync && cd ..
```

The committed `.env.example` files contain local development values only. Never put production credentials in them.

## Start local services

PostgreSQL is the only containerized service:

```bash
docker compose up -d
```

It listens on `localhost:5432` with database, user, and password all set to `shared_home` for local development. Data persists in the `postgres_data` volume.

Start the API and frontend in separate terminals:

```bash
# Terminal 1
cd backend
uv run uvicorn app.main:app --port 8000

# Terminal 2
cd frontend
npm run dev
```

Open <http://localhost:3000>. Browser requests to `/api/v1/*` are proxied by Next.js to `http://127.0.0.1:8000`.

## Interface

The app uses a shared iOS-inspired design system: grouped lists, large titles, restrained shadows, outline SVG icons, and semantic light/dark/system colors. On phones, navigation is a bottom tab bar (Home, Money, Shopping, Tasks, More); on desktop, a persistent sidebar includes the household switcher and profile/settings. Every module links back to the dashboard through a deterministic route. Create and edit flows live on dedicated routes, with Home/Cancel actions, visible validation, busy states, and an unsaved-changes warning. Appearance is selected in Profile. The service worker cache policy is unchanged.

## Installable PWA

The service worker registers only in production builds. To check installation locally:

```bash
cd frontend
npm run build
npm run start
```

Then open <http://localhost:3000> in Chrome or Edge, use the browser install action or the in-page **Install app** button, and verify standalone launch. iOS Safari does not use `beforeinstallprompt`: open the page, tap Share, then **Add to Home Screen**. Production installation and service workers require HTTPS; `localhost` is treated as a secure context for local testing.

Private data is never stored in the PWA cache: the service worker caches only the offline page, manifest, icons, and versioned `/_next/static/` assets. Requests under `/api/` and `/auth/` and any request with an `Authorization` header stay network-only. The app falls back to the cached `/offline` page when a navigation fails; offline financial mutations and household data access are not supported. Updates require the explicit **Update now** action.

## Verification

```bash
# Database connection
docker compose exec -T postgres psql -U shared_home -d shared_home -c "SELECT 1;"

# Migration (from backend/)
cd backend
uv run alembic upgrade head
uv run alembic current

# Backend tests
uv run pytest -q

# Health endpoint, directly and through the Next.js proxy
curl.exe -i http://127.0.0.1:8000/api/v1/health
curl.exe -i http://127.0.0.1:3000/api/v1/health

# Frontend checks (from frontend/)
cd frontend
npm run typecheck
npm run build
npm audit --omit=dev --audit-level=high
```

Both health requests should return HTTP 200 with `{"status":"ok"}`. On PowerShell, use `curl.exe` rather than the `curl` alias. If the `uv run pytest` launcher cannot find pytest in Windows, use `.\.venv\Scripts\python.exe -m pytest -q` from `backend/` instead; Phase 9.1 reported 57 passed. For a temporary Python audit without adding a dependency, run `uvx pip-audit --progress-spinner off` from `backend/`; it reported no known vulnerabilities.

## Production architecture and deployment

Phase 9.1 prepares two Vercel Hobby projects from the same private repository:

- Backend: Root Directory `backend`, Framework Preset FastAPI/Other, Python 3.13 from `backend/.python-version` and `requires-python`, native entrypoint `app.main:app` from `tool.vercel.entrypoint`, function region `fra1` in `backend/vercel.json`. Vercel invokes the ASGI app directly; no Mangum adapter, persistent uvicorn process or custom build command is required. Change `fra1` if the Supabase project is hosted closer to another Vercel region.
- Frontend: Root Directory `frontend`, Framework Preset Next.js, Node 24 from `package.json`, default build command `npm run build`, default output directory `.next`. The existing `/api/v1/[...path]` proxy stays server-only and uses `BACKEND_API_URL`; never define it as `NEXT_PUBLIC_BACKEND_API_URL`.
- Database: Supabase PostgreSQL. Runtime uses the Transaction Pooler on port 6543 with `sslmode=require`. Alembic uses a direct connection or Session Pooler on port 5432. Local Compose PostgreSQL remains unchanged.

### Required Vercel variables

Backend project (Environment Variables → FastAPI project):

| Name | Scope | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Runtime | Supabase Transaction Pooler DSN, port 6543, `?sslmode=require`. |
| `SUPABASE_URL` | Runtime | Project URL used for JWT issuer and JWKS derivation. |
| `SUPABASE_JWKS_URL` | Runtime, optional | Explicit JWKS endpoint; omit when derived from `SUPABASE_URL`. |
| `SUPABASE_AUDIENCE` | Runtime | Expected access-token audience; the project default is `authenticated`. |

Frontend project (Environment Variables → Next.js project):

| Name | Scope | Purpose |
| --- | --- | --- |
| `BACKEND_API_URL` | Server-only | Deployed FastAPI origin without a trailing slash. Used only by the Next.js API proxy. |
| `NEXT_PUBLIC_SUPABASE_URL` | Public | Supabase project URL for browser SSR sessions. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public | Supabase publishable/anon key only; never a service-role or secret key. |

`MIGRATION_DATABASE_URL` is migration-only and is used by local/CI Alembic commands. Do not put it in the frontend project or in browser bundles. It is not needed by the Vercel backend at runtime.

### Supabase Dashboard setup

1. Project Settings → API: copy the Project URL, the publishable/anon key and the JWKS URL `https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json` into the corresponding Vercel variables. Keep service-role and database passwords out of Vercel frontend variables.
2. Project Settings → Database → Connection strings: use the Transaction Pooler string for backend `DATABASE_URL` and a direct/Session Pooler string for `MIGRATION_DATABASE_URL`; append `?sslmode=require` where needed.
3. Authentication → URL Configuration → Site URL: set the exact production frontend origin, for example `https://shared-home.example`.
4. Authentication → URL Configuration → Redirect URLs: add `https://<frontend-domain>/**` and `http://localhost:3000/**` if local sign-in is still used. Add Vercel preview patterns only if preview sign-in is required.
5. SQL Editor or migrations: create a restricted application role and revoke app tables from Data API roles. Replace placeholders before running anything; this repository does not contain credentials:

```sql
create role shared_home_app login password '<strong-password>';
grant usage on schema public to shared_home_app;
grant select, insert, update, delete on all tables in schema public to shared_home_app;
grant usage, select on all sequences in schema public to shared_home_app;
alter default privileges for role postgres in schema public
  grant select, insert, update, delete on tables to shared_home_app;
alter default privileges for role postgres in schema public
  grant usage, select on sequences to shared_home_app;
alter default privileges for role postgres in schema public
  revoke all on tables, sequences, functions from anon, authenticated, service_role;
revoke all on all tables in schema public from anon, authenticated, service_role;
revoke all on all sequences in schema public from anon, authenticated, service_role;
revoke all on all functions in schema public from anon, authenticated, service_role;
revoke execute on all functions in schema public from public;
```

Use the restricted role's DSN as backend `DATABASE_URL`. Keep `postgres`/service-role credentials only for migration operations.

### Safe cloud migration

Never run these commands against production without explicit approval and a fresh backup.

```bash
cd backend
set MIGRATION_DATABASE_URL=<supabase-direct-or-session-pooler-dsn>
uv run alembic current
uv run alembic upgrade head
uv run alembic current
```

Expected final revision: `0006_phase6_expansion (head)`. The Alembic environment rejects autogenerated revisions that target Supabase-managed schemas. Existing revisions were reviewed and only touch application tables. Before a downgrade, take a backup and confirm the revision; downgrade only after stopping writes. Rollback is `uv run alembic downgrade <previous-revision>` for application tables only.

Optional local-data transfer, only after the cloud schema exists and accounts are mapped:

```bash
pg_dump -h 127.0.0.1 -U shared_home -d shared_home \
  --data-only --no-owner --no-privileges \
  -t profiles -t homes -t memberships -t invites \
  -t expenses -t expense_shares -t settlements -t idempotency_records \
  -t shopping_items -t tasks -t expense_reversals -t bills -t calendar_events \
  -t inventory_items -t rotation_duties -t rotation_entries \
  -f app-data.sql
psql "$MIGRATION_DATABASE_URL" -f app-data.sql
```

Do not transfer Supabase `auth.*` tables. Local auth user UUIDs will not match newly created Supabase Auth users, so either recreate household data manually or map `profiles.user_id` and all dependent rows to the new UUIDs before import. Delete `app-data.sql` after use and never commit it.

Manual release checklist:

- Create both Vercel projects from the private repository, set Root Directories, regions/runtimes and all variables above.
- Apply Supabase URL configuration and restricted role/Data API restrictions.
- Run the cloud migration after backup and verify `alembic current`.
- Sign in through live Supabase and complete two-account home/invite/money/household workflows in the browser, including real-data chart, quick actions and absolute invitation links.
- Verify form submissions, idempotent retries, permissions and isolation on authorized screens.
- Check install/offline/update behavior on real Android and iOS devices, plus keyboard, gesture, theme and visual acceptance at target widths.
- Confirm private API responses remain network-only and carry `Cache-Control: no-store`.

No commit, push, deployment, cloud migration or destructive database action was performed in Phase 9.1.

## Database and migrations

Alembic configuration lives in `backend/alembic.ini` and reads `MIGRATION_DATABASE_URL` from the root `.env` through `backend/app/config.py`, falling back to `DATABASE_URL` when it is empty. Application runtime uses the serverless engine in `backend/app/db.py`. SQLAlchemy models are in `backend/app/models.py`.

| Revision | Purpose |
| --- | --- |
| `0001_create_profiles` | Profiles keyed by Supabase auth subject UUID. |
| `0002_homes_memberships_invites` | Homes, memberships, and invite hashes/expiry/redemption. |
| `0003_expenses_settlements` | Expenses, equal shares, settlements, and idempotency records. |
| `0004_shopping_tasks` | Home shopping lists, household tasks, and status timestamps. |
| `0006_phase6_expansion` | Expense reversals, bills, calendar events, inventory, rotation duties/entries, and `expenses.bill_id`. |

Apply migrations only to the local or test database. To reset the local database completely, run `docker compose down -v` (this deletes the volume).

## Environment variables

| Variable | File | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | root `.env`, backend runtime | Runtime DSN: local PostgreSQL or Supabase Transaction Pooler (6543). |
| `MIGRATION_DATABASE_URL` | root `.env`, migration CLI only | Direct/Session Pooler DSN (5432) for Alembic; empty locally reuses `DATABASE_URL`. |
| `SUPABASE_URL`, `SUPABASE_JWKS_URL`, `SUPABASE_AUDIENCE` | root `.env`, backend runtime | JWT verification settings; `SUPABASE_JWKS_URL` is optional. |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `frontend/.env.local`, frontend public | Browser Supabase client values; never use service-role/secret keys. |
| `BACKEND_API_URL` | `frontend/.env.local`, frontend server-only | FastAPI base URL used by the Next.js proxy; never prefixed with `NEXT_PUBLIC_`. |

## Layout

```text
compose.yaml              PostgreSQL service
.env.example              Backend environment template
backend/
  app/                    FastAPI app, auth, models, money, API routes
  migrations/             Alembic environment and revisions 0001-0006
  tests/                  Pytest suite (57 tests, mocked JWT verifier)
  pyproject.toml, uv.lock Pinned Python dependencies and Vercel entrypoint
  .python-version       Vercel Python runtime selection
  vercel.json           Vercel function region
frontend/
  app/                    App Router pages, auth, homes, expenses, bills, calendar, inventory, rotations, shopping, tasks, offline screen, /api/v1 proxy
  lib/                    Supabase clients, API helper, shared types
  public/                 Web manifest, service worker, icons, favicon
  package.json, package-lock.json  Pinned npm dependencies
```

## Current status

- Phases 0-9.1: implemented and verified locally; the MVP was manually tested by the developer and Phases 5-9.1 were verified locally.
- MVP commit: `c43aca6` (`feat: complete Shared Home MVP`); Phases 5, 6, 7, 7.1, 7.2, 8 and 9.1 remain uncommitted.
- Phase 8: six regression tests went RED then GREEN for historical expense-share preservation, bill-charge idempotency scope/id, financial home locks, UUID cursor validation, expansion input validation, rotation member uniqueness, exact-page pagination and explicit partial dashboard totals.
- Phase 9.1: five deployment tests went RED then GREEN; full suite 57 passed, typecheck and production build succeeded, Alembic `check` clean at `0006_phase6_expansion (head)`, entrypoint health 200 via TestClient, HTTP/PWA smoke passed, 112 browser route/width checks had no overflow or console errors, npm audit found 0 vulnerabilities and temporary `uvx pip-audit` found no known Python vulnerabilities.
- Pending: actual Vercel project creation/configuration, Supabase Dashboard URL/role setup, cloud migration after backup, real-device install/offline checks, live Supabase sign-in and authorized workflow acceptance, premium visual review, keyboard/theme/gesture testing and final private-MVP sign-off.
- Phase 6: implemented and locally verified; reversals keep history and update balances, and bills/calendar/inventory/rotations are home-scoped.
