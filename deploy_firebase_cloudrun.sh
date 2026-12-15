#!/usr/bin/env bash
set -euo pipefail

PROJECT_ID="${GCP_PROJECT_ID:-$(gcloud config get-value project)}"
REGION="europe-central2"
SERVICE="dbl-pulse"
BUCKET="${PROJECT_ID}-dbl-pulse-data"
PIN="${ACCESS_PIN:-2026}"

echo "[1/3] Увімкнення Cloud Run, Cloud Build, Storage та Firebase Hosting API..."
gcloud services enable run.googleapis.com cloudbuild.googleapis.com storage.googleapis.com firebase.googleapis.com firebasehosting.googleapis.com --project "$PROJECT_ID"

gcloud storage buckets describe "gs://${BUCKET}" --project "$PROJECT_ID" >/dev/null 2>&1 || \
  gcloud storage buckets create "gs://${BUCKET}" --location="$REGION" --project "$PROJECT_ID"

ENV_STR="^|^GCS_BUCKET=${BUCKET}|LOCAL_PMD_EDRPOUS=42326482;01993457|ACCESS_PIN=${PIN}"
if [[ -n "${GEMINI_API_KEY:-}" ]]; then
  ENV_STR="${ENV_STR}|GEMINI_API_KEY=${GEMINI_API_KEY}"
fi

echo "[2/3] Розгортання сервісу ДБЛ Пульс у Cloud Run (${SERVICE}, 2Gi RAM, scale-to-zero)..."
gcloud run deploy "$SERVICE" \
  --source . \
  --region "$REGION" \
  --allow-unauthenticated \
  --memory 2Gi \
  --cpu 1 \
  --min-instances 0 \
  --max-instances 2 \
  --timeout 300 \
  --port 8080 \
  --set-env-vars "$ENV_STR" \
  --project "$PROJECT_ID"

echo "[3/3] Прив'язка безкоштовного домену https://${PROJECT_ID}.web.app ..."
npx --yes firebase-tools@latest deploy --only hosting --project "$PROJECT_ID"
