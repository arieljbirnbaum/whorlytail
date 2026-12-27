#!/usr/bin/env bash
# Local checks of the pull request preview scripts. Changes nothing outside a temporary
# directory and needs no network. check-live.sh covers the parts that need a host.
set -euo pipefail

root=$(cd "$(dirname "$0")/../../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
# shellcheck source-path=SCRIPTDIR source=layout.sh
. "$root/deploy/preview/pr/layout.sh"

must_fail() {
  local label=$1
  shift
  if ("$@") 2>/dev/null; then
    echo "check.sh: $label was accepted" >&2
    exit 1
  fi
}

must_equal() {
  local label=$1
  local expected=$2
  local got=$3
  if [ "$got" != "$expected" ]; then
    printf 'check.sh: %s: expected\n%s\ngot\n%s\n' "$label" "$expected" "$got" >&2
    exit 1
  fi
}

for refused in "" 0 07 -1 1x "7 8" ../7 9999999999; do
  must_fail "pull request number '$refused'" require_pr_number "$refused"
done
require_pr_number 7

must_equal "the port of 7" 18007 "$(instance_port 7)"
must_equal "the port of 1000" 18000 "$(instance_port 1000)"
must_equal "the port of 1007" 18007 "$(instance_port 1007)"

must_equal "the route of 7" "location /r/pr-7/ {
    include /etc/whorlytail-preview-proxy/pull-request-route.conf;
    proxy_pass http://127.0.0.1:18007/;
}" "$(render_route 7)"

cat >"$work/server.env" <<'ENV'
# comment
WHORLYTAIL_PORT=8712
WHORLYTAIL_ACCOUNTS_DB=/srv/whorlytail-preview/data/accounts.sqlite
WHORLYTAIL_TENANTS_DIR=/srv/whorlytail-preview/data/tenants
WHORLYTAIL_SERVER_NAME=preview.test
WHORLYTAIL_ALLOWED_ORIGIN=https://preview.test
WHORLYTAIL_CONFIG=/srv/whorlytail-preview/app/config.yaml
ENV
must_equal "the settings of 7" "# comment
WHORLYTAIL_SERVER_NAME=preview.test
WHORLYTAIL_ALLOWED_ORIGIN=https://preview.test
WHORLYTAIL_PORT=18007
WHORLYTAIL_ACCOUNTS_DB=/srv/whorlytail-preview/prs/pr-7/data/accounts.sqlite
WHORLYTAIL_TENANTS_DIR=/srv/whorlytail-preview/prs/pr-7/data/tenants
WHORLYTAIL_CONFIG=/srv/whorlytail-preview/prs/pr-7/config.yaml" "$(render_instance_env 7 "$work/server.env")"

mkdir "$work/envs"
require_free_slot 7 "$work/envs"
for pr_number in 1 2 3 4 5 6 7; do
  : >"$work/envs/pr-$pr_number.env"
done
require_free_slot 8 "$work/envs"
must_fail "a port that another pull request has" require_free_slot 1007 "$work/envs"
: >"$work/envs/pr-8.env"
must_fail "a ninth pull request" require_free_slot 9 "$work/envs"
require_free_slot 8 "$work/envs"

# The preview unit differs from the server's only where an instance has to.
hardening() {
  sed -n '/^NoNewPrivileges=/,/^UMask=/p' "$1" | grep -v -e '^#' -e '^$' -e '^ReadWritePaths=' \
    -e '^TemporaryFileSystem=' -e '^BindReadOnlyPaths=' -e '^BindPaths=' -e '^PrivateTmp='
}
must_equal "the hardening of the instance unit" \
  "$(hardening "$root/deploy/server/whorlytail-server.service.template")" \
  "$(hardening "$root/deploy/preview/pr/$instance_unit")"

for file in "${host_files[@]}"; do
  if [ ! -f "$root/deploy/preview/pr/${file##*/}" ]; then
    echo "check.sh: layout.sh installs $file, which has no source here" >&2
    exit 1
  fi
done

must_equal "the filesystem of 7" "[Unit]
Description=Databases of the whorlytail preview server for pull request 7

[Mount]
What=/srv/whorlytail-preview/prs/pr-7/data.img
Where=/srv/whorlytail-preview/prs/pr-7/data
Type=ext4
Options=loop,nodev,nosuid,noexec" "$(render_data_mount 7)"

# systemd, nginx and nft cannot read layout.sh, so their files repeat its names.
must_have_line() {
  local file=$1
  local line=$2
  if ! sed 's/^[[:space:]]*//' "$root/deploy/preview/pr/$file" | grep -Fqx -- "$line"; then
    echo "check.sh: $file has no line '$line', which layout.sh asks for" >&2
    exit 1
  fi
}
must_have_line "$instance_unit" "User=$instance_user"
must_have_line "$instance_unit" "Group=$instance_user"
must_have_line "$instance_unit" "RequiresMountsFor=$(instance_dir %i)/data"
must_have_line "$instance_unit" "Requires=local-fs.target $firewall_service"
must_have_line "$instance_unit" "After=local-fs.target $firewall_service"
must_have_line "$instance_unit" "LogNamespace=$journal_namespace"
must_have_line "$instance_unit" "EnvironmentFile=$(instance_env %i)"
must_have_line "$instance_unit" "ExecStart=$(instance_binary %i) serve"
must_have_line "$instance_unit" "BindReadOnlyPaths=$(instance_dir %i)"
must_have_line "$instance_unit" "BindPaths=$(instance_dir %i)/data"
must_have_line "$instance_unit" "ReadWritePaths=$(instance_dir %i)/data"
must_have_line "$instance_unit" "Slice=$instance_slice"
must_have_line "$instance_unit" \
  "SocketBindAllow=ipv4:tcp:$first_instance_port-$((first_instance_port + instance_port_count - 1))"
must_have_line "$proxy_service" "ExecStart=/usr/sbin/nginx -e stderr -c $proxy_dir/nginx.conf"
must_have_line "$proxy_service" "ExecReload=/usr/sbin/nginx -t -q -e stderr -c $proxy_dir/nginx.conf"
must_have_line "$firewall_service" "ExecStart=/usr/sbin/nft -f $proxy_dir/firewall.nft"
must_have_line "$firewall_service" "ExecReload=/usr/sbin/nft -f $proxy_dir/firewall.nft"
must_have_line "$firewall_service" "ExecStop=/usr/sbin/nft delete table inet $firewall_table"
must_have_line firewall.nft "table inet $firewall_table {"
must_have_line firewall.nft "meta skuid \"$instance_user\" tcp flags syn / syn,ack reject with tcp reset"
must_have_line firewall.nft "meta skuid \"$instance_user\" meta l4proto != tcp reject"
must_have_line nginx.conf "listen 127.0.0.1:$public_port;"
must_have_line nginx.conf "proxy_pass http://127.0.0.1:$shared_port;"
must_have_line nginx.conf "include $routes_dir/pr-*.conf;"

sandbox=$(instance_sandbox 7 "$root/deploy/preview/pr/$instance_unit")
for setting in "User=$instance_user" "EnvironmentFile=$(instance_env 7)" "TemporaryFileSystem=/srv:ro" \
  "BindPaths=$(instance_dir 7)/data" PrivatePIDs=yes PrivateTmp=disconnected NoNewPrivileges=yes 'SystemCallFilter=~@privileged' UMask=0077; do
  if ! grep -Fqx -- "$setting" <<<"$sandbox"; then
    echo "check.sh: a command beside the server runs without '$setting'" >&2
    exit 1
  fi
done
must_equal "what such a command leaves out" "" "$(grep -E '^(Type|Exec|Restart|WantedBy)|%' <<<"$sandbox")"

# From here on, a copy of the scripts runs with stand-ins for the host, GitHub and Cloudflare.
mkdir "$work/deploy" "$work/bin" "$work/host"
cp -R "$root/deploy/preview" "$root/deploy/site" "$work/deploy/"
copy=$work/deploy/preview/pr
PATH=$work/bin:$PATH
export CHECK_WORK=$work

cat >"$copy/run-on-host.sh" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
cd "$CHECK_WORK/host"
case $1 in
  list) printf '%s\n' 3 4 ;;
  remove)
    echo "$2" >>"$CHECK_WORK/removed"
    echo removed=true
    ;;
  collect-sites) find . -name 'pr-*.tar.gz' -printf '%f\n' | tar -cf - --files-from=- ;;
  list-sites) find . -name 'pr-*.tar.gz' -printf '%f\n' | xargs -r sha256sum ;;
  *) exit 2 ;;
esac
STUB
cat >"$work/bin/gh" <<'STUB'
#!/usr/bin/env bash
case $2 in
  repos/owner/name/pulls/3) echo open ;;
  repos/owner/name/pulls/4) echo closed ;;
  *) exit 1 ;;
esac
STUB
chmod +x "$work/bin/gh"

must_equal "the report of a removal" removed=true "$("$copy/remove-closed.sh" owner/name)"
must_equal "the closed pull requests" 4 "$(cat "$work/removed")"
sed -i 's/echo closed/echo open/' "$work/bin/gh"
must_equal "the report without a removal" removed=false "$("$copy/remove-closed.sh" owner/name)"
must_fail "a repository that GitHub does not answer for" "$copy/remove-closed.sh" other/name

store_client() {
  local slug=$1
  local text=$2
  mkdir -p "$work/client-$slug"
  echo "$text" >"$work/client-$slug/index.html"
  WHORLYTAIL_API_ORIGIN=https://api.test/r/$slug WHORLYTAIL_SERVER_NAME=preview.test \
    "$root/web/write-config.sh" "$work/client-$slug/config.json"
  tar -C "$work/client-$slug" -czf "$work/host/$slug.tar.gz" .
}

# Keeps the last upload. During the first one, another pull request stores its client.
cat >"$work/deploy/site/pages-upload.sh" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
echo upload >>"$CHECK_WORK/uploads"
rm -rf "$CHECK_WORK/live"
cp -R "$2" "$CHECK_WORK/live"
if [ -e "$CHECK_WORK/late.tar.gz" ]; then
  mv "$CHECK_WORK/late.tar.gz" "$CHECK_WORK/host/pr-9.tar.gz"
fi
STUB

publish() {
  : >"$work/uploads"
  "$copy/publish-sites.sh" wrangler preview aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa "Publish" "$1" >/dev/null
}
mkdir "$work/no-extra"

publish "$work/no-extra"
must_equal "the redirects of an empty site" "" "$(cat "$work/live/_redirects")"

store_client pr-7 seven
store_client pr-12 twelve
publish "$work/no-extra"
must_equal "the first client" seven "$(cat "$work/live/r/pr-7/app/index.html")"
must_equal "the second client" twelve "$(cat "$work/live/r/pr-12/app/index.html")"
must_equal "the uploads" 1 "$(wc -l <"$work/uploads")"

store_client pr-9 nine
mv "$work/host/pr-9.tar.gz" "$work/late.tar.gz"
publish "$work/no-extra"
must_equal "the client stored during an upload" nine "$(cat "$work/live/r/pr-9/app/index.html")"
must_equal "the client that was already there" seven "$(cat "$work/live/r/pr-7/app/index.html")"
must_equal "the uploads after a change" 2 "$(wc -l <"$work/uploads")"

rm "$work/host/pr-7.tar.gz"
mkdir -p "$work/extra/a-branch"
echo branch >"$work/extra/a-branch/index.html"
WHORLYTAIL_API_ORIGIN=https://api.test WHORLYTAIL_SERVER_NAME=preview.test \
  "$root/web/write-config.sh" "$work/extra/a-branch/config.json"
publish "$work/extra"
must_equal "the slugs after a close, with a branch" "a-branch pr-12 pr-9 " \
  "$(find "$work/live/r" -mindepth 1 -maxdepth 1 -printf '%f\n' | LC_ALL=C sort | tr '\n' ' ')"

export SSH_PRIVATE_KEY=stand-in-key SSH_KNOWN_HOSTS=stand-in-hosts
with_ssh=$root/deploy/preview/with-ssh.sh
# shellcheck disable=SC2016 # the inner shell expands these
must_equal "what a command gets for SSH" "stand-in-key stand-in-hosts unset 600" "$("$with_ssh" bash -c \
  'echo "$(cat "$SSH_IDENTITY_FILE") $(cat "$SSH_KNOWN_HOSTS_FILE") ${SSH_PRIVATE_KEY-unset} $(stat -c %a "$SSH_IDENTITY_FILE")"')"
# shellcheck disable=SC2016
key_file=$("$with_ssh" bash -c 'echo "$SSH_IDENTITY_FILE"')
must_fail "a key file after the command" test -e "$key_file"
must_fail "a failed command" "$with_ssh" false
unset SSH_PRIVATE_KEY
must_fail "a missing key" "$with_ssh" true

must_fail "seed-instance without args" "$root/deploy/preview/pr/seed-instance.sh"
must_fail "seed-instance with a short DEMO_PASSWORD" \
  env DEMO_PASSWORD=short "$root/deploy/preview/pr/seed-instance.sh" 7 preview.test demo Europe/Berlin
must_fail "bootstrap-host without args" "$root/deploy/preview/pr/bootstrap-host.sh"
must_fail "run-on-host without args" "$root/deploy/preview/pr/run-on-host.sh"
must_fail "check-live outside CI" env -u CI "$root/deploy/preview/pr/check-live.sh" /bin/true
echo "pull request preview scripts ok"
