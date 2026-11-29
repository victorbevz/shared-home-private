# Shared Home

Shared Home is a mobile-first web app for people who live together. Phases 0-4 are implemented and locally verified with mocked authentication: foundation, Supabase JWT verification wiring, homes/members/invitations, expenses, equal-split balances, immediate manual settlements without a confirmation workflow, shared shopping lists, household tasks, a full dashboard with quick actions, and complete paginated lists. Live Supabase integration and browser end-to-end testing are still pending, so private-MVP acceptance awaits manual verification. Phase 5 (PWA) has not started.

## Stack

| Layer | Choice | Locked version |
| --- | --- | --- |
| Runtimes | Node.js LTS, Python | 24.x, 3.13.x |
| Frontend | Next.js App Router, React, TypeScript, Tailwind CSS | 16.4.6, 19.3.1, 5.9.3, 4.3.5 |
| Backend | FastAPI, SQLAlchemy, Alembic | 0.165.0, 2.1.9, 1.20.1 |
| Database | PostgreSQL via Docker Compose | 17 |
| Package managers | npm, uv | 11.x, 0.13.x |

Supabase Auth wiring exists in code, but real project credentials are not included. Local backend tests mock JWT verification with generated RSA keys. Before browser sign-in testing, set `SUPABASE_URL`, `SUPABASE_JWKS_URL`/derived JWKS, `SUPABASE_AUDIENCE`, and frontend publishable key values in your own env files.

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
```

Both health requests should return HTTP 200 with `{"status":"ok"}`. On PowerShell, use `curl.exe` rather than the `curl` alias.

## Database and migrations

Alembic configuration lives in `backend/alembic.ini` and reads `DATABASE_URL` from the root `.env` through `backend/app/config.py`. SQLAlchemy models are in `backend/app/models.py`.

| Revision | Purpose |
| --- | --- |
| `0001_create_profiles` | Profiles keyed by Supabase auth subject UUID. |
| `0002_homes_memberships_invites` | Homes, memberships, and invite hashes/expiry/redemption. |
| `0003_expenses_settlements` | Expenses, equal shares, settlements, and idempotency records. |

Apply migrations only to the local or test database. To reset the local database completely, run `docker compose down -v` (this deletes the volume).

## Environment variables

| Variable | File | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | `.env` | SQLAlchemy connection string for local PostgreSQL. |
| `SUPABASE_URL`, `SUPABASE_JWKS_URL`, `SUPABASE_AUDIENCE` | `.env` | Backend JWT verification settings; keep values local/private. |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `frontend/.env.local` | Public browser Supabase client values; never use service-role/secret keys. |
| `BACKEND_API_URL` | `frontend/.env.local` | FastAPI base URL used by the Next.js proxy. |

## Layout

```text
compose.yaml              PostgreSQL service
.env.example              Backend environment template
backend/
  app/                    FastAPI app, auth, models, money, API routes
  migrations/             Alembic environment and revisions 0001-0003
  tests/                  Pytest suite (26 tests, mocked JWT verifier)
  pyproject.toml, uv.lock Pinned Python dependencies
frontend/
  app/                    App Router pages, auth, homes, expenses, shopping, tasks, /api/v1 proxy
  lib/                    Supabase clients, API helper, shared types
  package.json, package-lock.json  Pinned npm dependencies
```

## Current status

- Phases 0-4: implemented and locally verified with mocked authentication.
- Phase 5 (PWA): not started.
- Pending: real Supabase credentials, browser end-to-end acceptance, mobile acceptance, private-MVP sign-off.
