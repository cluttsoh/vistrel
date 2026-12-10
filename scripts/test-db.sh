#!/usr/bin/env bash
# Applies every migration to a throwaway Postgres database and runs the tenant
# isolation tests. Needs psql and a scratch database you don't care about:
#   TEST_DATABASE_URL=postgres://postgres@localhost:5432/vistrel_test npm run db:test
set -euo pipefail
: "${TEST_DATABASE_URL:?Set TEST_DATABASE_URL to a scratch Postgres 15+ database}"
cd "$(dirname "$0")/.."
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -q -c "drop schema if exists public cascade; drop schema if exists private cascade; create schema public;"
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -q -f supabase/tests/supabase_stubs.sql
for f in supabase/migrations/*.sql; do
  psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$f"
done
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -q -f supabase/tests/rls_isolation.sql | grep -E "passed|FAIL" || true
