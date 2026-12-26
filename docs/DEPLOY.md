# Deploy umilka

This guide takes you from an empty server to a running umilka with a first learner. Read it from top to bottom
and type what is there. You need a shell and an hour or two.

umilka has two parts. **The app** is the website. **The compiler** turns the programs that learners write into
something their browser can run. That is the dangerous part: it works on text from other people. So you choose
first where it runs.

## Choose

| | Everything on one machine | The compiler in small VMs |
| --- | --- | --- |
| For whom | you and people you know | anybody, strangers too |
| You need | one server | one server, and a host with Proxmox VE 9.1 or later |
| Each program is compiled in | a locked box of its own (nsjail), in a container | the same, in a VM that reaches nothing |
| Somebody who breaks out of all that is | on the server, with [everything on it](OPERATIONS.md#what-you-give-up) | in a VM with nothing in it |
| Compiles at once | one | one for each VM. You can add more at any time |
| Steps you skip | [5b](#5b-the-compiler-in-small-vms) | [5a](#5a-the-compiler-on-the-same-machine) |

You can begin with one machine and [move the compiler into a VM](#move-the-compiler-into-a-vm-later) later. Accounts
and progress stay.

**Everything on one machine:**

```mermaid
flowchart LR
  browser["Learner's browser"]
  subgraph server["Your server"]
    proxy["nginx"]
    app["app"]
    compiler["compiler"]
  end
  id["Identity provider"]
  browser -- "https, port 443" --> proxy
  proxy -- "http, port 3000" --> app
  app -- "inside Docker" --> compiler
  app -- "https, port 443" --> id
```

**The compiler in small VMs:**

```mermaid
flowchart LR
  browser["Learner's browser"]
  subgraph server["Your server"]
    proxy["nginx"]
    app["app"]
    script["compile-machine.sh"]
  end
  subgraph proxmox["Proxmox"]
    vm1["compile machine 1"]
    vm2["compile machine 2, if you want one"]
  end
  id["Identity provider"]
  browser -- "https, port 443" --> proxy
  proxy -- "http, port 3000" --> app
  app -- "https, port 8787" --> vm1
  app -- "https, port 8787" --> vm2
  script -- "ssh, port 22" --> vm1
  script -- "ssh, port 22" --> vm2
  app -- "https, port 443" --> id
```

An arrow goes from the one that connects. No arrow leaves a compile machine, because its firewall lets nothing out.

## What you need

- **A server** with Ubuntu 24.04 on an x86-64 processor, 4 GB of memory and 20 GB of free disk, and root on it.
- **A name** for the site, such as `umilka.example.com`, that leads to the server. Ports 80 and 443 have to be
  open to the internet, for the certificate and for the learners.
- **An identity provider** that speaks OpenID Connect, such as Keycloak, Authentik or the one your organisation
  has. Admins sign in through it, and umilka does not start without one. Learners can do with a password.
- **For VMs:** a host with Proxmox VE 9.1 or later and root on it. Each VM takes one CPU core, 1 GiB of memory,
  8 GB of disk and a fixed IPv4 address that is free. The server and the VMs have to reach each other.

These stand for your own values in every command:

| Here | Yours |
| --- | --- |
| `umilka.example.com` | the name of the site |
| `you@example.com` | your e-mail address |
| `https://id.example.com` | the address of the identity provider |
| `v0.3.0` | the version you install |
| `192.0.2.10` | VMs only: the server's address, as the VMs see it |
| `192.0.2.20` | VMs only: the address of the compile machine |
| `192.0.2.1` | VMs only: the gateway of that network |

All commands run on the server, as root, unless a step says otherwise. Become root now:

```sh
sudo -i
```

## 1. Docker

```sh
apt-get update
apt-get install --yes docker.io docker-compose-v2 docker-buildx git curl openssl
docker version --format '{{.Server.Version}}'
```

The last line prints a version. It has to be 28 or higher.

## 2. The files and the images

Look for the newest version under [Releases](https://github.com/mrRedSun/umilka/releases) and put it in the place
of `v0.3.0`. It has to be 0.3.0 or newer. While there is none, write `main` instead, here and in every other command.

```sh
git clone --branch v0.3.0 https://github.com/mrRedSun/umilka.git /opt/umilka-source
```

umilka comes as two images, one for the app and one for the compiler. Get them in **one** of these ways.

**Build them.** Anybody can do that. It takes one to ten minutes, depending on the server.

```sh
cd /opt/umilka-source
TAG=$(git describe --tags --always) docker buildx bake
docker image ls 'umilka/*'
```

You see the names of two images, such as `umilka/umilka-app:v0.3.0` and `umilka/umilka-compiler:v0.3.0`. If you wrote
`main`, there is a short row of letters and digits after the colon. Steps 4 and 5 ask for these names.

**Or let Docker download them,** if the owner of the repository gave you access. Make a token on GitHub that may do nothing
but read packages (a classic token with `read:packages`), and paste it when the command asks for a password:

```sh
docker login ghcr.io --username <your GitHub name>
```

You see `Login Succeeded`. The names of both images are in the notes of the release. They look like
`ghcr.io/mrredsun/umilka-app:0.3.0@sha256:<digest>`. Use them in steps 4 and 5, with everything after the `@`. Docker
downloads them when it needs them.

## 3. The identity provider

Register umilka there as a new application, or "client":

| What | Value |
| --- | --- |
| Redirect URI | `https://umilka.example.com/api/oidc/callback`, exactly, and no other |
| Client | confidential, which means that it has a secret (`client_secret_basic`) |
| Flow | response type `code`, grant type `authorization_code`, response mode `query` |
| PKCE | required, `S256` |
| Scope | `openid` |
| Claims | `sub`, which must never change for a person, in the ID token |
| ID token | signed with a key the provider publishes (RS256 or ES256, say), not encrypted, not `none` or HS256 |

Many providers have all but the first two like this by themselves. If admins should need a second factor, demand
it there.

You get a **client ID** and a **client secret**. You also need the **issuer**, exactly as the provider writes it.
Ask it, with its own address:

```sh
curl -s https://id.example.com/.well-known/openid-configuration | grep -o '"issuer": *"[^"]*"'
```

You see a line like `"issuer":"https://id.example.com"`. The part in the second pair of quotes is the issuer, with a
`/` at the end if there is one. When nothing appears, the address has a longer path: look for "issuer" or
"discovery" in the provider's documentation, and put that path in front of `/.well-known`.

## 4. The settings

```sh
install -d -m 0750 /opt/umilka
cp /opt/umilka-source/deploy/app/compose.yaml /opt/umilka/
install -m 0600 /opt/umilka-source/deploy/app/.env.example /opt/umilka/.env
openssl rand -base64 32
```

The last line prints a new secret key. Open the settings:

```sh
editor /opt/umilka/.env
```

Fill in these lines. Keep the quotes, because a secret may have any character in it.

```sh
APP_IMAGE=umilka/umilka-app:v0.3.0
PUBLIC_ORIGIN=https://umilka.example.com
SECRET_KEY='<the secret key>'
OIDC_ISSUER=https://id.example.com
OIDC_CLIENT_ID=<the client ID>
OIDC_CLIENT_SECRET='<the client secret>'
```

Leave everything else as it is. The lines about the compiler are for step 5.

**Copy `SECRET_KEY` to another place now,** such as your password manager. Without it nobody who uses an
authenticator app can sign in after you restored a backup.

## 5. The compiler

### 5a. The compiler on the same machine

```sh
cd /opt/umilka-source/deploy
cp compiler/compose.yaml /opt/umilka/compiler.yaml
cp compiler/seccomp.json app/one-machine.yaml /opt/umilka/
install -m 0644 compiler/apparmor.profile /etc/apparmor.d/umilka-jail
apparmor_parser --replace /etc/apparmor.d/umilka-jail
editor /opt/umilka/.env
```

Take away the `#` of these two lines, and fill in the second one with the compiler's image from step 2:

```sh
COMPOSE_FILE=compose.yaml:compiler.yaml:one-machine.yaml
COMPILER_IMAGE=umilka/umilka-compiler:v0.3.0
```

`COMPILER_URL` and `COMPILER_TOKEN` stay empty. Go on with [step 6](#6-start-the-app).

### 5b. The compiler in small VMs

The server looks after the VMs, from one directory. A VM holds nothing of its own.

#### The directory and the keys

```sh
install -d -m 0700 /opt/umilka-compiler
cd /opt/umilka-source/deploy/compiler
cp compile-machine.sh certificates.sh compose.yaml seccomp.json apparmor.profile /opt/umilka-compiler/
install -m 0600 .env.example /opt/umilka-compiler/.env
cd /opt/umilka-compiler
./compile-machine.sh keys
```

The last line you see begins with `ssh-ed25519`. It is a public key. You need it when you make [the VM](#the-vm).

```sh
editor .env
```

Fill in these two lines. The image is the compiler's, from step 2:

```sh
MACHINES=192.0.2.20
COMPILER_IMAGE=umilka/umilka-compiler:v0.3.0
```

#### The firewall of Proxmox

The rules that lock the VM in count only when the firewall of the whole datacenter is on. Look, on the **Proxmox
host**, as root:

```sh
pve-firewall status
```

If it says `Status: enabled/running`, go on with the next step.

*Turning it on was not tried yet for this guide. It is written from the documentation of Proxmox.*

**Turning it on can lock you out of Proxmox.** It then drops what comes in to the Proxmox host itself, except from
its own network. So do this in the web interface, in this order:

1. Datacenter, Firewall, IPSet: make a set with the name `management`. Add the address you work from.
2. Keep a root shell on the Proxmox host open.
3. Datacenter, Firewall, Options: set Firewall to Yes.
4. Open the web interface in a second window. When it does not load, run `pve-firewall stop` in the open shell
   and correct the set.

`pve-firewall status` now says `Status: enabled/running`. Your other VMs keep working as before: each has a switch
of its own.

#### The VM

Still on the **Proxmox host**, as root. The second line has the public key from above:

```sh
curl -fsSO https://raw.githubusercontent.com/mrRedSun/umilka/v0.3.0/deploy/compiler/create-vm.sh
echo 'ssh-ed25519 <the rest of the line>' > compile-machine.pub
bash create-vm.sh 120 192.0.2.20/24 192.0.2.1 192.0.2.10 compile-machine.pub
```

In the last line are, in this order: a VM number that is free, the VM's address with the size of its network, the
gateway, the server's address, and the file with the key. If your storage is not `local-lvm` or your bridge not
`vmbr0`, add their names at the end, the storage first.

The script downloads Ubuntu, checks it, writes the firewall's rules, starts the VM and shows its console. After a
minute you see a block that begins with `BEGIN SSH HOST KEY FINGERPRINTS`. Copy the `SHA256:...` from the line
that ends in `(ED25519)`. Leave the console with Ctrl+O.

#### The first connection

Back on **the server**, as root:

```sh
cd /opt/umilka-compiler
./compile-machine.sh ssh 192.0.2.20 uptime
```

It says that it does not know this host, and asks. Paste the `SHA256:...` as the answer. If it is the right machine,
you see one line with its uptime. You are never asked again.

#### Docker and the compiler

```sh
./compile-machine.sh update
./compile-machine.sh apply
```

The first command installs updates and Docker on the VM, and restarts it if they need that. The second one sends the
compiler there and starts it. Together they take a few minutes. If one stops half way, run it again. The end looks
like this:

```
== Checking 192.0.2.20
{"profiles":["rust-wasip1-v1"],"jail":"nsjail","slots":1}
notAfter=Mar 24 11:17:40 2027 GMT
no way out of the machine
```

- `"jail":"nsjail"` means that the VM has just compiled a test program in its locked box.
- `notAfter` is the last day of its certificate. The next step renews it in time.
- `no way out of the machine` means that the VM tried to reach the internet, and could not.

Now try to get in, from a machine that is **not** the server. Both commands have to end with a timeout:

```sh
curl --max-time 5 --insecure https://192.0.2.20:8787/v1/health
ssh -o ConnectTimeout=5 root@192.0.2.20
```

#### Every night

Do not leave this out. Without it the VM gets no security updates, and its certificate ends after 90 days.

```sh
cd /opt/umilka-source/deploy/compiler
cp umilka-compile-machine.service umilka-compile-machine.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now umilka-compile-machine.timer
systemctl start umilka-compile-machine.service
journalctl -u umilka-compile-machine.service -n 20 --no-pager
```

The `start` runs it once, now, and takes a minute or so. The end of the log is the check that you saw above.

## 6. Start the app

Does the certificate of your identity provider come from a CA of your own? Then add
[one more file](OPERATIONS.md#an-identity-provider-with-a-private-ca) first. With a certificate that every browser
accepts, go on.

**Everything on one machine:**

```sh
cd /opt/umilka
docker compose up --detach --wait
```

**The compiler in small VMs.** This writes the address of the VM and its secrets into the app's settings, and
starts the app:

```sh
/opt/umilka-compiler/compile-machine.sh app
```

**Both.** The command returns when the app is healthy, after half a minute at most. See for yourself:

```sh
curl --write-out '\n' http://127.0.0.1:3000/healthz
cd /opt/umilka
docker compose logs --no-log-prefix app | grep 'a compile worker'
```

The first answer is `ok`. Then look at the **last** line. It has to say `a compile worker is up`. A "compile worker" is
the app's name for a place where the compiler runs. A line before it with `does not answer` is normal, because the app
can start before the compiler does. If the last line says `does not answer` or `must not be used`, the reason is in the
same line, under `detail`.

If the app does not start, `docker compose logs app` has a line that begins with `cannot start:` or names the setting
that is wrong. Correct it in `.env` and start the app again with `docker compose up --detach --wait`.

## 7. The address and https

So far only the server itself reaches the app. nginx makes it a website. If you run another reverse proxy already,
[OPERATIONS.md](OPERATIONS.md#reverse-proxy) says what it has to do; then go on with step 8.

```sh
apt-get install --yes nginx python3-certbot-nginx
cat > /etc/nginx/sites-available/umilka <<'END'
server {
    listen 80;
    listen [::]:80;
    server_name umilka.example.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $http_host;
        proxy_set_header X-Forwarded-For $remote_addr;
        client_max_body_size 1m;
    }
}
END
ln -s /etc/nginx/sites-available/umilka /etc/nginx/sites-enabled/umilka
systemctl reload nginx
```

Now the certificate, from Let's Encrypt. The command also changes the file above to https, and renews the
certificate by itself from then on. With it you accept the terms of Let's Encrypt.

```sh
certbot --nginx --domain umilka.example.com --email you@example.com --agree-tos --no-eff-email
curl --write-out '\n' https://umilka.example.com/healthz
```

The answer is `ok`.

## 8. The first admin

The app has written a link into its log that makes the first account. It works once, for a day. After a restart of
the app there is a new one.

```sh
cd /opt/umilka
docker compose logs --no-log-prefix app | grep setupUrl | tail -n 1
```

1. Open the address after `"setupUrl":` in a browser, without the quotes.
2. Enter your name and a username, and press "Continue with SSO".
3. Sign in at your identity provider. It sends you back, and you see "Your courses".

You are the admin. The admin pages are at `https://umilka.example.com/admin`.

## 9. The first learner

1. Open `https://umilka.example.com/admin/invites` and press "Invite a learner". You see a link. It works once,
   for 7 days, and is not shown again.
2. Send it to the learner, or open it yourself in a private window to try it.
3. The learner enters a name, a username and a password, and sees "Your courses".
4. Press "Start course", go to the first program and press "Run". What it prints appears below it.

When that program ran, everything works together: the browser, nginx, the app and the compiler.

## 10. Backups

The app's data is one database. This copies it every night, and once now:

```sh
cd /opt/umilka-source/deploy/app
cp umilka-backup.service umilka-backup.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now umilka-backup.timer
systemctl start umilka-backup.service
cd /opt/umilka
docker compose run --rm backup copies
```

You see one line with the name of the copy, such as `app-2026-12-24T03-30-00Z.sqlite`.

The copies are on the same disk as the app. Before learners depend on it,
[take them off the server](OPERATIONS.md#what-the-copies-do-not-cover).

## 11. Is all of it right?

1. Restart the server with `reboot`. After a minute or two, open the site and press "Run" once more.
2. Open `https://umilka.example.com/admin/audit`. The network in the newest line has to be yours. If it begins with
   `172.` or `127.`, the app does not see who its visitors are: read
   [Reverse proxy](OPERATIONS.md#reverse-proxy).
3. See that the nightly work is planned. There is a line for `umilka-backup.timer` and, with VMs, one for
   `umilka-compile-machine.timer`:

   ```sh
   systemctl list-timers 'umilka-*' --no-pager
   ```

4. Keep a copy of `/opt/umilka/.env` and, with VMs, of the directory `/opt/umilka-compiler`, where your copy of
   `SECRET_KEY` is. All of it is secret.
5. Set up a monitor that tells you when the [site](OPERATIONS.md#when-the-app-is-not-healthy), the
   [backup](OPERATIONS.md#when-a-night-has-no-good-copy) or, with VMs, the
   [nightly run](COMPILE-MACHINE.md#what-happens-every-night) fails.

umilka runs. From here on:

- [OPERATIONS.md](OPERATIONS.md) is for the app: restore, upgrade, going back, logs.
- [COMPILE-MACHINE.md](COMPILE-MACHINE.md) is for the VMs: logs, a new token, building one again.

## Add a second compile machine

One VM compiles one program at a time. A second one halves the waiting when many learners press "Run" at once, and
compiling goes on while the first one restarts. It takes about ten minutes.

1. On the **Proxmox host**, make another VM, in the directory where `create-vm.sh` and `compile-machine.pub` are. It
   has a number and an address of its own, and the same key:

   ```sh
   bash create-vm.sh 121 192.0.2.21/24 192.0.2.1 192.0.2.10 compile-machine.pub
   ```

   Copy the `SHA256:...` of the line that ends in `(ED25519)`, as for the first one.

2. On **the server**, add its address to `MACHINES`, with a comma and no space:

   ```sh
   cd /opt/umilka-compiler
   sed -i 's/^MACHINES=.*/&,192.0.2.21/' .env
   grep MACHINES .env
   ```

   You see `MACHINES=192.0.2.20,192.0.2.21`.

3. Connect to it once, with the `SHA256:...` as the answer. Then set it up and tell the app:

   ```sh
   ./compile-machine.sh ssh 192.0.2.21 uptime
   ./compile-machine.sh update 192.0.2.21
   ./compile-machine.sh apply 192.0.2.21
   ./compile-machine.sh app
   ```

   The app is away for a few seconds.

4. See that it uses both:

   ```sh
   cd /opt/umilka
   docker compose logs --no-log-prefix app | grep 'a compile worker is up'
   ```

   There is one line with `"worker":1` and one with `"worker":2`.

The nightly run looks after both from now on, one after the other. Repeat this for a third one.
[Taking one away](COMPILE-MACHINE.md#take-one-away) is in the other document.

## Move the compiler into a VM later

For somebody who began with everything on one machine. The site is away for a few seconds, at the end.

1. Do all of [5b](#5b-the-compiler-in-small-vms). The app does not notice.
2. Take the compiler on this machine out of the settings, and start the app with the VM. The last command removes the
   compiler that ran here:

   ```sh
   cd /opt/umilka
   sed -i -E 's/^(COMPOSE_FILE|COMPILER_IMAGE)=/#&/' .env
   /opt/umilka-compiler/compile-machine.sh app
   docker compose up --detach --wait --remove-orphans
   ```

3. Look for `a compile worker is up`, as in [step 6](#6-start-the-app).
