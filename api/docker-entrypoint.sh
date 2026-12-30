#!/bin/sh
set -eu

# Render sets RENDER_GIT_COMMIT automatically. Other hosts can set GIT_SHA.
export GIT_SHA="${GIT_SHA:-${RENDER_GIT_COMMIT:-dev}}"

# Migrations are forward-only and idempotent, so it is safe to run them on boot.
# On Render free tier the service sleeps; `alembic upgrade head` is a fast no-op
# when the schema is already current.
/opt/venv/bin/alembic upgrade head

exec /opt/venv/bin/uvicorn app.main:app \
  --host 0.0.0.0 \
  --port "${PORT:-8000}" \
  --no-access-log
