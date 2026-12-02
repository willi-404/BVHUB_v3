#!/usr/bin/env bash
set -Eeuo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pb_dir="$repo_root/pocketbase"
binary="$pb_dir/pocketbase"
port="${PB_TEST_PORT:-18101}"
[[ "$port" =~ ^[0-9]+$ ]] || { printf 'PB_TEST_PORT must be numeric\n' >&2; exit 1; }
[[ "$port" != "8090" ]] || { printf 'The legacy PocketBase port is not valid for integration tests\n' >&2; exit 1; }
command -v curl >/dev/null || { printf 'Missing required command: curl\n' >&2; exit 1; }
command -v node >/dev/null || { printf 'Missing required command: node\n' >&2; exit 1; }
[[ -x "$binary" ]] || "$repo_root/scripts/setup-pocketbase.sh"

data_dir="$(mktemp -d "${TMPDIR:-/tmp}/bvhub-pocketbase-test.XXXXXX")"
server_pid=""
feed_pid=""
cleanup() {
  if [[ -n "$server_pid" ]] && kill -0 "$server_pid" 2>/dev/null; then kill "$server_pid" 2>/dev/null || true; wait "$server_pid" 2>/dev/null || true; fi
  if [[ -n "$feed_pid" ]] && kill -0 "$feed_pid" 2>/dev/null; then kill "$feed_pid" 2>/dev/null || true; wait "$feed_pid" 2>/dev/null || true; fi
  rm -rf "$data_dir"
}
trap cleanup EXIT INT TERM

test_email="integration-superuser-$(date +%s)@example.test"
test_password='Integration-Test-Password-12!'
health_url="http://127.0.0.1:$port/api/health"
feed_port=$((port + 1))
feed_zh_url="http://127.0.0.1:$feed_port/zh/posts/index.xml"
feed_de_url="http://127.0.0.1:$feed_port/de/posts/index.xml"
[[ "$feed_port" -le 65535 ]] || { printf 'PB_TEST_PORT is too high for the news fixture port\n' >&2; exit 1; }
node "$repo_root/scripts/news-feed-fixture.mjs" "$feed_port" >"$data_dir/news-feed-server.log" 2>&1 &
feed_pid=$!
for _ in $(seq 1 60); do curl --fail --silent "$feed_zh_url" >/dev/null 2>&1 && curl --fail --silent "$feed_de_url" >/dev/null 2>&1 && break; sleep 0.25; done
curl --fail --silent "$feed_zh_url" >/dev/null
curl --fail --silent "$feed_de_url" >/dev/null
export BVHUB_NEWS_FEED_ZH_URL="$feed_zh_url"
export BVHUB_NEWS_FEED_DE_URL="$feed_de_url"
start_server() {
  local log_path="$1"
  local migrations_path="${2:-$pb_dir/pb_migrations}"
  (cd "$pb_dir" && "$binary" serve --http="127.0.0.1:$port" --dir="$data_dir" --migrationsDir="$migrations_path" --hooksDir="$pb_dir/pb_hooks") >"$log_path" 2>&1 &
  server_pid=$!
  for _ in $(seq 1 60); do curl --fail --silent "$health_url" >/dev/null 2>&1 && break; sleep 0.25; done
  curl --fail --silent "$health_url" >/dev/null
}
stop_server() {
  if [[ -n "$server_pid" ]] && kill -0 "$server_pid" 2>/dev/null; then kill "$server_pid" 2>/dev/null || true; wait "$server_pid" 2>/dev/null || true; fi
  server_pid=""
}

legacy_migrations="$data_dir/legacy_migrations"
full_migrations="$data_dir/full_migrations"
mkdir -p "$legacy_migrations"
mkdir -p "$full_migrations"
for migration in "$pb_dir"/pb_migrations/*.js; do
  cp "$migration" "$full_migrations/"
  case "$(basename "$migration")" in
    1790400000_add_event_guest_fee.js|1790400010_create_payments.js|1790400020_relax_payment_purpose.js|1790500000_normalize_user_emails.js|1790900000_user_deletion.js|1790900010_deleted_participant_public_name.js|179210*.js|179220*.js) continue ;;
  esac
  cp "$migration" "$legacy_migrations/"
done
(cd "$pb_dir" && "$binary" migrate up --dir="$data_dir" --migrationsDir="$legacy_migrations" --hooksDir="$pb_dir/pb_hooks") >/dev/null
(cd "$pb_dir" && "$binary" superuser create "$test_email" "$test_password" --dir="$data_dir") >/dev/null
start_server "$data_dir/legacy-server.log" "$legacy_migrations"
PB_TEST_STAGE_LEGACY=1 \
PB_TEST_URL="http://127.0.0.1:$port" \
PB_TEST_SUPERUSER_EMAIL="$test_email" \
PB_TEST_SUPERUSER_PASSWORD="$test_password" \
node "$repo_root/scripts/pocketbase-integration.mjs"
stop_server
(cd "$pb_dir" && "$binary" migrate up --dir="$data_dir" --migrationsDir="$full_migrations" --hooksDir="$pb_dir/pb_hooks") >/dev/null
start_server "$data_dir/server.log" "$full_migrations"

PB_TEST_URL="http://127.0.0.1:$port" \
PB_TEST_SUPERUSER_EMAIL="$test_email" \
PB_TEST_SUPERUSER_PASSWORD="$test_password" \
PB_TEST_SERVER_LOG="$data_dir/server.log" \
node "$repo_root/scripts/pocketbase-integration.mjs"

printf 'PocketBase integration tests passed on 127.0.0.1:%s\n' "$port"
