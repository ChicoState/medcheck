# syntax=docker/dockerfile:1.7
# Self-contained development image for the Django API and React/Vite client.
FROM ghcr.io/astral-sh/uv:0.9.17 AS uv
FROM node:22.23.3-bookworm-slim AS node

FROM python:3.13.16-slim-bookworm AS development

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_LINK_MODE=copy

COPY --from=uv /uv /uvx /bin/
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules

RUN apt-get update \
    && apt-get install --yes --no-install-recommends libatomic1 \
    && rm --recursive --force /var/lib/apt/lists/* \
    && ln --symbolic /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && ln --symbolic /usr/local/lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
    && npm install --global pnpm@10.4.1 \
    && groupadd --gid 10001 app \
    && useradd --uid 10001 --gid app --create-home --shell /usr/sbin/nologin app

WORKDIR /workspace

COPY --chown=app:app backend/pyproject.toml backend/uv.lock /workspace/backend/
COPY --chown=app:app web/package.json web/pnpm-lock.yaml /workspace/web/

RUN cd /workspace/backend \
    && uv sync --all-groups --frozen \
    && cd /workspace/web \
    && pnpm install --frozen-lockfile \
    && chown --recursive app:app /workspace/backend/.venv /workspace/web/node_modules

COPY --chown=app:app backend /workspace/backend
COPY --chown=app:app web /workspace/web

USER app

ENV PATH="/workspace/backend/.venv/bin:${PATH}"

EXPOSE 8000 5173

CMD ["uv", "--version"]
