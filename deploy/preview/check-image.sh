#!/usr/bin/env bash
# Run a preview image as Dokploy does, and check the site, the API and the kept data.
#   deploy/preview/check-image.sh IMAGE
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "usage: check-image.sh IMAGE" >&2
  exit 2
fi

image=$1
host=preview.whorlytail.test
container=
volume=
work=$(mktemp -d)
cleanup() {
  if [ -n "$container" ]; then
    docker rm --force "$container" >/dev/null
  fi
  if [ -n "$volume" ]; then
    docker volume rm "$volume" >/dev/null
  fi
  rm -rf "$work"
}
trap cleanup EXIT

die() {
  echo "check-image.sh: $1" >&2
  if [ -n "$container" ]; then
    docker logs "$container" >&2
  fi
  exit 1
}

start() {
  container=$(docker run --detach --env "DOKPLOY_DEPLOY_URL=$host" --volume "$volume:/data" --publish 127.0.0.1::8080 "$image")
  base=http://$(docker port "$container" 8080/tcp)
  for _ in $(seq 1 60); do
    if [ "$(docker inspect --format '{{.State.Health.Status}}' "$container")" = "healthy" ]; then
      return
    fi
    sleep 1
  done
  die "the container did not become healthy"
}

# Stops the container as an update does, and expects it to end by itself without an error.
stop() {
  docker stop --time 20 "$container" >/dev/null
  code=$(docker inspect --format '{{.State.ExitCode}}' "$container")
  [ "$code" = "0" ] || die "the stopped container exited with $code"
  docker rm "$container" >/dev/null
  container=
}

# expect STATUS PATH [CURL_ARGUMENT...]: leaves the body and the headers in $work.
expect() {
  local want=$1 path=$2 got
  shift 2
  got=$(curl --silent --show-error --output "$work/body" --dump-header "$work/headers" --write-out '%{http_code}' "$@" "$base$path")
  [ "$got" = "$want" ] || die "$path answered HTTP $got, expected $want: $(head -c 300 "$work/body")"
}

if docker run --rm "$image" 2>"$work/refusal"; then
  die "a container without DOKPLOY_DEPLOY_URL started"
fi
grep -q 'DOKPLOY_DEPLOY_URL' "$work/refusal" || die "the refusal does not name DOKPLOY_DEPLOY_URL"

volume=$(docker volume create)
start

expect 204 /health
expect 200 /
grep -q '<div id="root">' "$work/body" || die "/ is not the client"
grep -qi '^cache-control: no-cache' "$work/headers" || die "/ may be cached"
cp "$work/body" "$work/index.html"
expect 200 /a/deep/link
cmp -s "$work/body" "$work/index.html" || die "a deep link is not the client"
asset=$(grep -o '/assets/[^"]*\.js' "$work/index.html" | head -n 1)
expect 200 "$asset"
grep -qi '^cache-control: .*immutable' "$work/headers" || die "$asset is not cached"
expect 404 /assets/missing.js
expect 200 /config.json
jq -e '.apiOrigin == ""' "$work/body" >/dev/null || die "the client does not call its own origin"
docker exec "$container" grep -rqF 'Simulated server' /srv/web/assets || die "the client is not a preview build"

json=(--header 'Content-Type: application/json')
own=(--header "Origin: https://$host")
account='{"profile":{"query":"account"}}'
expect 401 /query "${json[@]}" "${own[@]}" --data "$account"

docker exec "$container" whorlytail-preview issue-invite > "$work/invite"
jq -n --rawfile invite "$work/invite" '{account: {command: "signUp", username: "ada", password: "correct horse battery", timeZone: "Europe/Berlin", invite: ($invite | rtrimstr("\n")), deliverSessionAs: "cookie"}}' > "$work/sign-up"
expect 200 /rpc "${json[@]}" "${own[@]}" --data "@$work/sign-up"
session=$(sed -n 's/^[Ss]et-[Cc]ookie: \(__Host-session=[^;]*\);.*/\1/p' "$work/headers")
[ -n "$session" ] || die "sign-up set no session cookie"
expect 200 /query "${json[@]}" "${own[@]}" --header "Cookie: $session" --data "$account"
expect 403 /query "${json[@]}" --header 'Origin: https://other.whorlytail.test' --header "Cookie: $session" --data "$account"

expect 200 /rpc "${json[@]}" "${own[@]}" --header "Cookie: $session" --data '{"profile":{"command":"requestEmailChange","email":"ada@whorlytail.test"}}'
docker exec "$container" cat /data/mail.txt > "$work/mail"
link=$(grep -o "https://$host/app/?verify=[A-Za-z0-9_-]*" "$work/mail") || die "the mail has no verification link"
expect 302 "${link#"https://$host"}"
grep -qi '^location: /?api=live&verify=[a-z0-9_-]' "$work/headers" || die "a mailed link does not open the live page"

stop
start
expect 200 /query "${json[@]}" "${own[@]}" --header "Cookie: $session" --data "$account"
jq -e '.result.username == "ada"' "$work/body" >/dev/null || die "the account did not outlive its container"
stop
echo "preview image ok"
