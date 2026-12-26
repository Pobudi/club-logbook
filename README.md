# AKŻ AGH — dziennik rejsów (self-hosted)

    cp .env.example .env        # set AKZ_ADMIN_PASSWORD (min. 8 characters)
    docker compose up -d --build

Site: http://<server>:8080 · first login: `admin` + the password from `.env`.

All data (voyages, slide layouts, framing, photo authors, photos, logins) is kept in the
`akz-data` Docker volume (`/data`), so it survives restarts, rebuilds and redeploys.
`/data/snapshots` keeps a daily copy of the database (last 30 days).

Moving data from the claude.ai version: there, Admin panel → "Przeniesienie na własny
serwer" → Przygotuj dane → Kopiuj do schowka. Here, Admin panel → "Kopia zapasowa" →
paste → Wczytaj wklejone dane.

Backups: Admin panel → "Pobierz kopię (.tar)". Restore with "Wczytaj kopię z pliku…".

Updating the site: `docker compose up -d --build`. Never run `docker compose down -v`:
`-v` deletes the volume with all the data.

Environment: ADMIN_LOGIN / ADMIN_PASSWORD (only used while there is no admin account),
TRUST_PROXY=1 (behind an HTTPS reverse proxy), MAX_UPLOAD_MB (50, per photo; nginx is set to 55m by the deploy), UPLOADS_PER_DAY
per visitor IP (300), SESSION_HOURS (72).

## Off-site backup to a bucket (recommended)

Every uploaded photo is copied to an S3-compatible bucket right after upload; `db.json` (texts, layouts,
settings, accounts) at most every 10 minutes after a change, plus one dated copy a day (`db/YYYY-MM-DD.json`,
the newest 60 kept). Photos that can't be sent wait in `/data/s3-backup-queue.json`; on start and once a day
the bucket is compared with the disk and anything missing is sent again. Photos deleted for good on the site
stay in the bucket. Works with Oracle Object Storage (Always Free), Cloudflare R2, Backblaze B2 or AWS S3.

Oracle Object Storage setup (Console):
1. Storage → Buckets → Create bucket `akz-backup` (Standard tier). Optionally turn on Object Versioning.
2. Profile → your user → Customer secret keys → Generate secret key. Copy the secret (shown once) and the Access key.
3. The endpoint is `https://<namespace>.compat.objectstorage.<region>.oraclecloud.com`
   (namespace: Profile → Tenancy; region e.g. `eu-frankfurt-1`).
4. On the VM, in `.env` next to `docker-compose.yml`:

       BACKUP_S3_ENDPOINT=https://<namespace>.compat.objectstorage.<region>.oraclecloud.com
       BACKUP_S3_REGION=<region>
       BACKUP_S3_BUCKET=akz-backup
       BACKUP_S3_KEY=<access key>
       BACKUP_S3_SECRET=<secret key>

   then `sudo docker compose up -d`. The admin panel (Ustawienia) shows how many photos are in the bucket.

Restore onto a new server (same `.env`, empty data volume), before the first start:

    sudo docker compose run --rm akz node /app/restore-s3.js /data
    sudo docker compose up -d

It downloads `db.json` and every photo; running it again only fetches what is missing.
`--date YYYY-MM-DD --force` restores that day's copy of the data instead of the newest.

## Off-site backup to GitHub

Every uploaded photo is copied to a private GitHub repo right after upload, and the data file
(`db.json`: voyages edited on the site, slide layouts, framing, authors, upload queue, admin
accounts) a minute after any change. Photos that can't be sent wait in `/data/backup-queue.json`
and are retried every 5 minutes; on start the server sends anything the repo is missing.

Setup: create a **private** repo (e.g. `club-logbook-backup`) and a fine-grained token limited to
that repo with *Contents: Read and write*, then in `.env` on the VM:

    GITHUB_BACKUP_REPO=Pobudi/club-logbook-backup
    GITHUB_BACKUP_TOKEN=github_pat_...

and run `./deploy/deploy.sh`. The admin panel shows the backup status.

Restore: `git clone` the backup repo, `tar -cf kopia.tar db.json blobs`, then in the admin panel
→ Kopia zapasowa → "Wczytaj kopię z pliku…".

## Photos on a separate data disk (recommended on a new VM)

Terminating an instance can delete its boot disk; a separately attached block volume is never deleted with it.
Attach a block volume to the VM (paravirtualized, device `/dev/oracleoci/oraclevdb`), then once:

    sudo mkfs.ext4 -L akzdata /dev/oracleoci/oraclevdb          # only on a new, empty volume
    sudo mkdir -p /mnt/akz-data
    echo 'LABEL=akzdata /mnt/akz-data ext4 defaults,_netdev,nofail 0 2' | sudo tee -a /etc/fstab
    sudo mount -a && sudo chown 1000:1000 /mnt/akz-data

and put `AKZ_DATA=/mnt/akz-data` in `.env` before the first `docker compose up -d`.
If the instance is ever lost: new VM, attach the same volume, mount it (skip `mkfs`!), same `.env`, `docker compose up -d`.
