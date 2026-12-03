# rpi-ansible

Ansible playbook to configure a Raspberry Pi with Docker, Immich, Jellyfin, Copyparty, Immich Public Proxy, Mindfull, Cloudflare Tunnel, and Tailscale.

## Prerequisites

- Ansible installed on your Mac: `brew install ansible`
- Required collections:
  ```bash
  ansible-galaxy collection install ansible.posix community.docker
  ```
- SSH access to the Pi (password or key-based)

## Roles

| Role | What it does |
|---|---|
| `system` | Installs LVM2, activates the photos LVM volume, mounts it |
| `docker` | Installs Docker Engine + Compose plugin, configures log rotation, schedules weekly prune |
| `tailscale` | Installs Tailscale, joins the tailnet |
| `immich` | Deploys Immich via Docker Compose |
| `jellyfin` | Deploys Jellyfin via Docker Compose with Tailscale-only access |
| `copyparty` | Deploys authenticated browser uploads to the Jellyfin media folders |
| `immich_public_proxy` | Deploys Immich Public Proxy via a separate Docker Compose project |
| `mindfull` | Deploys Mindfull via a separate Docker Compose project |
| `cloudflared` | Deploys Cloudflare Tunnel via a separate Docker Compose project |

## Configuration

All variables are in `group_vars/rpi.yml`. Most are driven by environment variables at run time.

| Env var | Default | Required | Description |
|---|---|---|---|
| `RPI_HOST` | `raspberrypi.local` | No | IP or hostname of the Pi |
| `RPI_USER` | `pi` | No | SSH user and Docker group member |
| `PHOTOS_LV_PATH` | _(none)_ | Yes | Device path of the LVM logical volume to mount (e.g. `/dev/Photos/photos`) |
| `PHOTOS_PATH` | `/mnt/photos` | No | Mount point for the photos LVM volume |
| `TAILSCALE_AUTH_KEY` | _(none)_ | Yes | Auth key from the Tailscale admin console (Settings → Keys) |
| `JELLYFIN_VERSION` | `12.3` | No | Official Jellyfin Docker image tag |
| `JELLYFIN_CONFIG_PATH` | `/home/<user>/jellyfin/config` | No | Persistent settings, SQLite database, and metadata; use local storage, preferably SSD |
| `JELLYFIN_CACHE_PATH` | `/home/<user>/jellyfin/cache` | No | Persistent cache and temporary transcodes |
| `JELLYFIN_MEDIA_PATH` | `<PHOTOS_PATH>/media` | No | Media library, mounted read-only inside Jellyfin |
| `JELLYFIN_PORT` | `8096` | No | Host port, published only on the Pi's Tailscale IPv4 |
| `COPYPARTY_VERSION` | `1.20.26` | No | Official `copyparty/ac` Docker image tag |
| `COPYPARTY_PORT` | `3923` | No | Upload UI port, published only on the Pi's Tailscale IPv4 |
| `COPYPARTY_USERNAME` | SSH user | No | Upload account name; letters, digits, underscores, and hyphens |
| `IMMICH_UPLOAD_LOCATION` | `/mnt/photos/immich` | No | Path where Immich stores uploaded photos and videos |
| `IMMICH_DB_DATA_LOCATION` | `/home/pi/immich/postgres` | No | Path where Postgres data is stored (must be local, not a network share) |
| `IMMICH_VERSION` | `v3.4.2` | No | Immich version to deploy |
| `IMMICH_PUBLISHED_HOST` | `tailscale` | No | Host interface for private Immich port publishing; `tailscale` auto-detects the Pi's Tailscale IPv4 |
| `IMMICH_PUBLISHED_PORT` | `2283` | No | Host port for private Immich |
| `IMMICH_INTERNAL_NETWORK` | `immich_default` | No | Immich Docker network used by Immich Public Proxy to reach Immich |
| `IMMICH_PUBLIC_NETWORK` | `immich_public` | No | Shared Docker network between Immich Public Proxy and Cloudflare Tunnel |
| `IMMICH_PUBLIC_PROXY_VERSION` | `2.5.0` | No | immich-public-proxy Docker image tag |
| `IMMICH_PUBLIC_PROXY_PUBLIC_BASE_URL` | `https://photos.vinayakakv.com` | No | Public URL used in shared Immich links |
| `IMMICH_PUBLIC_PROXY_HOST` | `127.0.0.1` | No | Host interface for immich-public-proxy port publishing |
| `IMMICH_PUBLIC_PROXY_PORT` | `3000` | No | Host port for immich-public-proxy |
| `IMMICH_PUBLIC_PROXY_ALLOW_DOWNLOAD_ALL` | `1` | No | Download-all behavior: `0` disables, `1` follows Immich share setting, `2` always allows |
| `IMMICH_PUBLIC_PROXY_LIGHTBOX_SHOW_DOWNLOAD` | `true` | No | Show the lightbox download button when downloads are allowed |
| `MINDFULL_VERSION` | `latest` | No | Mindfull Docker image tag; prefer an immutable `sha-<commit>` tag when available |
| `MINDFULL_BIND_ADDRESS` | `0.0.0.0` | No | Host interface for Mindfull port publishing |
| `MINDFULL_PORT` | `3001` | No | Host port for Mindfull |
| `MINDFULL_BACKUP_PATH` | `/mnt/photos/mindfull/backups` | No | Host directory for Mindfull SQLite snapshots |
| `MINDFULL_TIMEZONE` | `Asia/Kolkata` | No | Timezone used by the Mindfull backup scheduler |
| `BACKUP_LOCAL_TIME` | `03:00` | No | Daily backup time in `MINDFULL_TIMEZONE` |
| `BACKUP_DAILY_RETENTION` | `7` | No | Number of recent daily backups to retain |
| `BACKUP_WEEKLY_RETENTION` | `4` | No | Number of older weekly backups to retain |
| `CLOUDFLARED_VERSION` | `2026.6.0` | No | cloudflared Docker image tag |
| `CLOUDFLARED_TUNNEL_TOKEN` | _(none)_ | Yes | Token from the Cloudflare Tunnel setup screen |
| `TZ` | `Asia/Kolkata` | No | Timezone for Immich containers (e.g. `Europe/London`) |

`immich_db_password` is stored as an Ansible Vault encrypted value in `group_vars/rpi.yml`.
To set it: `ansible-vault encrypt_string 'yourpassword' --name 'immich_db_password'`

`mindfull_pairing_code` should also be stored as an Ansible Vault encrypted value in `group_vars/rpi.yml`.
To set it: `ansible-vault encrypt_string 'replace-with-a-long-random-value' --name 'mindfull_pairing_code'`

## Run

```bash
RPI_HOST=192.168.1.100 RPI_USER=pi \
PHOTOS_LV_PATH=/dev/Photos/photos \
TAILSCALE_AUTH_KEY=tskey-auth-... \
CLOUDFLARED_TUNNEL_TOKEN=eyJhIjoi... \
ansible-playbook playbook.yml --ask-pass --ask-become-pass --ask-vault-pass
```

## Immich

### Automatic camera timezone correction (optional)

`roles/immich_tz_fixer` deploys a dependency-free Bun HTTP service as its own
Compose project, joining `immich_default`. It has no published ports or access to
the photo filesystem/database. Ansible manages a per-user Immich workflow through
`GET/POST /api/workflows` and `PUT /api/workflows/{id}`; no UI setup is needed.
The workflow uses `AssetMetadataExtraction` and `immich-plugin-core#webhook`, as
verified against Immich v3.4.1. Existing workflows are left alone; the managed
workflow is identified by its stable name and updated only on configuration drift.

Set these variables in inventory/group vars; encrypt secrets with Ansible Vault:

```yaml
immich_tz_enabled: true
immich_tz_dry_run: true
immich_tz_api_key: <vault-encrypted API key>
immich_tz_workflow_api_key: <vault-encrypted provisioning key>
immich_tz_webhook_secret: <vault-encrypted random secret, at least 32 characters>
```

The runtime key needs `asset.read` and `asset.update`. The provisioning key needs
`workflow.read`, `workflow.create`, and `workflow.update`. Both must belong to the
photo owner. If a single key has all those permissions, omit
`immich_tz_workflow_api_key` to reuse the runtime key. The provisioning key is not
placed in the container configuration. The receiver config is deployed with mode
0600 and secret-bearing Ansible tasks use `no_log`.

```bash
RPI_HOST=100.94.123.110 RPI_USER=viyk \
ansible-playbook playbook.yml --tags immich_tz_fixer --ask-pass --ask-become-pass --ask-vault-pass
```

Immich must already be running. `immich_tz_api_url` defaults to
`http://<ansible_host>:2283`; override it if the Pi reaches Immich differently.
The new workflow will also appear in Immich's `/workflows` UI. Ansible will
overwrite manual edits to that managed workflow on the next deployment.

The service handles DJI `PP-041` images with UTC or absent timezone, plus
Canon and Nikon images with absent timezone only. Nikon make values `NIKON` and
`NIKON CORPORATION` are supported; make matching ignores case and surrounding
spaces. Any recorded Canon/Nikon timezone, including UTC, is preserved. It assigns `+05:30` to Immich's local capture clock, preserving seconds
and subseconds; it never converts that clock forward by 5:30. Other cameras,
videos, trashed assets, and existing non-UTC zones are skipped. This rule assumes
that these cameras' clocks are set to Indian time; disable the workflow when that
assumption no longer holds (for example, travel with a different camera clock).

Start in dry-run mode, inspect `docker compose logs` in
`/home/<user>/immich-tz-fixer`, then set `immich_tz_dry_run: false` and rerun the
role to apply future corrections. Dry-run events are not automatically replayed;
re-extract metadata for those assets to trigger the workflow again.

Authenticated webhook events are persisted in `data/jobs.sqlite` before HTTP 202
is returned. One worker processes them sequentially and retries failures up to
eight times with exponential backoff. Duplicate pending events coalesce, and
each attempt reads current metadata before deciding whether to update. The
`history` table retains pre-change metadata and outcomes; `jobs.status='failed'`
identifies exhausted retries. Back up this directory and monitor failed jobs.
There is no periodic reconciliation: an event that never reaches the receiver
needs metadata re-extraction to be delivered again. Immich workflow logs alone
do not prove that a correction completed; consult the receiver's history.

Setting `immich_tz_enabled: false` skips provisioning; it does not uninstall an
existing service or disable its workflow. To pause corrections, disable the
workflow in Immich (and leave this role skipped), or redeploy with dry-run true.
No existing-photo backfill runs during deployment.

Run service tests locally with `bun test roles/immich_tz_fixer/files`. The tests
use a mock Immich API and temporary SQLite database. The image pins Bun 1.4.5;
no npm packages or package-install step are required.

API references: [workflow controller](https://github.com/immich-app/immich/blob/v3.4.1/server/src/controllers/workflow.controller.ts),
[workflow schema](https://github.com/immich-app/immich/blob/v3.4.1/server/src/dtos/workflow.dto.ts),
[webhook payload](https://github.com/immich-app/immich/blob/v3.4.1/packages/plugin-core/src/index.ts).

Available at `http://<pi-tailscale-ip>:2283` after the playbook completes. This keeps the full Immich app off the public network path by default while allowing private tailnet access.

Set `IMMICH_PUBLISHED_HOST=127.0.0.1` if you want Immich reachable only from the Pi itself, or `IMMICH_PUBLISHED_HOST=0.0.0.0` if you intentionally want it bound on every interface.

The Immich role also installs `immich-compose.service`, a boot-time systemd unit that runs `docker compose up -d --force-recreate --wait` after Docker, networking, and Tailscale are available. Compose recreates the containers at boot, waits for Postgres and Redis to become healthy, and then starts Immich with the project network and service DNS in a clean state.

## Jellyfin

Deploy only Jellyfin onto the existing Pi (Docker, Tailscale, and the photos disk must already be available):

```bash
RPI_HOST=100.94.123.110 RPI_USER=viyk \
ansible-playbook playbook.yml --tags jellyfin --ask-pass --ask-become-pass
```

Enter SSH and sudo passwords at the terminal prompts. This tagged run does not use the Immich or Mindfull vault secrets and does not need a vault password.

Open `http://100.94.123.110:8096` while connected to Tailscale and complete the setup wizard to create the administrator account. Add separate libraries using the container paths `/media/movies`, `/media/tv`, and `/media/music`. Their host paths are `/mnt/photos/media/movies`, `/mnt/photos/media/tv`, and `/mnt/photos/media/music` by default. Copy media into those host directories as the SSH user; Jellyfin has read-only access to the media.

The official ARM64 container runs as the SSH user's UID/GID. SQLite and settings persist under `/home/<user>/jellyfin/config`; no separate database container is needed. The role checks for a 64-bit ARM OS, a mounted photos disk, and an assigned Tailscale address before creating data directories. Jellyfin uses its own Docker network, with only TCP port 8096 published on Tailscale. DLNA and LAN discovery are not enabled.

`jellyfin-compose.service` recreates the container after Docker, Tailscale, and its storage mounts are available, rebuilding its Docker network attachment and published port at boot. It checks the Tailscale HTTP health endpoint after Compose reports the container healthy and retries failed starts while Tailscale comes online. Docker's `on-failure` policy restarts a crashed container; systemd handles boot startup so Docker does not start it before the media disk is mounted.

For Pi playback, start with Direct Play: disable video playback transcoding in each user's playback permissions and leave hardware acceleration disabled. Unsupported formats may fail to play with video transcoding disabled. Test your actual clients, including subtitles, before enabling additional processing. Initially leave trickplay and chapter image extraction disabled to reduce background load alongside Immich. These settings are configured in Jellyfin after the setup wizard; Ansible does not overwrite user accounts or library settings.

Back up the complete persistent config directory before upgrading `JELLYFIN_VERSION`; stop Jellyfin for a manual file backup, or use Jellyfin's built-in backup feature and copy the resulting backup off the Pi. The media files require their own backup. A backup on the same physical disk does not protect against disk failure. Cache does not need backing up. Database migrations may prevent reverting to an older image without restoring the backup.

After deployment, the role checks container health and the private HTTP `/health` endpoint. To inspect on the Pi:

```bash
sudo systemctl status jellyfin-compose.service
sudo docker ps --filter name=jellyfin
sudo docker logs --tail 50 jellyfin
```

## Copyparty uploads

Copyparty uses the official `copyparty/ac` image as a separate Compose stack under `/home/<user>/copyparty`. Deploy it onto the configured Pi with:

```bash
RPI_HOST=100.94.123.110 RPI_USER=viyk \
ansible-playbook playbook.yml --tags copyparty --ask-pass --ask-become-pass
```

Open `http://100.94.123.110:3923` while connected to Tailscale. The username defaults to `viyk` for that command. A random password is generated once on the Pi and preserved across deployments. Read it privately in your SSH terminal:

```bash
cat /home/viyk/copyparty/upload-password
```

The password and generated server configuration are readable only by the service user/root; neither is committed to Git or printed by Ansible. To rotate the password, replace the contents of `upload-password` on the Pi and rerun the Copyparty role.

Log in, choose Music (`/music`), Movies (`/movies`), or TV (`/tv`), then drag files or folders into the browser. These map to the existing `JELLYFIN_MEDIA_PATH` subdirectories. The account can browse, download, upload, rename, move, and delete files within those libraries (`rwmd` permissions). Copyparty's host write access is limited to its configuration directory and the mounted media directory; Jellyfin retains its read-only media mount.

Use the resumable browser uploader for large files. `dotpart` hides unfinished uploads, and one parallel upload chunk is selected by default to reduce HDD load. Upload indexes live on the system disk under `copyparty/config/hists`; automatic thumbnails and broad filesystem scanning are disabled. Jellyfin's real-time library monitoring discovers completed files, or you can start a manual library scan. Copyparty does not automatically convert or rename uploads: audio-only Matroska recordings intended for a Music library should use `.mka` rather than `.mkv`.

`copyparty-compose.service` requires the photos mount and recreates the container after Docker and Tailscale start, then checks the upload UI through the private address. The Ansible role verifies that anonymous library listing is denied and the upload account can access all three libraries. No public tunnel or LAN listener is configured.

## Immich Public Proxy

Public shared links are served by `immich-public-proxy` at `http://127.0.0.1:3000` on the Pi by default. Put a public HTTPS tunnel or reverse proxy in front of that local endpoint for `https://photos.vinayakakv.com`.

Immich Public Proxy runs as a separate Docker Compose project from Immich. It joins the Immich internal network named by `IMMICH_INTERNAL_NETWORK` to reach `http://immich-server:2283`, and it joins `IMMICH_PUBLIC_NETWORK` so Cloudflare Tunnel can reach the proxy.

## Mindfull

Mindfull runs from `ghcr.io/vinayakakv/mind-full` as a separate Docker Compose project under `/home/<user>/mindfull`.

By default it binds to `0.0.0.0:3001`, so it is reachable on the Pi's LAN and Tailscale addresses at `http://<pi-ip>:3001`.

Daily SQLite snapshots are stored at `/mnt/photos/mindfull/backups` by default. This is on the same mounted disk as Immich but outside Immich's `/mnt/photos/immich` data directory. The live Mindfull database remains in its separate Docker volume.

The role is skipped unless the vault variable `mindfull_pairing_code` is set.

## Cloudflare Tunnel

Create a remotely managed tunnel in the Cloudflare Zero Trust dashboard, then use the token from the setup screen as `CLOUDFLARED_TUNNEL_TOKEN`.

In the tunnel's public hostname settings, route:

```text
photos.vinayakakv.com -> HTTP -> immich-public-proxy:3000
```

The `cloudflared` container runs in its own Compose project and joins the same `IMMICH_PUBLIC_NETWORK` Docker network as Immich Public Proxy. It does not publish any host ports.
