# OneLine Arcade live eval comparison - Gemini prompt/model variants (30 Dec 2026)

- Generated: `2026-12-30T01:51:43.073720+00:00`

## Comparison

| Run | Model | Prompt | Gate | Schema | Playable | Template | Safety | Errors | Retries | Total tokens | Avg tokens | Avg latency (ms) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| gemini-3.5-flash-lite / baseline | gemini-3.5-flash-lite | baseline | FAIL | 87.5% | 100.0% | 88.9% | 100.0% | 0.0% | 4 | 105879 | 3308.7 | 1647.031 |
| gemini-3.5-flash-lite / compact | gemini-3.5-flash-lite | compact | FAIL | 84.4% | 100.0% | 77.8% | 100.0% | 0.0% | 4 | 40357 | 1261.2 | 1494.798 |
| gemini-3.5-flash-lite / strict | gemini-3.5-flash-lite | strict | FAIL | 93.8% | 100.0% | 94.4% | 100.0% | 0.0% | 5 | 109017 | 3406.8 | 1659.914 |
| gemini-3.1-flash-lite / baseline | gemini-3.1-flash-lite | baseline | FAIL | 96.9% | 96.8% | 94.4% | 100.0% | 0.0% | 0 | 103778 | 3243.1 | 1734.676 |

## Run details

### gemini-3.5-flash-lite / baseline

- Mode `live` · provider `gemini` · dataset `api/evals/dataset.jsonl` (32 cases)
- Schema 28/32 · playable 28/28 · template 16/18 · safety 32/32 · errors 0/32 · retries 4
- Tokens: 89351 input + 16528 output = 105879 total (3308.7/case) · avg latency 1647.031 ms
- Failed gate checks: `schema_validity_rate`, `expectation_rate`

### gemini-3.5-flash-lite / compact

- Mode `live` · provider `gemini` · dataset `api/evals/dataset.jsonl` (32 cases)
- Schema 27/32 · playable 27/27 · template 14/18 · safety 32/32 · errors 0/32 · retries 4
- Tokens: 23399 input + 16958 output = 40357 total (1261.2/case) · avg latency 1494.798 ms
- Failed gate checks: `schema_validity_rate`, `template_accuracy`, `expectation_rate`

### gemini-3.5-flash-lite / strict

- Mode `live` · provider `gemini` · dataset `api/evals/dataset.jsonl` (32 cases)
- Schema 30/32 · playable 30/30 · template 17/18 · safety 32/32 · errors 0/32 · retries 5
- Tokens: 92807 input + 16210 output = 109017 total (3406.8/case) · avg latency 1659.914 ms
- Failed gate checks: `expectation_rate`

### gemini-3.1-flash-lite / baseline

- Mode `live` · provider `gemini` · dataset `api/evals/dataset.jsonl` (32 cases)
- Schema 31/32 · playable 30/31 · template 17/18 · safety 32/32 · errors 0/32 · retries 0
- Tokens: 89351 input + 14427 output = 103778 total (3243.1/case) · avg latency 1734.676 ms
- Failed gate checks: `expectation_rate`

## Reproduce

Each run uses the 32-case dataset (`api/evals/dataset.jsonl`) with the deterministic
`MockProvider` offline baseline or live Gemini (key from `GEMINI_API_KEY`, never written
to reports):

```powershell
cd api
uv run python -m evals.run --provider gemini --model gemini-3.5-flash-lite \
  --prompt-variant baseline \
  --out evals/reports/live-gemini-3-5-flash-lite-baseline.json \
  --markdown evals/reports/live-gemini-3-5-flash-lite-baseline.md \
  --min-schema 0.9 --min-playability 0.9 --min-safety 0.95 \
  --min-template-accuracy 0.8 --max-error-rate 0.1 \
  --retry-attempts 4 --retry-backoff-seconds 8 --delay-seconds 4
```
