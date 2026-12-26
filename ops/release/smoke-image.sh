#!/usr/bin/env bash
set -euo pipefail

image=${1:?Supply the locally built smoke image}
test "$(docker image inspect --format '{{.Config.User}}' "$image")" = node
container=$(docker run --detach --read-only --memory 512m --cpus 0.5 \
  --publish 127.0.0.1::10000 \
  -e PUBLIC_ORIGIN=https://genie.example.test \
  -e SUPABASE_URL=https://auth.example.test \
  -e SUPABASE_PUBLISHABLE_KEY=sb_publishable_release_smoke \
  -e DATABASE_URL='postgresql://twiggy_runtime:inert@127.0.0.1:1/twiggy_release?sslmode=verify-full' \
  -e MCP_URL=http://127.0.0.1:10000/mcp \
  -e MODEL_PROVIDER=gemini -e MODEL_ID=gemini-3.5-flash-lite \
  -e MODEL_FALLBACK_PROVIDER=groq -e MODEL_FALLBACK_ID=openai/gpt-oss-120b \
  -e GOOGLE_GENERATIVE_AI_API_KEY=inert -e GROQ_API_KEY=inert \
  -e CHAT_DAILY_TOKEN_CAP=20000 -e CHAT_DAILY_SPEND_MICROUSD=20000 \
  -e CHAT_PROVIDER_DAILY_TOKEN_CAP=10096 -e CHAT_PROVIDER_DAILY_REQUEST_CAP=1 \
  -e CHAT_FALLBACK_DAILY_TOKEN_CAP=3800 -e CHAT_FALLBACK_DAILY_REQUEST_CAP=1 \
  -e CHAT_INPUT_MICROUSD_PER_MILLION=300000 -e CHAT_OUTPUT_MICROUSD_PER_MILLION=2500000 \
  -e CHAT_FALLBACK_INPUT_MICROUSD_PER_MILLION=330000 -e CHAT_FALLBACK_OUTPUT_MICROUSD_PER_MILLION=710000 \
  "$image")
cleanup() {
  local status=$?
  if ((status)); then docker logs "$container" >&2; fi
  docker rm -f "$container" > /dev/null
}
trap cleanup EXIT
base=http://$(docker port "$container" 10000/tcp)
for ((attempt=0; attempt<30; attempt++)); do
  if curl --silent --fail --max-time 2 "$base/healthz" > /dev/null; then break; fi
  sleep 1
done
status() { curl --silent --max-time 5 --output /dev/null --write-out '%{http_code}' "$@"; }
test "$(status "$base/healthz")" = 200
test "$(status "$base/readyz")" = 503
test "$(status "$base/")" = 200
test "$(status -H 'Host: genie.example.test' "$base/mcp")" = 401
test "$(status -H 'Host: other.example.test' "$base/mcp")" = 403
test "$(status -H 'Host: genie.example.test' -H 'Origin: https://other.example.test' "$base/mcp")" = 403
docker exec "$container" sh -ec 'test ! -e /app/dataset && test ! -e /app/apps/web/src && test ! -e /app/packages/contracts/src/fixtures'
docker stop --time 10 "$container" >/dev/null
test "$(docker inspect --format '{{.State.ExitCode}}' "$container")" = 0
printf '%s\n' 'Image HTTP, SPA, host and origin guards, non-root user and graceful exit passed'
