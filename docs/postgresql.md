# TSRM PostgreSQL

The website uses PostgreSQL 17 through a server-only connection pool. Search
uses `hybrid_search`. The dashboard reads the same database as the page view,
session, download and system metrics writers. Manual images and ZIPs stay on disk.

## Start an empty cluster

Run these commands from the repository root as the deployment user on Linux.
The official PostgreSQL image uses the Compose volume `tsrm_pgdata`. Only
127.0.0.1:5432 is published. Docker starts the database on reboot.

```bash
umask 077
install -d -m 700 "$HOME/.config/tsrm"
(set -C; openssl rand -hex 36 > "$HOME/.config/tsrm/postgres_password")
# The container user needs to read the mounted file inside the private directory.
chmod 0444 "$HOME/.config/tsrm/postgres_password"
docker compose up -d --wait postgres
admin() { docker compose exec -T -u postgres postgres psql -X -v ON_ERROR_STOP=1 -U postgres "$@"; }
admin -d postgres < scripts/postgres_roles.sql
admin -d postgres -c 'ALTER DATABASE tsrm OWNER TO tsrm_owner'
```

Initialize a **new empty database** with the following commands. When migrating
an existing site, restore the dump instead of running setup.

```bash
(echo 'SET ROLE tsrm_owner;'; cat scripts/setup.sql) | admin -d tsrm
admin -d tsrm < scripts/postgres_grants.sql
```

## Credentials and metrics

Use `docker compose exec -u postgres postgres psql -d postgres` and run
`\password tsrm_app` and `\password tsrm_metrics`. Use separate, random
passwords. Hex strings work in both configuration formats below.

Add the following to `website/.env.local`, replacing the placeholder. Keep the
file private with mode 0600. Restart the website after changing the connection.

```dotenv
DATABASE_URL=postgresql://tsrm_app:APP_PASSWORD@127.0.0.1:5432/tsrm
```

The metrics collector needs the host's `psql` client. Give
`~/.config/tsrm/metrics.pgpass` mode 0600 and the following single line.

```text
127.0.0.1:5432:tsrm:tsrm_metrics:METRICS_PASSWORD
```

Run `scripts/collect_metrics.sh` once to test it. The production user's crontab
runs `/home/ubuntu/app/scripts/collect_metrics.sh` every minute.

The Python importers use `INGEST_DATABASE_URL` with a separate account
authorized to upsert data under the table's row security policies. The
website and metrics accounts cannot replace manual content.

## Backup and recovery

Create a private application backup. The archive includes the public tables,
functions, identity sequences, indexes and policies. Store a copy off the host
according to your backup policy. Protect it as visitor data.

```bash
umask 077
mkdir -p "$HOME/backups"
archive="$HOME/backups/tsrm-$(date -u +%Y%m%d-%H%M%S).dump"
docker compose exec -T -u postgres postgres pg_dump -Fc -n public --no-owner --no-privileges -d tsrm > "$archive"
```

Restore to a **new database** on a cluster with the roles above. For a new
cluster with an empty `tsrm` database, use `target=tsrm` and skip CREATE DATABASE.
The dump contains its own public schema. Dropping the default empty schema
without CASCADE will fail if it already contains objects.

```bash
target=tsrm_restore
admin -d postgres -c "CREATE DATABASE $target OWNER tsrm_owner"
admin -d "$target" -c 'DROP SCHEMA public'
docker compose exec -T -u postgres postgres pg_restore --exit-on-error --single-transaction \
  --role=tsrm_owner --no-owner --no-privileges -d "$target" < "$archive"
admin -d "$target" < scripts/postgres_grants.sql
admin -d "$target" -c "SELECT model, count(*) FROM manual_pages GROUP BY model"
admin -d "$target" -c "SELECT count(*) FROM hybrid_search('timing belt',20,'mk3')"
```

Verify row counts and sequence positions against the source, exercise the
search and stats APIs, then point the app and metrics job at the restored
database. Reapply the grants after changing functions in the public schema.
Keep the original database until the replacement passes verification.
