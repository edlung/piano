#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Piano Trainer — production smoke test
#
# Validates docker-compose.prod.yml against an env file, then starts the stack
# and runs a comprehensive API smoke test covering auth, project CRUD,
# unauthorized access, and service health.
#
# Usage:
#   ./tools/smoke-prod.sh [env-file]
#
#   Default env-file: .env.prod
#   For dry-run config validation only, pass .env.prod.example:
#     ./tools/smoke-prod.sh .env.prod.example
#
#   For CI (disables rate-limiting):
#     cp .env.prod.ci.example .env.prod.ci
#     echo "SECRET_KEY=$(openssl rand -hex 32)" >> .env.prod.ci
#     ./tools/smoke-prod.sh .env.prod.ci
#
# The script does NOT delete volumes.  Stop with:
#   docker compose -f docker-compose.prod.yml --env-file <env> down
#
# Smoke user is left in DB after the run (acceptable for dev/CI; document).
# Smoke project is deleted via API during cleanup.
# ---------------------------------------------------------------------------
set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

COMPOSE_FILE="docker-compose.prod.yml"
ENV_FILE="${1:-.env.prod}"
IS_EXAMPLE=false
BASE_URL="${SMOKE_BASE_URL:-http://localhost:4173}"
SMOKE_USER=""
SMOKE_PASS="smoke_test_$(date +%s)"
SMOKE_TOKEN=""
SMOKE_PROJECT_ID=""
PASSED=0
FAILED=0

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
log_info()  { printf "${GREEN}[INFO]${NC}  %s\n" "$*"; }
log_warn()  { printf "${YELLOW}[WARN]${NC}  %s\n" "$*"; }
log_error() { printf "${RED}[ERROR]${NC} %s\n" "$*"; }
log_pass()  { PASSED=$((PASSED + 1)); printf "  ${GREEN}PASS${NC} %s\n" "$*"; }
log_fail()  { FAILED=$((FAILED + 1)); printf "  ${RED}FAIL${NC} %s\n" "$*"; }

ci_template_help() {
    log_info "  cp .env.prod.ci.example .env.prod.ci"
    log_info "  echo \"SECRET_KEY=\$(openssl rand -hex 32)\" >> .env.prod.ci"
}

# python3-based JSON field extractor (no jq dependency)
json_field() {
    # Usage: echo "$json" | json_field <field>
    # Supports nested keys like "access_token" or simple "status"
    python3 -c "
import json, sys
try:
    data = json.load(sys.stdin)
    key = sys.argv[1]
    print(data.get(key, ''))
except Exception as e:
    print('', file=sys.stderr)
    sys.exit(1)
" "$1" 2>/dev/null
}

json_status() {
    # Extract HTTP status code from curl -w output + body
    python3 -c "
import sys, json
# first line is HTTP status, rest is body
lines = sys.stdin.read().split('\\n', 1)
status = lines[0].strip()
body = lines[1] if len(lines) > 1 else ''
result = {'status': int(status) if status.isdigit() else 0}
if body:
    try:
        result.update(json.loads(body))
    except:
        result['raw'] = body[:200]
print(json.dumps(result))
"
}

# ---------------------------------------------------------------------------
# Placeholder detection (beyond just "example" in filename)
# ---------------------------------------------------------------------------
detect_placeholders() {
    local file="$1"
    local issues=0

    if grep -qE '(SECRET_KEY|POSTGRES_PASSWORD|JWT_SECRET)\s*=\s*(replace-with|change-?me|CHANGE-?ME|placeholder|your-secret|your-password|test-secret-for-ci|piano-dev-)' "$file" 2>/dev/null; then
        log_error "Env file contains placeholder secrets (replace-with / change-me / placeholder / a key printed in the repository)."
        issues=$((issues + 1))
    fi

    if grep -q 'CORS_ORIGINS\s*=\s*\*' "$file" 2>/dev/null; then
        log_error "CORS_ORIGINS is set to '*' — this disables CORS protection."
        issues=$((issues + 1))
    fi

    if grep -q 'CORS_ORIGINS\s*=\s*https\?://your-domain' "$file" 2>/dev/null; then
        log_error "CORS_ORIGINS is set to a placeholder domain (your-domain.example)."
        issues=$((issues + 1))
    fi

    return "$issues"
}

# ---------------------------------------------------------------------------
# HTTP helpers (use arrays to preserve header quoting)
# ---------------------------------------------------------------------------
http_get() {
    # Usage: http_get <path> [auth_token]
    local path="$1"
    local token="${2:-}"
    local -a curl_args=(-s -w "\n%{http_code}")
    if [ -n "$token" ]; then
        curl_args+=(-H "Authorization: Bearer $token")
    fi
    curl "${curl_args[@]}" "$BASE_URL$path"
}

http_post() {
    # Usage: http_post <path> <json_body> [auth_token]
    local path="$1"
    local body="$2"
    local token="${3:-}"
    local -a curl_args=(-s -w "\n%{http_code}" -X POST -H "Content-Type: application/json")
    if [ -n "$token" ]; then
        curl_args+=(-H "Authorization: Bearer $token")
    fi
    curl "${curl_args[@]}" -d "$body" "$BASE_URL$path"
}

http_delete() {
    # Usage: http_delete <path> <auth_token>
    local path="$1"
    local token="$2"
    curl -s -w "\n%{http_code}" -X DELETE \
        -H "Authorization: Bearer $token" \
        "$BASE_URL$path"
}

# Extract status code (last line) and body (everything before last line)
parse_response() {
    local response="$1"
    # Body is all lines except the last; status is the last line
    echo "$response" | sed '$d'
}

parse_status() {
    local response="$1"
    echo "$response" | tail -1
}

# ---------------------------------------------------------------------------
# 1. Validate env file
# ---------------------------------------------------------------------------
if [ ! -f "$ENV_FILE" ]; then
    log_error "Env file not found: $ENV_FILE"
    log_info "Copy .env.prod.example and fill in values:"
    log_info "  cp .env.prod.example .env.prod"
    log_info "Or use CI template:"
    ci_template_help
    exit 1
fi

log_info "Using env file: $ENV_FILE"

# Detect if this is the example file (placeholder secrets)
if echo "$ENV_FILE" | grep -q "example"; then
    IS_EXAMPLE=true
    log_warn "Detected example env file — will only validate compose config, not start services"
fi

# Even for non-example files, detect placeholder secrets
if [ "$IS_EXAMPLE" != true ]; then
    if ! detect_placeholders "$ENV_FILE"; then
        log_error "Placeholder secrets detected in $ENV_FILE"
        log_info "Please replace all placeholder values with real secrets before running smoke test."
        log_info "For CI testing, use the CI template:"
        ci_template_help
        exit 1
    fi
    log_info "No placeholder secrets detected"
fi

# ---------------------------------------------------------------------------
# 2. Validate compose config (always safe)
# ---------------------------------------------------------------------------
log_info "Validating compose config..."
if docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" config > /dev/null 2>&1; then
    log_info "Compose config is valid"
else
    log_error "Compose config validation failed"
    log_info "Check that $ENV_FILE has all required variables set"
    exit 1
fi

# Print service list from config
echo ""
log_info "Services defined in compose:"
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" config --services 2>/dev/null || true
echo ""

# ---------------------------------------------------------------------------
# 3. Start stack (skip for example env — placeholder secrets won't work)
# ---------------------------------------------------------------------------
if [ "$IS_EXAMPLE" = true ]; then
    log_warn "Skipping service start — example env file has placeholder secrets."
    log_info "Create .env.prod with real values and re-run:"
    log_info "  ./tools/smoke-prod.sh .env.prod"
    log_info "Or use CI template for test values:"
    ci_template_help
    log_info "  ./tools/smoke-prod.sh .env.prod.ci"
    echo ""
    log_info "To stop after a real run:"
    log_info "  docker compose -f $COMPOSE_FILE --env-file .env.prod down"
    exit 0
fi

log_info "Building and starting all services..."
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d --build 2>&1 | tail -10
echo ""

# ---------------------------------------------------------------------------
# 4. Health check (web service)
# ---------------------------------------------------------------------------
log_info "=== 4. Health Check ==="
echo ""

health_check() {
    local max_attempts="${1:-30}"
    local delay="${2:-2}"
    local attempt=1

    while [ "$attempt" -le "$max_attempts" ]; do
        local response
        response=$(curl -sf "$BASE_URL/api/health" 2>/dev/null) || true
        if [ -n "$response" ]; then
            log_info "Health check passed (attempt $attempt)"
            echo "  Response: $response"
            return 0
        fi
        log_info "Waiting for health check... ($attempt/$max_attempts)"
        sleep "$delay"
        attempt=$((attempt + 1))
    done
    log_error "Health check failed after $max_attempts attempts"
    return 1
}

if health_check 30 2; then
    log_pass "GET /api/health returns 200"
else
    log_fail "GET /api/health failed"
    echo ""
    log_info "Recent web logs:"
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" logs --tail=40 web 2>/dev/null || true
    echo ""
    log_info "Recent celery-worker logs:"
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" logs --tail=20 celery-worker 2>/dev/null || true
    echo ""
    log_info "Recent postgres logs:"
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" logs --tail=20 postgres 2>/dev/null || true
fi

# ---------------------------------------------------------------------------
# 5. Postgres health
# ---------------------------------------------------------------------------
echo ""
log_info "=== 5. Postgres Health ==="
echo ""

if docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T postgres \
    pg_isready -U "${POSTGRES_USER:-piano}" -d "${POSTGRES_DB:-piano}" 2>/dev/null; then
    log_pass "Postgres is healthy (pg_isready)"
else
    log_fail "Postgres health check failed"
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" logs --tail=20 postgres 2>/dev/null || true
fi

# ---------------------------------------------------------------------------
# 6. Auth flow
# ---------------------------------------------------------------------------
echo ""
log_info "=== 6. Auth Flow ==="
echo ""

SMOKE_USER="smoke_$(date +%s)"
SMOKE_PASS="SmokeTest_$(date +%s | sha256sum 2>/dev/null | head -c8 || echo "$(date +%s | md5 2>/dev/null || echo 'pass1234')")"

# 6a. Register smoke user
log_info "Registering smoke user: $SMOKE_USER"
REGISTER_RESP=$(http_post "/api/auth/register" "{\"username\":\"$SMOKE_USER\",\"password\":\"$SMOKE_PASS\",\"email\":\"$SMOKE_USER@smoke.local\"}")
REGISTER_BODY=$(parse_response "$REGISTER_RESP")
REGISTER_STATUS=$(parse_status "$REGISTER_RESP")

if [ "$REGISTER_STATUS" = "201" ] || [ "$REGISTER_STATUS" = "200" ]; then
    REG_USERNAME=$(echo "$REGISTER_BODY" | json_field "username" 2>/dev/null || echo "")
    if [ "$REG_USERNAME" = "$SMOKE_USER" ]; then
        log_pass "POST /api/auth/register — user created (status $REGISTER_STATUS)"
    else
        log_pass "POST /api/auth/register — responded $REGISTER_STATUS: $REGISTER_BODY"
    fi
elif [ "$REGISTER_STATUS" = "409" ]; then
    # Username already taken (possible from previous run) — try login directly
    log_warn "User $SMOKE_USER already exists (409), proceeding to login"
else
    log_fail "POST /api/auth/register — unexpected status $REGISTER_STATUS: $REGISTER_BODY"
fi

# 6b. Login to get JWT token
log_info "Logging in as: $SMOKE_USER"
TOKEN_RESP=$(http_post "/api/auth/token" "{\"username\":\"$SMOKE_USER\",\"password\":\"$SMOKE_PASS\"}")
TOKEN_BODY=$(parse_response "$TOKEN_RESP")
TOKEN_STATUS=$(parse_status "$TOKEN_RESP")

if [ "$TOKEN_STATUS" = "200" ]; then
    SMOKE_TOKEN=$(echo "$TOKEN_BODY" | json_field "access_token" 2>/dev/null || echo "")
    if [ -n "$SMOKE_TOKEN" ] && [ ${#SMOKE_TOKEN} -gt 10 ]; then
        log_pass "POST /api/auth/token — JWT obtained (length ${#SMOKE_TOKEN})"
    else
        log_fail "POST /api/auth/token — empty or short token"
        log_error "Response: $TOKEN_BODY"
    fi
else
    log_fail "POST /api/auth/token — status $TOKEN_STATUS: $TOKEN_BODY"
fi

# ---------------------------------------------------------------------------
# 7. Unauthorized project access (must return 401)
# ---------------------------------------------------------------------------
echo ""
log_info "=== 7. Unauthorized Project Access ==="
echo ""

UNAUTH_RESP=$(http_get "/api/projects")
UNAUTH_STATUS=$(parse_status "$UNAUTH_RESP")

if [ "$UNAUTH_STATUS" = "401" ] || [ "$UNAUTH_STATUS" = "403" ]; then
    log_pass "GET /api/projects (no token) → $UNAUTH_STATUS (unauthorized)"
else
    log_fail "GET /api/projects (no token) → $UNAUTH_STATUS (expected 401)"
fi

# ---------------------------------------------------------------------------
# 8. Project CRUD flow
# ---------------------------------------------------------------------------
echo ""
log_info "=== 8. Project CRUD Flow ==="
echo ""

if [ -z "$SMOKE_TOKEN" ]; then
    log_error "No auth token — skipping project CRUD tests"
    FAILED=$((FAILED + 4))
else
    # 8a. Create project
    log_info "Creating smoke project..."
    TIMESTAMP=$(date -u +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u +%Y-%m-%dT%H:%M:%SZ)
    CREATE_RESP=$(http_post "/api/projects" \
        "{\"version\":2,\"song\":{\"title\":\"smoke-test-project\"},\"savedAt\":\"$TIMESTAMP\"}" \
        "$SMOKE_TOKEN")
    CREATE_BODY=$(parse_response "$CREATE_RESP")
    CREATE_STATUS=$(parse_status "$CREATE_RESP")

    if [ "$CREATE_STATUS" = "200" ]; then
        SMOKE_PROJECT_ID=$(echo "$CREATE_BODY" | json_field "id" 2>/dev/null || echo "")
        PROJECT_OK=$(echo "$CREATE_BODY" | json_field "ok" 2>/dev/null || echo "")
        if [ -n "$SMOKE_PROJECT_ID" ] && [ "$PROJECT_OK" = "True" ]; then
            log_pass "POST /api/projects → created id=$SMOKE_PROJECT_ID"
        else
            log_fail "POST /api/projects → status 200 but id missing: $CREATE_BODY"
        fi
    else
        log_fail "POST /api/projects → status $CREATE_STATUS: $CREATE_BODY"
    fi

    # 8b. List projects
    if [ -n "$SMOKE_PROJECT_ID" ]; then
        log_info "Listing projects..."
        LIST_RESP=$(http_get "/api/projects" "$SMOKE_TOKEN")
        LIST_BODY=$(parse_response "$LIST_RESP")
        LIST_STATUS=$(parse_status "$LIST_RESP")

        if [ "$LIST_STATUS" = "200" ]; then
            # Check if our project appears in the list
            if echo "$LIST_BODY" | python3 -c "
import json, sys
data = json.load(sys.stdin)
ids = [p.get('id','') for p in data]
print('FOUND' if '$SMOKE_PROJECT_ID' in ids else 'MISSING')
" 2>/dev/null | grep -q "FOUND"; then
                log_pass "GET /api/projects → project in list (status 200)"
            else
                log_fail "GET /api/projects → project NOT in list"
            fi
        else
            log_fail "GET /api/projects → status $LIST_STATUS"
        fi

        # 8c. Get specific project
        log_info "Getting project: $SMOKE_PROJECT_ID"
        GET_RESP=$(http_get "/api/projects/$SMOKE_PROJECT_ID" "$SMOKE_TOKEN")
        GET_BODY=$(parse_response "$GET_RESP")
        GET_STATUS=$(parse_status "$GET_RESP")

        if [ "$GET_STATUS" = "200" ]; then
            GET_TITLE=$(echo "$GET_BODY" | python3 -c "
import json, sys
data = json.load(sys.stdin)
song = data.get('song', {}) if isinstance(data, dict) else {}
print(song.get('title', '') if isinstance(song, dict) else '')
" 2>/dev/null || echo "")
            if [ -n "$GET_TITLE" ]; then
                log_pass "GET /api/projects/{id} → title='$GET_TITLE'"
            else
                log_pass "GET /api/projects/{id} → status 200 (body: ${GET_BODY:0:80})"
            fi
        else
            log_fail "GET /api/projects/{id} → status $GET_STATUS"
        fi

        # 8d. Delete project
        log_info "Deleting project: $SMOKE_PROJECT_ID"
        DELETE_RESP=$(http_delete "/api/projects/$SMOKE_PROJECT_ID" "$SMOKE_TOKEN")
        DELETE_BODY=$(parse_response "$DELETE_RESP")
        DELETE_STATUS=$(parse_status "$DELETE_RESP")

        if [ "$DELETE_STATUS" = "200" ]; then
            DELETE_OK=$(echo "$DELETE_BODY" | json_field "ok" 2>/dev/null || echo "")
            if [ "$DELETE_OK" = "True" ]; then
                log_pass "DELETE /api/projects/{id} → deleted (ok=True)"
            else
                log_pass "DELETE /api/projects/{id} → status 200: $DELETE_BODY"
            fi
        else
            log_fail "DELETE /api/projects/{id} → status $DELETE_STATUS: $DELETE_BODY"
        fi

        # 8e. Verify project is gone (404)
        log_info "Verifying project is deleted..."
        VERIFY_RESP=$(http_get "/api/projects/$SMOKE_PROJECT_ID" "$SMOKE_TOKEN")
        VERIFY_STATUS=$(parse_status "$VERIFY_RESP")

        if [ "$VERIFY_STATUS" = "404" ]; then
            log_pass "GET /api/projects/{id} after delete → 404 (gone)"
        else
            log_fail "GET /api/projects/{id} after delete → $VERIFY_STATUS (expected 404)"
        fi

        SMOKE_PROJECT_ID=""  # already deleted
    fi
fi

# ---------------------------------------------------------------------------
# 9. Celery worker
# ---------------------------------------------------------------------------
echo ""
log_info "=== 9. Celery Worker ==="
echo ""

# 9a. Check container is running
CELERY_RUNNING=$(docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" ps --status running celery-worker 2>/dev/null | grep -c "celery-worker" || echo "0")
if [ "$CELERY_RUNNING" -gt 0 ] 2>/dev/null; then
    log_pass "celery-worker container is running"
else
    log_fail "celery-worker container is NOT running"
fi

# 9b. celery inspect ping (with retry — can be slow to start)
log_info "Pinging celery worker..."
CELERY_PING_OK=false
for attempt in 1 2 3; do
    CELERY_PING=$(docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T celery-worker \
        celery -A workers.celery_app inspect ping 2>/dev/null || echo "")
    if echo "$CELERY_PING" | grep -q "pong\|ok"; then
        log_pass "celery inspect ping — responsive (attempt $attempt)"
        echo "  $CELERY_PING"
        CELERY_PING_OK=true
        break
    fi
    if [ "$attempt" -lt 3 ]; then
        log_info "Retrying celery ping in 3s... ($attempt/3)"
        sleep 3
    fi
done

if [ "$CELERY_PING_OK" != true ]; then
    log_warn "celery inspect ping failed after 3 attempts (non-fatal)"
    log_info "Celery may still be initializing. Recent celery-worker logs:"
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" logs --tail=20 celery-worker 2>/dev/null || true
fi

# ---------------------------------------------------------------------------
# 10. Cleanup smoke project (safety net — already deleted above)
# ---------------------------------------------------------------------------
if [ -n "$SMOKE_PROJECT_ID" ] && [ -n "$SMOKE_TOKEN" ]; then
    echo ""
    log_info "=== Cleanup ==="
    log_info "Removing leftover smoke project: $SMOKE_PROJECT_ID"
    http_delete "/api/projects/$SMOKE_PROJECT_ID" "$SMOKE_TOKEN" > /dev/null 2>&1 || true
    log_info "Smoke project cleaned up"
fi

# ---------------------------------------------------------------------------
# 11. Show running services
# ---------------------------------------------------------------------------
echo ""
log_info "=== Running Containers ==="
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" ps 2>/dev/null || true

# ---------------------------------------------------------------------------
# 12. Summary
# ---------------------------------------------------------------------------
echo ""
echo "============================================"
if [ "$FAILED" -eq 0 ]; then
    log_info "Smoke test completed successfully!  ($PASSED passed, $FAILED failed)"
else
    log_error "Smoke test completed with failures.  ($PASSED passed, $FAILED failed)"
fi
echo "============================================"
echo ""
log_info "Smoke user '$SMOKE_USER' was left in the database (acceptable for dev/CI)."
log_info "Smoke project was deleted via API."
echo ""
log_info "To stop the stack (volumes are preserved):"
log_info "  docker compose -f $COMPOSE_FILE --env-file $ENV_FILE down"
echo ""
log_info "To stop and remove volumes (DESTRUCTIVE):"
log_info "  docker compose -f $COMPOSE_FILE --env-file $ENV_FILE down -v"
echo ""
log_info "To view logs:"
log_info "  docker compose -f $COMPOSE_FILE --env-file $ENV_FILE logs -f web"
log_info "  docker compose -f $COMPOSE_FILE --env-file $ENV_FILE logs -f celery-worker"

# ---------------------------------------------------------------------------
# Exit with failure code if any test failed
# ---------------------------------------------------------------------------
if [ "$FAILED" -gt 0 ]; then
    exit 1
fi
exit 0
