# Operating umilka

How to install the app on its own host, and how to look after it: settings behind a reverse proxy,
backups, restore, upgrade, going back. Addresses here are placeholders. The compile service, called a compile
worker here, runs on another machine, which has a document of its own: [COMPILE-MACHINE.md](COMPILE-MACHINE.md).
Set that one up first. You do it from this host. With a single server, and learners you know, it can run
[on the same machine](#everything-on-one-machine) instead.

Every command runs in the directory that holds `compose.yaml` and `.env`. The examples use
`/opt/umilka`, which only root can read, so run them as root (`sudo -i`).

## What you need

- A host with Docker 28 or later and Compose v2, about 1 GB of free memory, and a few GB of disk: the artifact
  cache alone may grow to 1 GiB (`ARTIFACT_CACHE_BYTES`). Before 28, other machines on the same network can
  reach a port that is published on `127.0.0.1`, go around the proxy and claim any address.
- A reverse proxy that ends https for the app's address.
- An OpenID Connect provider. The app does not start in production without one, because an admin needs
  single sign-on. [DESIGN.md](DESIGN.md#registering-the-app-at-a-provider) says how to register it.
- A running compile service with the nsjail jail, reachable over https, its token, and the certificate
  of the CA that signed its certificate. [COMPILE-MACHINE.md](COMPILE-MACHINE.md) ends with all three.
- Access to the app's image. The packages are private, so sign in once, as root, with a GitHub token that
  may do nothing but read packages (a classic token with `read:packages`):

  ```sh
  docker login ghcr.io --username <your GitHub name>
  ```

  Docker keeps the token in `/root/.docker/config.json`, readable for root. The images and their digests
  are in the notes of each release ([RELEASES.md](RELEASES.md)).

## Install

1. Copy the files. `.env` holds secrets, so only its owner may read it. Whoever may use Docker on this
   host can read them too.

   ```sh
   sudo install -d -m 0750 /opt/umilka
   sudo cp deploy/app/compose.yaml /opt/umilka/
   sudo install -m 0600 deploy/app/.env.example /opt/umilka/.env
   sudo install -m 0644 <the compile service's CA certificate> /opt/umilka/compiler-ca.pem
   ```

2. Fill in `.env`. Its comments say what each line is, and
   [DESIGN.md](DESIGN.md#configuration) lists the other settings. `APP_IMAGE` is the line from the release
   notes, version and digest. Docker goes by the digest, so nobody can put another image in its place:

   ```sh
   APP_IMAGE=ghcr.io/mrredsun/umilka-app:0.1.0@sha256:<digest>
   ```

   The compile service takes `COMPILER_IMAGE` from the same notes.
3. Store a copy of `SECRET_KEY` where the backups are not.
4. Set up the [reverse proxy](#reverse-proxy).
5. Start the app. The command returns once the app is healthy.

   ```sh
   docker compose up --detach --wait
   ```

6. Make the first account, an admin. The log has a link that works once, for a day; a restart makes a
   new one.

   ```sh
   docker compose logs --no-log-prefix app | grep setupUrl
   ```

7. Turn on the [nightly backup](#backups).

When the app does not start, `docker compose logs app` has a line that begins with `cannot start:` or
names the setting that is wrong. It refuses to start with a compile worker whose jail is not nsjail.
A compile worker that does not answer does not stop it: lessons can be read, and the app asks again until
the worker is there.

An identity provider whose certificate comes from a private CA needs one more file. Put the CA next to
`compose.yaml` as `issuer-ca.pem`, and this next to it as `compose.override.yaml`:

```yaml
services:
  app:
    environment: { NODE_EXTRA_CA_CERTS: /run/issuer-ca.pem }
    configs:
      - { source: issuer-ca, target: /run/issuer-ca.pem }
configs:
  issuer-ca: { file: ./issuer-ca.pem }
```

### The owner's command

It makes invites and password resets, and lets somebody back in who has lost their authenticator app:

```sh
docker compose exec app /nodejs/bin/node commands/accounts.mjs
```

Without more words it lists what it can do.

## Reverse proxy

The proxy ends https and passes everything on to `127.0.0.1:3000` over http. It has to

- keep the `Host` header, with its port if it has one: the app refuses requests for any host but the one in `PUBLIC_ORIGIN`;
- add the visitor's address to `X-Forwarded-For`, or set that header to it;
- wait 60 seconds for an answer, as nginx does by itself: a job may wait 30 seconds and then compile for 20.
  With a larger `COMPILE_TIMEOUT_MS` than 25000 it has to wait longer;
- take bodies of 1 MiB.

With nginx, for example:

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-For $remote_addr;
    client_max_body_size 1m;
}
```

`TRUSTED_PROXIES` says whose `X-Forwarded-For` counts.

- **Proxy on the same host.** The app sees it at the gateway of a Docker network, so the value in
  `.env.example` is Docker's own address ranges. If `default-address-pools` in Docker's `daemon.json`
  names others, use those. Leave `APP_LISTEN` at `127.0.0.1`: nothing but this host can then connect
  and claim an address.
- **Proxy on another machine.** Set `APP_LISTEN` to this host's address and port, and `TRUSTED_PROXIES`
  to the proxy's address alone. The traffic between them is plain http, so it belongs on a network you
  trust. Docker opens the port past `ufw`; limit it to the proxy in the network's firewall.
- **Two proxies in a row.** List both, and set `TRUSTED_PROXY_HOPS=2`.

To check it, sign in and open the audit log at `/admin/audit`. The network in the new line has to be
yours. When it is the proxy's, all visitors share one sign-in budget.

## Compile workers

The app has the queue and gives each job to a worker that is free. A worker says itself how many jobs it takes
at once: `COMPILER_SLOTS` in the `.env` of that worker. Logs name a worker by its place in `COMPILER_URL`,
from 1.

### Add a compile worker

1. Set up another machine as the first one was, with the files of `deploy/compiler`. It gets the **same token**
   and a **certificate of its own from the same CA**. On the machine that has the CA:

   ```sh
   ./certificates.sh certificate <ca directory> compiler2 compiler2.example.com
   ```

   Copy `cert.pem`, `key.pem` and the token into `secrets/` on the new machine, as the comments in its
   `compose.yaml` say. In its `.env`, `COMPILER_LISTEN` is the address where the app reaches it, such as
   `192.0.2.12:8787`. Its firewall lets in only the app's host, and lets nothing out: a worker needs to reach
   neither the app nor another worker.
2. Start it there. The command returns once its jail has proved itself.

   ```sh
   docker compose up --detach --wait
   ```

3. Add its address to `.env` on the app's host, with a comma and no space:

   ```sh
   COMPILER_URL=https://compiler1.example.com:8787,https://compiler2.example.com:8787
   ```

4. Start the app again. It is away for a few seconds.

   ```sh
   docker compose up --detach --wait
   docker compose logs --no-log-prefix app | grep 'a compile worker'
   ```

   There is one line for each: `a compile worker is up`, with its place in the list and its slots. A line that says
   `does not answer` or `must not be used` has the reason in `detail`, and that worker gets no jobs.

### Take one away

1. Take its address out of `COMPILER_URL` on the app's host, and start the app again. The workers after it move
   up by one place in the logs.

   ```sh
   docker compose up --detach --wait
   ```

2. Stop it on its own machine, and delete its key and its token.

   ```sh
   docker compose down --volumes
   rm -r secrets
   ```

### When one is away

Nothing has to be done in the app. A worker that does not answer gets no jobs, and it gets them again by itself,
30 seconds after its return at the latest. A job that it had goes to another worker, or back to the same one if
that is there again within 10 seconds. So with two workers you can upgrade or restart one after the other,
and learners only wait a little longer. With one, those who press Run in the meantime are told that the compiler
does not answer, once it is away for more than 10 seconds. Lessons can be read all the time.

## Everything on one machine

With a single server, the app and one compile worker can run side by side on it, without a VM. One command starts
both.

### What you give up

The jail around each program is the same as in a VM, and so are the walls of the worker's containers. They have no
network at all, and see nothing of the app: not its data, not its settings, not its port.

What is missing is the VM, a second kernel around the jail. If somebody finds a fault in this machine's kernel and
uses it from inside a jail, they get out onto your server. The app's database, its secrets and everything else on
the server are then theirs. In a VM they would have an empty machine that reaches nothing.

- **Fine for people you know**: yourself, friends, colleagues, a class.
- **Not for strangers**, and not on a server with something on it that you cannot afford to lose. Set up a
  [compile machine](COMPILE-MACHINE.md) for that.

In both cases, install the kernel's security updates soon, and restart the server when they need it. The app writes a
warning to its log at every start, `The compiler shares this machine with the app`, so that nobody forgets.

### Install it

You need what [the app needs](#what-you-need), without the compile service. Allow 2 GB of free memory instead of
1 GB, and 1 GB more disk for the compiler's image. The kernel has to have cgroup v2, as Ubuntu 24.04 does.

Follow [Install](#install), with these differences:

1. There is no `compiler-ca.pem`. Copy three more files. The worker's `compose.yaml` gets another name:

   ```sh
   sudo cp deploy/app/one-machine.yaml deploy/compiler/seccomp.json /opt/umilka/
   sudo cp deploy/compiler/compose.yaml /opt/umilka/compiler.yaml
   ```

   On a host with AppArmor, such as Ubuntu, load the jail's profile. From then on it is loaded at every boot:

   ```sh
   sudo install -m 0644 deploy/compiler/apparmor.profile /etc/apparmor.d/umilka-jail
   sudo apparmor_parser --replace /etc/apparmor.d/umilka-jail
   ```

2. In `.env`, leave `COMPILER_URL` and `COMPILER_TOKEN` empty and take away the `#` of these two lines. The
   first one turns this setup on. The image is in the release notes, next to the app's:

   ```sh
   COMPOSE_FILE=compose.yaml:compiler.yaml:one-machine.yaml
   COMPILER_IMAGE=ghcr.io/mrredsun/umilka-compiler:<version>@sha256:<digest>
   ```

   With `COMPOSE_FILE`, Compose does not read a `compose.override.yaml` by itself. If you have one, add
   `:compose.override.yaml` to the end of the line.

`docker compose up --detach --wait` now starts the app and the worker, and every other command in this document
stays the same. It returns once a program was compiled in the jail. If it does not, the reason is in
`docker compose logs jail compiler`.

There is no certificate to renew and no token. The app reaches the worker through a Unix socket, which cannot lead
to another machine. `http://` is refused as before, so a worker on another machine always needs https.

### Upgrade it

As in [Upgrade](#upgrade), with these differences:

- Compare `one-machine.yaml`, `compiler.yaml`, `seccomp.json` and the AppArmor profile too. Load the profile again
  after a change to it.
- Change `APP_IMAGE` and `COMPILER_IMAGE` together, to the lines of the same release, and leave out the `app` in
  `docker compose pull app`.

To go back, put both images back.

### Move the compiler to a machine of its own

Learners' accounts and progress stay where they are.

1. Set up the [compile machine](COMPILE-MACHINE.md). It ends with `compiler-ca.pem`, `COMPILER_URL` and
   `COMPILER_TOKEN`.
2. Put a `#` before `COMPOSE_FILE` and `COMPILER_IMAGE` in `.env`.
3. Start the app again. The option removes the worker that ran here:

   ```sh
   docker compose up --detach --wait --remove-orphans
   ```

## Backups

`docker compose run --rm backup` copies the database while the app runs. The copy appears under its
name, `app-<UTC time>.sqlite`, only after SQLite has checked every page of it. Then the oldest copies
go, until `BACKUP_KEEP` are left: 14 unless you change it. A backup that fails removes nothing.

Systemd runs it every night. The unit expects `/opt/umilka`; change `WorkingDirectory` for another
directory.

```sh
sudo cp deploy/app/umilka-backup.service deploy/app/umilka-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now umilka-backup.timer
sudo systemctl start umilka-backup.service      # the first one, now
journalctl -u umilka-backup.service -n 5
docker compose run --rm backup copies           # what there is, the newest first
```

A backup that fails leaves the unit in `systemctl --failed`. To hear about it, set up a monitor.

### When a night has no good copy

After a good copy the service can call an address. Any monitor will do that expects a regular call and
raises the alarm when it does not come. So you also hear about a host that is off or a timer that was never
enabled. Run the monitor on another machine, or have somebody run it for you.

1. Tell the monitor to expect one call a day, and to raise the alarm after 26 hours without one. The timer
   starts between 03:30 and 03:40 in the host's time zone, and a copy may take 15 minutes.
2. Put the address it gives you into `backup-monitor.conf`, next to `compose.yaml`. Make the file first, so
   that only root can ever read it, and use an editor, so that the address is not in the shell's history.

   ```sh
   install -m 0600 /dev/null backup-monitor.conf
   editor backup-monitor.conf
   ```

   ```
   url = "https://monitor.example.com/<secret>"
   ```

   It is a configuration file of `curl`, which the host needs. A monitor that wants a POST gets one more
   line, `request = "POST"`.
3. Start the service, and see that the call arrived.

   ```sh
   systemctl start umilka-backup.service
   journalctl -u umilka-backup.service -n 5
   ```

Whoever has the address can report a good copy that does not exist, so it is a secret. It has a file of its
own because the app's container gets everything in `.env`, and because `systemctl show` prints what a unit
sets with `Environment=`. `curl` reads the file itself, so the address is not in the list of processes, and
the log never has it. Without the file nothing is called.

The service tries three times, 10 seconds each. If no call gets through, the backup still counts as good,
and the log has one line: `The copy is good, but the call to the monitor failed: curl error <number>`. The
usual numbers are 6 (the name is unknown), 7 (nothing listens there), 22 (the monitor answered with an
error), 26 (the file is not as above) and 28 (no answer in time). The manual of `curl` has the others.

When the alarm goes off:

1. See what happened last, and when the timer runs next.

   ```sh
   systemctl list-timers umilka-backup.timer
   journalctl -u umilka-backup.service --since -3days
   ```

2. If the log says that the copy is good but the call failed, there is a copy. Mend the address or the way
   to the monitor.
3. If the copy failed, the log says why. Look for a full disk (`df -h`), for Docker not running, and for a
   change in `.env`. The older copies are still there.
4. If there is no line for last night, the host was off or the timer is not enabled.
5. Run `systemctl start umilka-backup.service`. A good copy makes the call, and the alarm ends.

The call says that the copy was made and checked on this host. It does not say that it left the host.

### What the copies do not cover

- **This host.** They are in the volume `umilka-app_backups`, on the same disk. Take them off the host
  every day. The easiest way is a directory that your host's own backup already covers: make one that
  user 10001 owns, as under [Restore](#restore), and set `BACKUP_DIR` to its path.
- **`SECRET_KEY`.** Without it nobody with an authenticator app can sign in to a restored database. With
  it, a stolen copy gives those secrets away. So keep it, and keep it somewhere else.
- **`.env` and `compiler-ca.pem`.** The artifact cache is left out on purpose: it fills again by itself.

A copy holds password hashes, names, and what learners wrote. Treat it like the database.

## Restore

What happened after the copy was made is undone. That includes accounts you disabled, sessions that
were signed out and passwords that were changed since then.

1. Stop the app. The restore refuses to replace a database that is in use.

   ```sh
   docker compose stop app
   ```

2. Pick a copy, or use `latest`.

   ```sh
   docker compose run --rm backup copies
   docker compose run --rm backup restore latest --replace
   ```

   `--replace` moves the current database to `app.sqlite.replaced-<UTC time>` in the same volume. On a
   new host the volume is empty, and the word is not needed.

3. Start the app, and look at a learner's progress.

   ```sh
   docker compose up --detach --wait
   ```

On a new host, do steps 1 to 4 of [Install](#install) with the old `.env`. Put the copy into a directory
that user 10001 owns, set `BACKUP_DIR` to that directory, and go on with step 2 here:

```sh
sudo install -d -o 10001 -g 10001 -m 0700 /srv/umilka-backups
sudo install -o 10001 -g 10001 -m 0600 <copy> /srv/umilka-backups/
```

The replaced database stays until you delete it. Once you are sure:

```sh
docker compose exec app /nodejs/bin/node -e 'fs.rmSync("/data/app.sqlite.replaced-<UTC time>")'
```

## Upgrade

Upgrade the compile workers first when the release needs a newer one, one after the other
([how](COMPILE-MACHINE.md#upgrade)). An older app works with them, because compile profiles are only added. A
newer app works with an older worker too, and gives it one job at a time when it does not say how many it takes.
Release 0.1.0 is such a one. `COMPILE_CONCURRENCY` does nothing any more: delete the line if you have it.

1. Copy the database, and write down the image that runs now.

   ```sh
   docker compose run --rm backup
   grep APP_IMAGE .env
   ```

2. Compare `compose.yaml`, `.env.example` and the two `umilka-backup` units with those of the new release, and
   take over what changed. After a change to a unit, run `systemctl daemon-reload`.
3. Change `APP_IMAGE` in `.env` to the line in the release notes, then start it.

   ```sh
   docker compose pull app
   docker compose up --detach --wait
   ```

The app is away for a few seconds. It changes the database's schema when it starts, in one transaction.

## Go back

Set `APP_IMAGE` to the image you wrote down, put back `compose.yaml` if it changed, and start it:

```sh
docker compose up --detach --wait
```

Nothing is lost: the previous version works on the newer schema, and what learners did in the meantime
stays. This holds for one version back. For more than one, or when the new version damaged data, stop
the app and [restore](#restore) the copy from before the upgrade as well.

### Migrations

Going back works because of a rule for whoever writes a migration: **it only adds, and only what the
previous version need not know.** `packages/infra/test/migration-rule.test.ts` fails when one does not.
The oldest schema that was ever live is the one after `0003_single_sign_on`.

| Allowed | Not allowed |
| --- | --- |
| a new table | removing or renaming a table, a column or an index |
| a new column that is nullable or has a default; its `CHECK` accepts the default | changing a column or a constraint, which SQLite does by building the table again |
| an index that is not unique | a unique index on a table that exists |
| a foreign key with `ON DELETE CASCADE` or `SET NULL` | any other foreign key to a table that exists, or a trigger on one |
| writing to new tables and new columns | changing or deleting rows in the columns that exist |

A released migration never changes. To remove something, stop using it in one release and remove it in a
later one, when no version that uses it is one step back. The test has no exception for that yet: the
first removal adds one, with the release that stopped using it.

The same goes for what is inside a column. A new shape of a step's `state_json` has to be one that the
previous version can read, and no test holds that.

## Health and logs

`docker compose ps` shows whether the app is healthy. The check asks `/healthz`, which reads from the
database. A container that is unhealthy is not restarted by Docker; one that exits is. The compile
workers have a health check of their own and do not count here. One on this machine has its own lines there.

### When the app is not healthy

Point a monitor that polls an address at `https://<the app's address>/healthz`. The answer is `200` and `ok`
while the app is healthy, and `503` when it cannot read its database or is stopping. It needs no sign-in and
says nothing else. Run the monitor on another machine: it then also notices when the host, the proxy, the
certificate or the network fails. Ask once a minute, wait up to 10 seconds, and raise the alarm after three
failures in a row, because an upgrade takes the app away for a few seconds.

When the alarm goes off:

1. Ask the app on its host, without the proxy. Use the address in `APP_LISTEN` if you changed it.

   ```sh
   docker compose ps
   curl -i http://127.0.0.1:3000/healthz
   ```

2. If that is `200`, the app is fine, and the fault is in front of it: the proxy, the certificate, the name
   or the network.
3. If it is not, read the log and look at the disk before you restart anything. A line that begins with
   `cannot start:` says what is wrong.

   ```sh
   docker compose logs --since 1h app
   df -h
   ```

4. Start it again: `docker compose restart app`. Docker does this by itself only for a container that exits.
5. If it began with an upgrade, [go back](#go-back). If the database is damaged, [restore](#restore) a copy.

### The log

The app writes one JSON object per line to its log, and Docker keeps the last 50 MB of it. For
example, everything that is not routine:

```sh
docker compose logs --no-log-prefix app | jq -c 'select(.level != "INFO" and .level != null)'
```

These lines are the app's metrics. No line names a learner. The values are under `annotations`.

| `message` | One line for each | Values |
| --- | --- | --- |
| `request` | request | `method`, `route`, `status`, `ms` |
| `compile` | program that was asked for and answered | `purpose`, `cached`, `outcome` |
| `sandbox` | program that a compile worker had | `worker` (its place in `COMPILER_URL`), `workersUp`, `queued` (how many waited, this one included), `waitMs`, `compileMs`, `outcome` (`lost`: the worker went away; the job has a second line if another one took it) |
| `a compile worker is up`, `... does not answer`, `... must not be used` | change of a compile worker | `worker`, `workersUp`, `slots` or `detail` |
| `compile-refused` | Run or Check that was refused | `purpose`, `reason` |
| `evidence-rejected` | result of a step that the app did not accept | `kind`, `reason` |

```sh
log() { docker compose logs --no-log-prefix --since 24h app; }
# Programs that came from the cache (true) and that did not (false).
log | jq -r 'select(.message == "compile") | .annotations.cached' | sort | uniq -c
# The slowest compiles, and how long they waited.
log | jq -c 'select(.message == "sandbox") | .annotations' | jq -s 'sort_by(-.waitMs - .compileMs) | .[:5]'
# Refusals by reason. The same works for evidence-rejected.
log | jq -r 'select(.message == "compile-refused") | .annotations.reason' | sort | uniq -c
```

Many `busy` refusals or a growing `queued` mean that there are too few slots: [add a compile
worker](#add-a-compile-worker), or give one more memory and more `COMPILER_SLOTS`. `sandbox-unavailable` means
that no worker was there, or that one failed or was too slow; the lines before it say which, and
[COMPILE-MACHINE.md](COMPILE-MACHINE.md#look-inside) how to look there. Many `stale-content` rejections after an upgrade are
learners who still had the old lesson open.
