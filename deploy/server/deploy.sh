#!/usr/bin/env bash
# Install a whorlytail-server binary and restart its service.
#   deploy/server/deploy.sh path/to/whorlytail-server SHA256
# SHA256 is the checksum published with the binary. The binary is checked against it
# here and again on the host after it is copied. Nothing is installed on a mismatch.
# The binary it replaces is kept beside it, named with the first 8 hex digits of its
# sha256. The deploy stops before installing anything if the accounts database holds
# accounts that the new schema could not take over (refuse-old-schema-with-accounts.py).
# Every host, path, and service setting is an environment variable. None is filled in here.
set -euo pipefail

if [ "$#" -ne 2 ]; then
  echo "usage: deploy.sh path/to/whorlytail-server SHA256" >&2
  exit 2
fi

binary=$1
expected=$2
here=$(cd "$(dirname "$0")" && pwd)
# Optional override so preview can install deploy/preview/config.yaml (log mail, preview
# appOrigin) instead of this directory's production config.yaml.
config_source=${WHORLYTAIL_CONFIG_SOURCE:-$here/config.yaml}
if [ ! -f "$config_source" ]; then
  echo "deploy.sh: config source $config_source is missing" >&2
  exit 2
fi

# The key material stays in the identity file. It is never written to the host's env file.
unset SSH_PRIVATE_KEY

if [[ ! $expected =~ ^[0-9a-f]{64}$ ]]; then
  echo "deploy.sh: SHA256 must be 64 lowercase hex digits" >&2
  exit 2
fi

actual=$(sha256sum "$binary" | cut -d ' ' -f 1)
if [ "$actual" != "$expected" ]; then
  echo "deploy.sh: $binary has sha256 $actual, not the expected $expected" >&2
  exit 1
fi

require() {
  local name=$1
  local kind=$2
  if [ -z "${!name-}" ]; then
    echo "deploy.sh: $name is required" >&2
    exit 2
  fi
  local value=${!name}
  case $value in
    *$'\n'*)
      echo "deploy.sh: $name must be a single line" >&2
      exit 2
      ;;
  esac
  case $kind in
    line) ;;
    token)
      case $value in
        *[[:space:]]*)
          echo "deploy.sh: $name must not contain whitespace" >&2
          exit 2
          ;;
      esac
      ;;
    path)
      case $value in
        /*) ;;
        *)
          echo "deploy.sh: $name must be an absolute path" >&2
          exit 2
          ;;
      esac
      case $value in
        *[[:space:]]*)
          echo "deploy.sh: $name must not contain whitespace" >&2
          exit 2
          ;;
      esac
      ;;
    paths)
      local part
      local -a parts
      read -r -a parts <<< "$value"
      if [ "${#parts[@]}" -eq 0 ]; then
        echo "deploy.sh: $name is required" >&2
        exit 2
      fi
      for part in "${parts[@]}"; do
        case $part in
          /*) ;;
          *)
            echo "deploy.sh: $name must be absolute paths" >&2
            exit 2
            ;;
        esac
      done
      ;;
    *)
      echo "deploy.sh: internal error: $kind" >&2
      exit 2
      ;;
  esac
  export "$name"
}

require SSH_HOST token
require SSH_USER token
require SSH_PORT token
require SSH_IDENTITY_FILE path
require SSH_KNOWN_HOSTS_FILE path
require SERVICE_USER token
require SERVICE_GROUP token
require SERVICE_NAME token
require APP_DIR path
require BIN_DIR path
require BINARY_PATH path
require ENV_DIR path
require ENV_FILE path
require SYSTEMD_UNIT path
require SERVICE_REQUIRES line
require SERVICE_AFTER line
require SERVICE_REQUIRES_MOUNTS paths
require SERVICE_READ_WRITE_PATHS paths
require WHORLYTAIL_PORT token
require WHORLYTAIL_ACCOUNTS_DB path
require WHORLYTAIL_TENANTS_DIR path
require WHORLYTAIL_SERVER_NAME token
require WHORLYTAIL_ALLOWED_ORIGIN token
require WHORLYTAIL_CONFIG path

if [[ ! $SSH_PORT =~ ^[0-9]+$ ]]; then
  echo "deploy.sh: SSH_PORT must be a number" >&2
  exit 2
fi
if [[ ! $WHORLYTAIL_PORT =~ ^[0-9]+$ ]]; then
  echo "deploy.sh: WHORLYTAIL_PORT must be a number" >&2
  exit 2
fi
case $SSH_HOST in
  -*)
    echo "deploy.sh: SSH_HOST must not start with -" >&2
    exit 2
    ;;
esac
case $SSH_USER in
  -*)
    echo "deploy.sh: SSH_USER must not start with -" >&2
    exit 2
    ;;
esac

if [ "$(dirname "$BINARY_PATH")" != "$BIN_DIR" ]; then
  echo "deploy.sh: BIN_DIR must be the directory that contains BINARY_PATH" >&2
  exit 2
fi
if [ "$(dirname "$WHORLYTAIL_CONFIG")" != "$APP_DIR" ]; then
  echo "deploy.sh: APP_DIR must be the directory that contains WHORLYTAIL_CONFIG" >&2
  exit 2
fi
if [ "$(dirname "$ENV_FILE")" != "$ENV_DIR" ]; then
  echo "deploy.sh: ENV_DIR must be the directory that contains ENV_FILE" >&2
  exit 2
fi
unit_base=$(basename "$SYSTEMD_UNIT")
if [ "$unit_base" != "$SERVICE_NAME" ] && [ "$unit_base" != "$SERVICE_NAME.service" ]; then
  echo "deploy.sh: SYSTEMD_UNIT must be named $SERVICE_NAME or $SERVICE_NAME.service" >&2
  exit 2
fi

if [ ! -s "$SSH_IDENTITY_FILE" ]; then
  echo "deploy.sh: SSH_IDENTITY_FILE is missing or empty" >&2
  exit 2
fi
if [ ! -s "$SSH_KNOWN_HOSTS_FILE" ]; then
  echo "deploy.sh: SSH_KNOWN_HOSTS_FILE is missing or empty" >&2
  exit 2
fi

placeholder_names=WHORLYTAIL_PORT,WHORLYTAIL_ACCOUNTS_DB,WHORLYTAIL_TENANTS_DIR,WHORLYTAIL_SERVER_NAME,WHORLYTAIL_ALLOWED_ORIGIN,WHORLYTAIL_CONFIG,SERVICE_USER,SERVICE_GROUP,SERVICE_REQUIRES,SERVICE_AFTER,SERVICE_REQUIRES_MOUNTS,SERVICE_READ_WRITE_PATHS,ENV_FILE,BINARY_PATH

fill() {
  local src=$1
  local dest=$2
  awk -v allowed="$placeholder_names" '
    BEGIN {
      count = split(allowed, list, ",")
      for (i = 1; i <= count; i++) permitted[list[i]] = 1
    }
    {
      line = $0
      while (match(line, /@[A-Z0-9_]+@/)) {
        token = substr(line, RSTART + 1, RLENGTH - 2)
        if (!(token in permitted)) {
          printf "deploy.sh: unexpected placeholder @%s@ in the template\n", token > "/dev/stderr"
          exit 2
        }
        value = ENVIRON[token]
        if (value == "") {
          printf "deploy.sh: template placeholder @%s@ is empty\n", token > "/dev/stderr"
          exit 2
        }
        if (value ~ /@/) {
          printf "deploy.sh: %s must not contain @\n", token > "/dev/stderr"
          exit 2
        }
        line = substr(line, 1, RSTART - 1) value substr(line, RSTART + RLENGTH)
      }
      print line
    }
  ' "$src" > "$dest"
}

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
fill "$here/server.env.template" "$work/server.env"
fill "$here/whorlytail-server.service.template" "$work/whorlytail-server.service"
chmod 600 "$work/server.env"

EXPECTED_SHA256=$expected
{
  for name in \
    EXPECTED_SHA256 \
    BINARY_PATH \
    APP_DIR \
    BIN_DIR \
    SERVICE_GROUP \
    SERVICE_USER \
    SERVICE_NAME \
    WHORLYTAIL_CONFIG \
    WHORLYTAIL_ACCOUNTS_DB \
    WHORLYTAIL_TENANTS_DIR \
    ENV_DIR \
    ENV_FILE \
    SYSTEMD_UNIT
  do
    printf '%s=%q\n' "$name" "${!name}"
  done
} > "$work/deploy.vars"
chmod 600 "$work/deploy.vars"

target="${SSH_USER}@${SSH_HOST}"
ssh_common=(
  -i "$SSH_IDENTITY_FILE"
  -o "UserKnownHostsFile=$SSH_KNOWN_HOSTS_FILE"
  -o StrictHostKeyChecking=yes
  -o IdentitiesOnly=yes
  -o BatchMode=yes
  -o ConnectTimeout=20
)

scp "${ssh_common[@]}" -P "$SSH_PORT" -q "$binary" "$target:/tmp/whorlytail-server.new"
scp "${ssh_common[@]}" -P "$SSH_PORT" -q "$work/whorlytail-server.service" "$target:/tmp/whorlytail-server.service"
scp "${ssh_common[@]}" -P "$SSH_PORT" -q "$work/server.env" "$target:/tmp/whorlytail-server.env"
scp "${ssh_common[@]}" -P "$SSH_PORT" -q "$config_source" "$target:/tmp/whorlytail-config.yaml"
scp "${ssh_common[@]}" -P "$SSH_PORT" -q "$here/refuse-old-schema-with-accounts.py" "$target:/tmp/whorlytail-refuse-old-schema.py"
scp "${ssh_common[@]}" -P "$SSH_PORT" -q "$work/deploy.vars" "$target:/tmp/whorlytail-deploy.vars"

ssh "${ssh_common[@]}" -p "$SSH_PORT" "$target" sudo -n bash -euo pipefail -s <<'REMOTE'
. /tmp/whorlytail-deploy.vars
live=$BINARY_PATH
trap 'rm -f /tmp/whorlytail-server.new /tmp/whorlytail-server.service /tmp/whorlytail-server.env /tmp/whorlytail-config.yaml /tmp/whorlytail-refuse-old-schema.py /tmp/whorlytail-deploy.vars' EXIT
chmod 600 /tmp/whorlytail-server.env /tmp/whorlytail-deploy.vars

# What arrived is what was checked.
arrived=$(sha256sum /tmp/whorlytail-server.new | cut -d ' ' -f 1)
if [ "$arrived" != "$EXPECTED_SHA256" ]; then
  echo "deploy.sh: the copy on the host has sha256 $arrived, not $EXPECTED_SHA256; nothing was installed" >&2
  exit 1
fi

# Nothing below runs if the database could not be taken over.
if [ -e "$WHORLYTAIL_ACCOUNTS_DB" ]; then
  sudo -n -u "$SERVICE_USER" python3 /tmp/whorlytail-refuse-old-schema.py "$WHORLYTAIL_ACCOUNTS_DB"
fi

# The binary being replaced stays, named by its checksum, so that a rollback is a copy.
if [ -e "$live" ]; then
  previous=$live.prev-$(sha256sum "$live" | cut -c 1-8)
  [ -e "$previous" ] || cp -p "$live" "$previous"
  echo "previous binary kept as $previous"
fi

# The service user may read and run its code but not change it.
install -d -o root -g "$SERVICE_GROUP" -m 0750 "$APP_DIR" "$BIN_DIR"
install -o root -g root -m 0755 /tmp/whorlytail-server.new "$live"
# The settings file is committed, so the repo's copy is the live one and is replaced every time.
install -o root -g "$SERVICE_GROUP" -m 0640 /tmp/whorlytail-config.yaml "$WHORLYTAIL_CONFIG"

# An existing directory keeps its mode: it may hold other root-only files.
[ -d "$ENV_DIR" ] || install -d -o root -g root -m 0700 "$ENV_DIR"
# Keep an existing env file. It is the live configuration.
if [ ! -e "$ENV_FILE" ]; then
  install -o root -g "$SERVICE_GROUP" -m 0640 /tmp/whorlytail-server.env "$ENV_FILE"
else
  # Variables added to the template since the file was made are appended with the
  # template's value. Existing values are never changed.
  while IFS= read -r line; do
    case $line in
      [A-Z]*=*)
        key=${line%%=*}
        grep -q "^$key=" "$ENV_FILE" || printf '%s\n' "$line" >> "$ENV_FILE"
        ;;
    esac
  done < /tmp/whorlytail-server.env
fi

install -d -o "$SERVICE_USER" -g "$SERVICE_GROUP" -m 0750 "$WHORLYTAIL_TENANTS_DIR"
install -o root -g root -m 0644 /tmp/whorlytail-server.service "$SYSTEMD_UNIT"

systemctl daemon-reload
systemctl enable "$SERVICE_NAME"
systemctl restart "$SERVICE_NAME"
sleep 2
systemctl --no-pager --lines=5 status "$SERVICE_NAME" || true
installed=$(sha256sum "$live" | cut -d ' ' -f 1)
echo "installed $live sha256 $installed"
if ! systemctl is-active --quiet "$SERVICE_NAME"; then
  echo "deploy.sh: $SERVICE_NAME is not running after the restart; see journalctl -u $SERVICE_NAME" >&2
  if [ -n "${previous-}" ]; then
    echo "deploy.sh: to go back, copy $previous over $live and restart" >&2
  else
    echo "deploy.sh: there was no previous binary to copy back" >&2
  fi
  exit 1
fi
REMOTE
