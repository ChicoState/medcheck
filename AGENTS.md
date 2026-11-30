# Agent Guidance

## Current status

`infrastructure_plan.md` is the source of truth for architectural decisions. The
web tooling, MedCheck landing-page prototype, Playwright tests, Docker
foundation, minimal Django project scaffold, session-based account API, and
account-owned weekly medication schedule persistence are in place. The landing
page only echoes a local search term; medical search and schedule editing are
not implemented. Do not expand product behavior while performing
infrastructure work.

## Repository map

- `infrastructure_plan.md` — approved decisions; revise it through the
  planning skill before changing architectural choices.
- `docker/backend.Dockerfile`, `docker-compose.yml`, and `.dockerignore` —
  self-contained Docker development image, runnable Django/React services, and
  local PostgreSQL.
- `scripts/docker-smoke.sh` — infrastructure-owned smoke test.
- `scripts/dev.sh` — starts local Django and Vite together for account UI work.
- `backend/` — Django project scaffold, account API, medication schedule API,
  Python dependency/tool configuration, migrations, and tests.
- `web/` — React/Vite entrypoint, dependency/tool configuration, and
  the landing-page prototype, account forms, and My Medication navigation with
  infrastructure and Playwright tests. Vite proxies `/api` to Django on port 8000.
- `.github/workflows/pr-checks.yml` — secret, backend, web, build, and browser
  pull-request quality checks.
- `.github/workflows/release.yml` — not created; it requires a selected hosting provider.
- `docs/specs/` — application and setup specifications; `docs/decisions/` holds
  durable architecture decisions.
- `.agents/skills/` — project-specific skills and instructions.

## Required reading and skill selection

Before changing files, read `infrastructure_plan.md`, this file, and relevant
local instructions. Use `infra-planner` for plan decisions, `infra-builder`
for infrastructure, `spec-driven-development` and `incremental-implementation`
for application work, `test-driven-development` for behavior changes,
`test-in-browser` or `browser-testing-with-devtools` for web verification,
`security-and-hardening` for untrusted-data/auth work,
`documentation-and-adrs` for durable decisions, `ci-cd-and-automation` for
workflows, `code-review-and-quality` before merging, and
`git-workflow-and-versioning` for every change.

## Docker lifecycle

For dependency-free onboarding, run `docker compose up --build`. This builds
the pinned Python/uv and Node/pnpm toolchains plus all locked backend and web
dependencies into the image, then starts Django, Vite, and PostgreSQL. No host
Python, uv, Node.js, pnpm, Vite, or project dependency installation is needed;
Docker Desktop or Docker Engine with Compose v2 is still required. Rebuild after
source or dependency changes because the image contains a build-time copy of
the repository.

Run `docker compose up --detach postgres` to start the local database and
`docker compose down --volumes` to stop it and remove its named volume. Run
`./scripts/docker-smoke.sh` for a disposable readiness test; it always cleans
up its Compose project and volume. Never place real secrets in `.env`, images,
workflow logs, or tracked files.

## Verification and change checklist

For Docker changes, run:

```bash
docker build --file docker/backend.Dockerfile --tag medcheck-backend-tooling .
docker compose config --quiet
./scripts/docker-smoke.sh
(cd backend && uv run ruff format --check . && uv run ruff check . && uv run pyright && uv run pytest --cov=tests && uv run bandit --quiet --recursive accounts medications config)
(cd backend && set -a && source ../.env.example && set +a && uv run python manage.py check)
(cd web && pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm test:e2e)
git diff --check
```

Keep CI commands equivalent once workflows are added. Update README and this
file whenever paths, setup commands, services, or verification steps change.

For application development, run `./scripts/dev.sh`. It loads local environment
defaults, applies migrations, and stops both local servers on Ctrl+C. The
default local database is SQLite; set `DATABASE_URL` for PostgreSQL. Do not use
real patient data. Keep `OPENFDA_API_KEY` server-side and untracked.
`MEDCHECK_LIVE_AUTH=1 pnpm test:e2e` additionally verifies accounts against a
running Django server with an isolated test database on port 8000.
