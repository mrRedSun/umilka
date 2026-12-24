#!/usr/bin/env bash
# Whether a compile machine of some size is large enough, and what it costs: memory, times, every lesson three
# times, and a few programs that try to use it up.
#
#   sudo tests/compile-machine/measure.sh <compiler image> [directory with other courses/]
#
# CORES, MEMORY (MiB) and DISK (GB) name another size than create-vm.sh's, UBUNTU and UBUNTU_NAME another image.
# Needs what try.sh needs, and /dev/kvm: the times of an emulated machine say nothing.
set -euo pipefail

source_image="${1:?usage: measure.sh <compiler image> [directory with other courses/]}"
# shellcheck source=tests/compile-machine/machine.sh
. "$(dirname "$0")/machine.sh"
courses=("$repository" "${@:2}")
clean_up() {
  local result=$?
  end_machines "$result"
  docker image rm umilka-compiler:0.0.1 > /dev/null 2>&1 || true
  rm -rf "$work"
  exit "$result"
}
trap clean_up EXIT

times() {
  COMPILER_URL="https://$address:8787" COMPILER_TOKEN="$(< "$control/secrets/token")" \
    NODE_EXTRA_CA_CERTS="$control/ca/ca.pem" node "$repository/tests/compile-machine/times.ts" "$@"
}
verify() {
  (cd "$1" && COMPILER_URL="https://$address:8787" COMPILER_TOKEN="$(< "$control/secrets/token")" \
    NODE_EXTRA_CA_CERTS="$control/ca/ca.pem" node "$repository/apps/web/scripts/content.ts" verify)
}
wait_until_healthy() {
  for _ in {1..200}; do
    [ "$(health_with "$(< "$control/secrets/token")" || true)" != 200 ] || return 0
    sleep 1
  done
  echo "FAILED: not healthy" >&2
  exit 1
}
# shellcheck disable=SC2016 # The machine expands these.
memory() {
  machine_ssh -n 'free -m | sed -n 1,2p; grep -E "^(AnonPages|Mapped|SUnreclaim):" /proc/meminfo | tr "\n" " "; echo
    echo "page faults from disk: $(sed -n "s/^pgmajfault //p" /proc/vmstat), waited for memory: $(sed -n "s/^full .*total=//p" /proc/pressure/memory) us"
    docker stats --no-stream --format "{{.Name}} {{.MemUsage}}"'
}
killed() { machine_ssh -n 'sed -n "s/^oom_kill //p" /proc/vmstat'; }

part "Install"
prepare_host
docker tag "$source_image" umilka-compiler:0.0.1
new_control umilka-compiler:0.0.1
new_machine "$address"
"$control/compile-machine.sh" update > "$work/update.log" 2>&1 || { tail -n 40 "$work/update.log"; exit 1; }
"$control/compile-machine.sh" apply
machine_ssh -n 'df -h / | tail -1; uname -r'

part "At rest"
sleep 60
memory
machine_ssh -n 'ps -eo rss,comm --sort=-rss | head -n 12'
# One health check of each container falls into five minutes.
# shellcheck disable=SC2016 # awk does.
busy='awk "/^cpu /{print \$2+\$3+\$4+\$6+\$7+\$8+\$9}" /proc/stat'
before="$(machine_ssh -n "$busy")"
sleep 300
# In hundredths of a second, so 30000 are all of one CPU.
echo "$((($(machine_ssh -n "$busy") - before) / 3)) hundredths of a percent of one CPU over five minutes"

part "Times"
times "warm" 1 > /dev/null
times "warm" 30
for _ in {1..5}; do
  machine_ssh -n 'sync; echo 3 > /proc/sys/vm/drop_caches'
  # A runner's own disk, too, and not its memory. Not on a machine that others use.
  [ -z "${CI:-}" ] || { sync; echo 3 > /proc/sys/vm/drop_caches; }
  times "nothing in memory" 1
done
machine_ssh -n systemctl reboot || true
sleep 5
wait_until_healthy
times "first after a restart" 1

part "Every lesson, three times"
before="$(killed)"
begin="$(machine_ssh -n date --utc +%FT%TZ)"
for directory in "${courses[@]}"; do for _ in {1..3}; do
  started="$SECONDS"
  verify "$directory"
  echo "in $((SECONDS - started)) s"
done; done
[ "$(killed)" = "$before" ] || { echo "FAILED: the memory limit ended something" >&2; exit 1; }
echo "ok: the memory limit ended nothing"
# Files that a job is the first to read count as its memory, so jobs from before are listed apart.
jobs() {
  machine_ssh -n docker logs "$2" "$3" umilka-compiler-compiler-1 2> /dev/null | jq -s -r --arg which "$1" '
    [.[].annotations.memoryMiB | numbers] | sort |
    "\(length) jobs \($which): smallest \(first) MiB, median \(.[length / 2 | floor]) MiB, largest \(last) MiB"'
}
jobs "of the lessons" --since "$begin"
jobs "before them, some with nothing in memory" --until "$begin"
memory

part "Programs that try to use it up"
for bomb in macro_bomb static_huge_nonzero type_exponential artifact_40mib const_eval_spin; do
  answer="$(jq --null-input --rawfile source "$repository/tests/sandbox/probes/$bomb.rs" \
    '{profile: "rust-wasip1-v1", output: "program", entry: "main.rs", files: {"main.rs": $source}}' |
    curl --silent --show-error --cacert "$control/ca/ca.pem" --header @<(echo "authorization: Bearer $(< "$control/secrets/token")") \
      --header "content-type: application/json" --data @- "https://$address:8787/v1/compile" | cut -c1-80)"
  echo "$bomb: $answer"
  [[ "$answer" == *LimitExceeded* ]] || { echo "FAILED: no limit ended it" >&2; exit 1; }
done
times "afterwards" 5
machine_ssh -n 'docker ps --format "{{.Names}} {{.Status}}"
  docker inspect --format "{{.Name}} restarted {{.RestartCount}} times" umilka-compiler-compiler-1 umilka-compiler-jail-1'
memory
part "Everything went well"
