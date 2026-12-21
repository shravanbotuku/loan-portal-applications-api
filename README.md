# loan-portal-applications-api

> Work in progress. Phase 1 only: runs locally against a stub, no AWS. Nothing here is a measured result.

Applications API of the synthetic loan-portal application (Node.js, no npm dependencies). It checks a
loan application and submits it to loan-review. All data is synthetic.

Part of a synthetic lending example on a multi-team EKS platform. Related repos:
`eks-platform-infra` (cloud and cluster) and `eks-platform-gitops` (platform services, policies, tenancy).

## What it does

| Endpoint | Purpose |
|---|---|
| `POST /v1/applications` | Called by `web`. Validates the body, sends it to loan-review `POST /internal/v1/applications`, returns `202 {"applicationId": "..."}`. See [openapi.yaml](openapi.yaml). |
| `GET /healthz` | Liveness. |
| `GET /readyz` | Readiness. Does not check loan-review, so a loan-review outage does not take this service out of rotation. Answers 503 while the pod shuts down. |
| `GET /metrics` | Prometheus text format (request counts, latency, submit results). |

Request body: `{"applicant":{"name":"...","email":"...@example.com"},"amount":<cents>,"termMonths":<n>,"purpose":"..."}`.
Errors: 400 invalid input, 413 body over 16 KiB, 415 not JSON, 503 loan-review slow or unreachable, 502 loan-review answered unexpectedly.

No ingress: only `web` (same namespace) calls this service, through the ClusterIP Service on port 80.

## Choices worth knowing

- **Timeout, no retry.** The call to loan-review waits 3 seconds (`LOAN_REVIEW_TIMEOUT_MS`). A submit is not idempotent
  (repeating it could create a second application), so it is never retried; the caller gets 503 and decides.
  Retries become safe once loan-review accepts an idempotency key.
- **Logs** are one JSON line per request on stdout with `requestId` (taken from `X-Request-Id` or generated, and passed on
  to loan-review). Request bodies are never logged. Probe and metrics calls are not logged.
- **Validation** accepts only emails on `example.com` (`ALLOWED_EMAIL_DOMAIN`), amounts in whole cents, and forwards only
  the known fields.
- **Known limit:** phase 1 has no service-to-service authentication; network policy is the only control.

## Run it locally

Needs Node.js 24 or newer (developed on Node 26). Two terminals:

```sh
npm run stub    # fake loan-review on port 9090
```

```sh
LOAN_REVIEW_URL=http://127.0.0.1:9090 PORT=8080 npm start
```

Then:

```sh
curl -i -X POST localhost:8080/v1/applications -H 'content-type: application/json' \
  -d '{"applicant":{"name":"Test Person","email":"test@example.com"},"amount":1000000,"termMonths":24,"purpose":"car"}'
```

Try the failure path with `STUB_DELAY_MS=5000 npm run stub`: the call times out and the API answers 503.

Tests: `npm test` (Node's built-in test runner; an in-process fake plays loan-review).

## Configuration

| Variable | Default |
|---|---|
| `PORT` | `8080` |
| `LOAN_REVIEW_URL` | `http://api.loan-review.svc.cluster.local` |
| `LOAN_REVIEW_TIMEOUT_MS` | `3000` |
| `ALLOWED_EMAIL_DOMAIN` | `example.com` |

## Container and deploy

`Dockerfile`: two stages, distroless Node 26 base pinned by digest, user `10001`, port 8080, writes nothing to disk
(read-only root filesystem works). Not yet built here: Docker is not installed on this machine, and CI for the image comes next.
This repo holds code only. The values for the gitops `charts/app` chart live in the `loan-portal-deploy` repo (folder `applications-api/`).
