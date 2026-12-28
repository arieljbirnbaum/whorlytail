#!/usr/bin/env bash
# The preview of one image tag in Dokploy.
#   deploy/preview/dokploy-preview.sh configured   print configured=true or configured=false
#   deploy/preview/dokploy-preview.sh deploy TAG   create or update it, and print its https:// origin
#   deploy/preview/dokploy-preview.sh remove TAG   delete it, if there is one
#   deploy/preview/dokploy-preview.sh tags   print the tag of every pull request that has one
# The settings below come from the environment. The secret ones never reach argv or the log.
set -euo pipefail

settings=(DOKPLOY_URL DOKPLOY_PREVIEW_APPLICATION_ID DOKPLOY_API_KEY CF_ACCESS_CLIENT_ID CF_ACCESS_CLIENT_SECRET)

die() {
  echo "dokploy-preview.sh: $1" >&2
  exit 1
}

usage() {
  echo "usage: dokploy-preview.sh configured | deploy TAG | remove TAG | tags" >&2
  exit 2
}

missing=()
for name in "${settings[@]}"; do
  if [ -z "${!name-}" ]; then
    missing+=("$name")
  fi
done

case ${1-} in
  configured)
    [ "$#" -eq 1 ] || usage
    if [ "${#missing[@]}" -eq 0 ]; then
      echo "configured=true"
    else
      echo "configured=false"
      echo "::notice title=Dokploy step skipped::Not set in GitHub: ${missing[*]}. See deploy/preview/README.md." >&2
    fi
    exit
    ;;
  deploy|remove)
    [ "$#" -eq 2 ] || usage
    if [[ ! $2 =~ ^pr-[1-9][0-9]*$ ]]; then
      die "TAG must be pr-<number>"
    fi
    ;;
  tags) [ "$#" -eq 1 ] || usage ;;
  *) usage ;;
esac

action=$1
if [ "${#missing[@]}" -ne 0 ]; then
  die "not set: ${missing[*]}"
fi
if [[ ! $DOKPLOY_URL =~ ^https://[a-z0-9.-]+$ ]]; then
  die "DOKPLOY_URL must be https://host"
fi

umask 077
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cat > "$work/headers" <<HEADERS
CF-Access-Client-Id: $CF_ACCESS_CLIENT_ID
CF-Access-Client-Secret: $CF_ACCESS_CLIENT_SECRET
x-api-key: $DOKPLOY_API_KEY
Content-Type: application/json
HEADERS

# Leaves the answer in $work/answer. Cloudflare Access redirects a caller it does not know to a
# sign-in page, so anything but 200 is a failure.
call() {
  local procedure=$1
  shift
  local status
  status=$(curl --silent --show-error --max-time 60 --header "@$work/headers" \
    --output "$work/answer" --write-out '%{http_code}' "$@" "$DOKPLOY_URL/api/$procedure") \
    || die "could not reach $DOKPLOY_URL"
  if [ "$status" != "200" ]; then
    die "$procedure answered HTTP $status: $(jq -r '.message? // "no message"' "$work/answer" 2>/dev/null || echo "not JSON")"
  fi
  jq -e . "$work/answer" >/dev/null 2>&1 || die "$procedure did not answer with JSON"
}

post() {
  call "$1" --request POST --data "$2"
}

if [ "$action" = "deploy" ]; then
  tag=$2
  # Dokploy keeps one preview per application and tag. For a tag that has one, create deploys
  # that preview again, with the same address and volume.
  post previewDeployment.create \
    "$(jq -n --arg application "$DOKPLOY_PREVIEW_APPLICATION_ID" --arg tag "$tag" '{applicationId: $application, tag: $tag}')"
  # Dokploy names http:// here, because the tunnel in front of it is what ends TLS.
  url=$(jq -r '.url // ""' "$work/answer")
  if [[ ! $url =~ ^https?://([a-z0-9.-]+)/?$ ]]; then
    die "previewDeployment.create returned no usable url: $url"
  fi
  echo "https://${BASH_REMATCH[1]}"
  exit
fi

call previewDeployment.all --get --data-urlencode "applicationId=$DOKPLOY_PREVIEW_APPLICATION_ID"
if [ "$action" = "tags" ]; then
  jq -r '.[].imageTag | strings | select(test("^pr-[1-9][0-9]*$"))' "$work/answer"
  exit
fi

tag=$2
id=$(jq -r --arg tag "$tag" 'map(select(.imageTag == $tag))[0].previewDeploymentId // ""' "$work/answer")
if [ -z "$id" ]; then
  echo "no preview of $tag"
  exit
fi
post previewDeployment.delete "$(jq -n --arg id "$id" '{previewDeploymentId: $id}')"
echo "removed preview $id of $tag"
