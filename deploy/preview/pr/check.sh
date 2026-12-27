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

for refused in "" 0 18000 18051 8712 018001 "18001 18002" x; do
  must_fail "the port '$refused'" is_slot "$refused"
done
is_slot "$first_slot"
is_slot "$last_slot"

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
WHORLYTAIL_PORT=18003
WHORLYTAIL_ACCOUNTS_DB=/srv/whorlytail-preview/prs/pr-7/data/accounts.sqlite
WHORLYTAIL_TENANTS_DIR=/srv/whorlytail-preview/prs/pr-7/data/tenants
WHORLYTAIL_CONFIG=/srv/whorlytail-preview/prs/pr-7/config.yaml" "$(render_instance_env 7 18003 "$work/server.env")"

# Stand-ins for what listens and runs on the host.
mkdir "$work/envs"
listening=" "
running=" "
is_listening() {
  [[ $listening == *" $1 "* ]]
}
systemctl() {
  [[ $running == *" ${*: -1} "* ]]
}
give_port() {
  echo "WHORLYTAIL_PORT=$2" >"$work/envs/pr-$1.env"
}
must_choose() {
  must_equal "the port for $1, when $2" "$3" "$(choose_slot "$1" "$work/envs")"
}
must_choose 7 "nobody has one" 18001
give_port 7 18001
must_choose 7 "it has one" 18001
must_choose 1007 "7 has the first" 18002
must_choose 123456789 "7 has the first" 18002
listening=" 18002 "
must_choose 1007 "something else listens on the second" 18003
listening=" 18001 "
running=" $(instance_service 7) "
must_choose 7 "its own server listens" 18001
running=" "
must_choose 7 "something else took its port" 18002
listening=" "
give_port 7 18121
must_choose 7 "it has one outside the pool" 18001
# shellcheck disable=SC2016 # nothing may expand it
give_port 7 'a[$(id)]'
must_choose 7 "its settings are broken" 18001
: >"$work/envs/pr-7.env"
must_choose 7 "its deploy was cut off early" 18001
give_port 7 18001
give_port 8 18001
must_choose 8 "two have the same" 18002
rm "$work/envs/pr-8.env"
for pr_number in 1 2 3 4 5 6; do
  give_port "$pr_number" "$((18001 + pr_number))"
done
must_choose 8 "seven have one" 18008
give_port 8 18008
must_fail "a ninth pull request" choose_slot 9 "$work/envs"
must_choose 8 "eight have one and it is among them" 18008
rm "$work/envs/pr-3.env"
must_choose 9 "a removed one gave its port back" 18004
listening=" $(seq -s ' ' "$first_slot" "$last_slot") "
must_fail "a pool without a free port" choose_slot 9 "$work/envs"
unset -f systemctl
# The real one again.
# shellcheck source-path=SCRIPTDIR source=layout.sh
. "$root/deploy/preview/pr/layout.sh"

routes_dir=$work/routes
mkdir "$routes_dir"
install() {
  touch "${*: -1}"
}
routes_now() {
  find "$routes_dir" -mindepth 1 -printf '%f\n' | LC_ALL=C sort | tr '\n' ' '
}
add_route 7 18001
add_route 70 18002
must_equal "two routes" "pr-7.18001 pr-70.18002 " "$(routes_now)"
add_route 7 18003
must_equal "a route that moves" "pr-7.18003 pr-70.18002 " "$(routes_now)"
add_route 8 18003
must_equal "a route to a port that a stale one had" "pr-70.18002 pr-8.18003 " "$(routes_now)"
remove_route 7
remove_route 8
must_equal "the routes after a removal" "pr-70.18002 " "$(routes_now)"
unset -f install

# The preview unit differs from the server's only where an instance has to.
hardening() {
  sed -n '/^NoNewPrivileges=/,/^UMask=/p' "$1" | grep -v -e '^#' -e '^$' -e '^ReadWritePaths=' \
    -e '^TemporaryFileSystem=' -e '^BindReadOnlyPaths=' -e '^BindPaths=' -e '^PrivateTmp=' \
    -e '^RestrictAddressFamilies='
}
must_equal "the hardening of the instance unit" \
  "$(hardening "$root/deploy/server/whorlytail-server.service.template")" \
  "$(hardening "$root/deploy/preview/pr/$instance_unit")"

for file in "${host_files[@]}"; do
  if [[ " ${library_sources[*]##*/} " != *" ${file##*/} "* ]]; then
    echo "check.sh: layout.sh installs $file, which is not among library_sources" >&2
    exit 1
  fi
done
must_equal "the library has no two files of one name" "" "$(printf '%s\n' "${library_sources[@]##*/}" | sort | uniq -d)"
library=$work/library
mkdir "$library"
for source in "${library_sources[@]}"; do
  cp "$root/$source" "$library/"
done
digest=$(library_digest "$root" "")
must_equal "the checksum of the installed scripts" "$digest" "$(library_digest "" "$library")"
for source in "${library_sources[@]}"; do
  echo >>"$library/${source##*/}"
  if [ "$(library_digest "" "$library")" = "$digest" ]; then
    echo "check.sh: a change of $source goes unnoticed" >&2
    exit 1
  fi
  cp "$root/$source" "$library/"
done
rm "$library/firewall.nft"
must_fail "a checksum without one of the files" library_digest "" "$library"
cp "$root/deploy/preview/pr/firewall.nft" "$library/"

# The gateway, with a stand-in for sudo.
mkdir "$work/gateway-bin"
gateway=$library/ssh-gateway.sh
# shellcheck disable=SC2016 # the stand-in expands it
printf '#!/bin/sh\nprintf "%%s\\n" "$*"\n' >"$work/gateway-bin/sudo"
chmod +x "$work/gateway-bin/sudo"
sed -i "s,^export PATH=,export PATH=$work/gateway-bin:," "$gateway"
gateway_digest=$(library_digest "" "$library")
ask_gateway() {
  SSH_ORIGINAL_COMMAND=$1 bash -p "$gateway"
}
must_equal "what the gateway runs" "-n $library_dir/preview-host.sh deploy 7 shared" "$(ask_gateway "$gateway_digest deploy 7 shared")"
for refused in "" id "$gateway_digest" "$gateway_digest " "$gateway_digest list;id" "$gateway_digest list id&" \
  "$gateway_digest  list" "$gateway_digest list"$'\n'"id" "$gateway_digest \$(id)" "$gateway_digest a/b" \
  "$gateway_digest remove *" "$gateway_digest 'a'" " $gateway_digest list" "${gateway_digest%?} list" \
  "$gateway_digest $(printf 'a%.0s' {1..500})" "$digest list"; do
  must_fail "the command line '$refused'" ask_gateway "$refused"
done

shared_unit_now=$(render_shared_unit "$root/deploy/server/whorlytail-server.service.template")
must_equal "what the shared preview's unit leaves open" "" "$(grep '@[A-Z_]*@' <<<"$shared_unit_now" || true)"
printf '%s\n' "$shared_unit_now" >"$work/shared.service"
shared_sandbox=$(unit_sandbox "$work/shared.service" "$root/deploy/preview/pr/confine.conf")
for setting in "User=$preview_user" "EnvironmentFile=$shared_env" "ReadWritePaths=$preview_root/data" \
  NoNewPrivileges=yes IPAddressDeny=any "SocketBindAllow=ipv4:tcp:$shared_port" \
  "InaccessiblePaths=-/srv/whorlytail -/etc/whorlytail"; do
  if ! grep -Fqx -- "$setting" <<<"$shared_sandbox"; then
    echo "check.sh: a command of the shared preview runs without '$setting'" >&2
    exit 1
  fi
done

must_equal "the filesystem of 7" "[Unit]
Description=Databases of the Whorlytail preview server for pull request 7

[Mount]
What=/srv/whorlytail-preview/prs/pr-7/data.img
Where=/srv/whorlytail-preview/prs/pr-7/data
Type=ext4
Options=loop,nodev,nosuid,noexec" "$(render_data_mount 7)"

# systemd, caddy, sudo and nft cannot read layout.sh, so their files repeat its names.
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
must_equal "the port that an instance may listen on" "[Service]
SocketBindAllow=ipv4:tcp:18003" "$(render_drop_in 18003)"
must_have_line "$instance_unit" "RestrictAddressFamilies=AF_INET AF_INET6"
must_have_line "$proxy_service" "ExecStart=/usr/bin/caddy run --config $proxy_dir/caddy.json"
must_have_line "$proxy_service" "MemoryMax=256M"
must_have_line whorlytail-preview-deploy "$deploy_user ALL=(root) NOPASSWD: $library_dir/preview-host.sh"
must_have_line confine.conf "SocketBindAllow=ipv4:tcp:$shared_port"
must_have_line "$firewall_service" "ExecStart=/usr/sbin/nft -f $proxy_dir/firewall.nft"
must_have_line firewall.nft "table inet $firewall_table {"
must_have_line firewall.nft "meta skuid { \"$preview_user\", \"$instance_user\" } tcp flags syn / syn,ack reject with tcp reset"
must_have_line firewall.nft "meta skuid { \"$preview_user\", \"$instance_user\" } meta l4proto != tcp reject"
must_equal "what caddy.json names" "$(printf '%s\n' true false "127.0.0.1:$public_port" "$proxy_dir/routes" "127.0.0.1:$shared_port")" \
  "$(jq -r '.admin.disabled, .admin.config.persist, (.apps.http.servers[] | .listen[],
    (.routes[0].handle[0].routes[0].match[0].file.root), .routes[-1].handle[0].upstreams[].dial)' \
    "$root/deploy/preview/pr/caddy.json")"
slot_pattern=$(jq -r '.. | .vars_regexp? // empty | .["{http.matchers.file.relative}"]? // empty | .pattern' "$root/deploy/preview/pr/caddy.json")
must_equal "the ports that caddy.json accepts" "$(seq "$first_slot" "$last_slot")" \
  "$(python3 -c 'import re, sys; print("\n".join(str(port) for port in range(65536) if re.search(sys.argv[1], f"/pr-7.{port}")))' "$slot_pattern")"

sandbox=$(instance_sandbox 7 "$root/deploy/preview/pr/$instance_unit")
for setting in "User=$instance_user" "EnvironmentFile=$(instance_env 7)" "TemporaryFileSystem=/srv:ro" \
  "BindPaths=$(instance_dir 7)/data" PrivatePIDs=yes PrivateIPC=yes SocketBindDeny=any PrivateTmp=disconnected NoNewPrivileges=yes 'SystemCallFilter=~@privileged' UMask=0077; do
  if ! grep -Fqx -- "$setting" <<<"$sandbox"; then
    echo "check.sh: a command beside the server runs without '$setting'" >&2
    exit 1
  fi
done
must_equal "what such a command leaves out" "" "$(grep -E '^(Type|Exec|Restart=|RestartSec|SocketBindAllow|WantedBy)|%' <<<"$sandbox")"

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

must_fail "bootstrap-host without args" "$root/deploy/preview/pr/bootstrap-host.sh"
must_fail "run-on-host without args" "$root/deploy/preview/pr/run-on-host.sh"
must_fail "check-live outside CI" env -u CI "$root/deploy/preview/pr/check-live.sh" /bin/true
must_fail "check-proxy without args" python3 "$root/deploy/preview/pr/check-proxy.py"
echo "pull request preview scripts ok"
