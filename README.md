# Shared Home

Shared Home is a mobile-first web app for people who live together. Phase 0 is foundation only: scaffolding, local PostgreSQL, environment configuration, the first `profiles` migration, a public health endpoint, a Next.js API proxy, and a responsive homepage.

## Stack

| Layer | Choice | Locked version |
| --- | --- | --- |
| Runtimes | Node.js LTS, Python | 24.x, 3.13.x |
| Frontend | Next.js App Router, React, TypeScript, Tailwind CSS | 16.4.6, 19.3.1, 5.9.3, 4.3.5 |
| Backend | FastAPI, SQLAlchemy, Alembic | 0.165.0, 2.1.9, 1.20.1 |
| Database | PostgreSQL via Docker Compose | 17 |
| Package managers | npm, uv | 11.x, 0.13.x |

Supabase Auth is deferred. Only empty placeholders are provided for its configuration.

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

Alembic configuration lives in `backend/alembic.ini` and reads `DATABASE_URL` from the root `.env` through `backend/app/config.py`. The first revision, `0001_create_profiles`, creates `profiles` with an auth-subject UUID, display name, timestamps, and a non-blank name constraint. The SQLAlchemy model is in `backend/app/models.py`.

Apply migrations only to the local or test database. To reset the local database completely, run `docker compose down -v` (this deletes the volume).

## Environment variables

| Variable | File | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | `.env` | SQLAlchemy connection string for local PostgreSQL. |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_JWT_SECRET` | `.env` | Empty placeholders for deferred authentication. |
| `BACKEND_API_URL` | `frontend/.env.local` | FastAPI base URL used by the Next.js proxy. |

## Layout

```text
compose.yaml              PostgreSQL service
.env.example              Backend environment template
backend/
  app/                    FastAPI app, config, database, model, health route
  migrations/             Alembic environment and revisions
  tests/                  Pytest suite
  pyproject.toml, uv.lock Pinned Python dependencies
frontend/
  app/                    App Router homepage and /api/v1 proxy
  package.json, package-lock.json  Pinned npm dependencies
```

## Phase 0 scope

Not included yet: authentication, homes, expenses, shopping, tasks, dashboard, PWA support, and deployment.
