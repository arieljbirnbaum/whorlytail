# Shared SSH helpers for preview host scripts. Source this file; do not run it.
# Required in the environment: SSH_HOST, SSH_USER, SSH_PORT, SSH_IDENTITY_FILE,
# SSH_KNOWN_HOSTS_FILE. Every value is checked; none is filled in here.

preview_require_ssh() {
  local name
  for name in SSH_HOST SSH_USER SSH_PORT SSH_IDENTITY_FILE SSH_KNOWN_HOSTS_FILE; do
    if [ -z "${!name-}" ]; then
      echo "${0##*/}: $name is required" >&2
      exit 2
    fi
  done
  case $SSH_PORT in
    ''|*[!0-9]*)
      echo "${0##*/}: SSH_PORT must be a number" >&2
      exit 2
      ;;
  esac
  if [ ! -s "$SSH_IDENTITY_FILE" ]; then
    echo "${0##*/}: SSH_IDENTITY_FILE is missing or empty" >&2
    exit 2
  fi
  if [ ! -s "$SSH_KNOWN_HOSTS_FILE" ]; then
    echo "${0##*/}: SSH_KNOWN_HOSTS_FILE is missing or empty" >&2
    exit 2
  fi
}

preview_ssh() {
  preview_require_ssh
  ssh \
    -i "$SSH_IDENTITY_FILE" \
    -o "UserKnownHostsFile=$SSH_KNOWN_HOSTS_FILE" \
    -o StrictHostKeyChecking=yes \
    -o IdentitiesOnly=yes \
    -o BatchMode=yes \
    -o ConnectTimeout=20 \
    -o ServerAliveInterval=15 \
    -o ServerAliveCountMax=4 \
    -p "$SSH_PORT" \
    "$SSH_USER@$SSH_HOST" \
    "$@"
}

# Copy one local file to a remote path by streaming stdin (no scp). Overwrites.
preview_ssh_put() {
  local local_path=$1
  local remote_path=$2
  if [ ! -f "$local_path" ]; then
    echo "${0##*/}: missing local file $local_path" >&2
    exit 2
  fi
  case $remote_path in
    /tmp/whorlytail-preview-verify/*) ;;
    *)
      echo "${0##*/}: remote path must be under /tmp/whorlytail-preview-verify/" >&2
      exit 2
      ;;
  esac
  preview_ssh "mkdir -p /tmp/whorlytail-preview-verify && cat > $(printf '%q' "$remote_path")" < "$local_path"
}

preview_require_service() {
  local name
  for name in SERVICE_USER ENV_FILE BINARY_PATH; do
    if [ -z "${!name-}" ]; then
      echo "${0##*/}: $name is required" >&2
      exit 2
    fi
    case ${!name} in
      /*) ;;
      *)
        if [ "$name" = "SERVICE_USER" ]; then
          continue
        fi
        echo "${0##*/}: $name must be an absolute path" >&2
        exit 2
        ;;
    esac
  done
  case $ENV_FILE in
    /*) ;;
    *)
      echo "${0##*/}: ENV_FILE must be an absolute path" >&2
      exit 2
      ;;
  esac
  case $BINARY_PATH in
    /*) ;;
    *)
      echo "${0##*/}: BINARY_PATH must be an absolute path" >&2
      exit 2
      ;;
  esac
}
