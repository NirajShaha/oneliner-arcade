# OneLine Arcade API - production image.
# Runs Alembic migrations once on startup, then serves FastAPI with uvicorn.
FROM python:3.15-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_PROJECT_ENVIRONMENT=/opt/venv \
    UV_PYTHON_DOWNLOADS=never \
    UV_COMPILE_BYTECODE=1

WORKDIR /app

RUN addgroup --system app \
    && adduser --system --ingroup app --home /app app \
    && pip install --no-cache-dir uv

# Install runtime dependencies from the lockfile (no dev group).
COPY pyproject.toml uv.lock .python-version ./
RUN uv sync --frozen --no-dev --no-install-project

COPY alembic.ini ./
COPY migrations ./migrations
COPY app ./app
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

RUN chmod +x /usr/local/bin/docker-entrypoint.sh \
    && chown -R app:app /app /opt/venv

USER app
EXPOSE 8000

CMD ["docker-entrypoint.sh"]
