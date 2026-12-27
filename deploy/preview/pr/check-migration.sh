# shellcheck shell=bash disable=SC2154
# check-live.sh sources this with a checkout of commit c00d84152f7cf09bc57f989bf236394eeebed429, whose
# proxy is nginx. Moves the host from that version to this one, and leaves it without a proxy.
# Delete it together with host/migrate-from-nginx.yml.

previous=$(cd "$1/deploy/preview/pr" && pwd)

# Prints the port that the nginx version of the scripts gave a pull request.
old_port() {
  sudo sed -n 's/^WHORLYTAIL_PORT=//p' "$(instance_env "$1")"
}

echo "== the previous version of the host, with instances on ports of their numbers =="
nginx_was_there=false
[ ! -e /usr/sbin/nginx ] || nginx_was_there=true
sudo "$previous/bootstrap-host.sh" install
for pr_number in 7 121 1052; do
  "$previous/run-on-host.sh" deploy "$pr_number" shared
done
"$previous/seed-instance.sh" 121 "$server_name" demo Europe/Berlin >/dev/null
sudo systemctl stop "$(instance_service 1052)"
expect "pull request 121 has a port outside the pool" test "$(old_port 121)" = 18121
for command in "install --check" install undo "authorize -e public_key_file=$work/key.pub"; do
  read -r -a words <<<"$command"
  expect_refusal "$command on this host" "move it with migrate-from-nginx.yml" play "$here" "${words[@]}"
done

echo "== the move to this version: a dry run, a failure, an interruption, a kill, and for real =="
play_well "$here" migrate-from-nginx --check --diff
expect "the dry run finds the host ready" says_ready
expect "the dry run changed nothing" absent "$library_dir"
sed 's,^ExecStart=.*,ExecStart=/bin/false,' "$here/$proxy_service" >"$other/$proxy_service"
expect_refusal "a proxy that does not start" "'Wait until port $public_port answers' failed, see above. The previous proxy" \
  play "$other" migrate-from-nginx
previous_still_works() {
  expect "the shared preview answers through nginx" answers ""
  expect "pull request 7 does too" answers /r/pr-7
  expect "pull request 121 does too" answers /r/pr-121
  expect "on its old port" test "$(old_port 121)" = 18121
  expect "from nginx" test "$(unit_state ExecStart "$proxy_service" | grep -c nginx)" = 1
  expect "and the new scripts are gone" absent "$library_dir"
  expect "a deploy with the previous scripts works" "$previous/run-on-host.sh" deploy 7 shared
}
previous_still_works
# The move of the last instance fails, after the others have their new ports.
sudo mkdir -p "/run/systemd/system/$(instance_service 7).d"
printf '[Service]\nExecStartPre=/bin/sh -c "! grep -q WHORLYTAIL_PORT /etc/systemd/system/whorlytail-preview-pr@7.service.d/port.conf"\n' |
  sudo tee "/run/systemd/system/$(instance_service 7).d/check.conf" >/dev/null
sudo systemctl daemon-reload
expect_refusal "an instance that does not start after its move" "'Start pull request 7' failed, see above. The previous proxy" \
  play "$here" migrate-from-nginx
sudo rm -r "/run/systemd/system/$(instance_service 7).d"
sudo systemctl daemon-reload
previous_still_works
when_confined='test -e /etc/systemd/system/whorlytail-preview.service.d/confine.conf && sleep 20 || true'
for signal in TERM KILL; do
  interrupt_playbook "$signal" "$here" migrate-from-nginx "$when_confined"
  previous_still_works
done
cut_off_playbook "$here" migrate-from-nginx "$when_confined"
expect_refusal "install after a loss of power" "move it with migrate-from-nginx.yml" play "$here" install
previous_still_works
cut_off_playbook "$here" migrate-from-nginx "$when_confined"
if [ "$nginx_was_there" = "false" ]; then
  expect "the host still knows that nginx is to be removed" sudo grep -q '^nginx' "$proxy_dir/installed-packages"
fi
play_well "$here" migrate-from-nginx

expect "the shared preview answers through Caddy" answers ""
expect "pull request 7 keeps its port" test "$(instance_port 7)" = 18007
expect "pull request 121 has a port of the pool" test "$(instance_port 121)" = 18002
for pr_number in 7 121 1052; do
  expect "pull request $pr_number answers" answers "/r/pr-$pr_number"
  expect "only its drop-in has its port" test -z "$(old_port "$pr_number")"
done
expect "pull request 121 has its old accounts" demo_can_log_in 18002
for path in "$proxy_dir/nginx.conf" "$proxy_dir/pull-request-route.conf"; do
  expect "$path is gone" absent "$path"
done
if [ "$nginx_was_there" = "true" ]; then
  expect "nginx stays on a host that had it before" test -x /usr/sbin/nginx
else
  expect "nginx is gone" absent /usr/sbin/nginx
fi
expect "nginx.service is not masked" test "$(systemctl is-enabled nginx.service 2>/dev/null || true)" != "masked"
expect_refusal "a second move" "does not have the nginx proxy" play "$here" migrate-from-nginx
expect_refusal "a deploy with the previous scripts" "is missing or out of date" "$previous/run-on-host.sh" deploy 7 shared
play_well "$here" install
expect "pull request 121 answers after another install" answers /r/pr-121
play_well "$here" undo
is_undone

echo "== back to the previous version and undone again =="
sudo "$previous/bootstrap-host.sh" install
"$previous/run-on-host.sh" deploy 7 shared
expect "a pull request answers through nginx again" answers /r/pr-7
sudo "$previous/bootstrap-host.sh" undo
expect "the shared preview answers without a proxy" answers ""
