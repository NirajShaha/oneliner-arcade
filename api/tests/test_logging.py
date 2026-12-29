import json
import re

from fastapi.testclient import TestClient
from pytest import CaptureFixture

from app.config import Settings
from app.main import create_app


def _json_log_lines(output: str) -> list[dict[str, object]]:
    records: list[dict[str, object]] = []
    for line in output.splitlines():
        line = line.strip()
        if not line.startswith("{"):
            continue
        try:
            parsed = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(parsed, dict):
            records.append(parsed)
    return records


def test_request_id_is_echoed_and_logged(capsys: CaptureFixture[str]) -> None:
    client = TestClient(create_app(Settings(git_sha="test")))

    response = client.get("/healthz", headers={"X-Request-Id": "req-abc-123"})

    assert response.headers["x-request-id"] == "req-abc-123"
    records = _json_log_lines(capsys.readouterr().out)
    matches = [
        record
        for record in records
        if record.get("event") == "http_request" and record.get("request_id") == "req-abc-123"
    ]
    assert matches, f"expected structured http_request log, got: {records}"
    record = matches[-1]
    assert record["method"] == "GET"
    assert record["path"] == "/healthz"
    assert record["status_code"] == 200
    assert isinstance(record["duration_ms"], (int, float))
    assert record["level"] == "info"


def test_invalid_or_missing_request_id_is_replaced(capsys: CaptureFixture[str]) -> None:
    client = TestClient(create_app(Settings()))

    first = client.get("/healthz")
    second = client.get("/healthz", headers={"X-Request-Id": "bad id with spaces"})

    generated_pattern = re.compile(r"^[0-9a-f]{32}$")
    assert generated_pattern.fullmatch(first.headers["x-request-id"])
    assert generated_pattern.fullmatch(second.headers["x-request-id"])
    assert first.headers["x-request-id"] != second.headers["x-request-id"]

    records = [
        record
        for record in _json_log_lines(capsys.readouterr().out)
        if record.get("event") == "http_request"
    ]
    logged_ids = {record.get("request_id") for record in records}
    assert first.headers["x-request-id"] in logged_ids
    assert second.headers["x-request-id"] in logged_ids
