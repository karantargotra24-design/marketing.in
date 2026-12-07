#!/usr/bin/env bash
# Logical backup of the Growth OS data (schema "agency" + migration log). Run daily from cron/CI.
#   DATABASE_URL=postgres://... BACKUP_DIR=./backups RETENTION_DAYS=14 scripts/backup.sh
# Use the Supabase *session/direct* connection (port 5432) for pg_dump, not the transaction pooler.
# Restore drill (target must already have Supabase auth.users, or run the local shim first):
#   pg_restore --no-owner -d <target> growth-os-<stamp>.dump && pg_restore --no-owner -d <target> growth-os-<stamp>.migrations.dump
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
DIR="${BACKUP_DIR:-./backups}"; KEEP="${RETENTION_DAYS:-14}"
mkdir -p "$DIR"; chmod 700 "$DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="$DIR/growth-os-$STAMP.dump"
# Note: pg_dump ignores --schema when --table is also given, so the migration log is a second file.
pg_dump --format=custom --no-owner --no-privileges --schema=agency --file="$FILE" "$DATABASE_URL"
pg_dump --format=custom --no-owner --no-privileges --table=public.scapeos_migrations --file="$DIR/growth-os-$STAMP.migrations.dump" "$DATABASE_URL"
pg_restore --list "$FILE" > /dev/null   # verify the archive is readable
chmod 600 "$FILE" "$DIR/growth-os-$STAMP.migrations.dump"
find "$DIR" -name 'growth-os-*' -mtime "+$KEEP" -delete
SIZE=$(stat -c %s "$FILE" 2>/dev/null || stat -f %z "$FILE")
# Record the run so Settings → System shows the last verified backup (no file paths or secrets stored).
psql "$DATABASE_URL" -q -c "insert into agency.job_runs (job, status, detail) values ('backup', 'success', jsonb_build_object('bytes', $SIZE, 'verified', true))" >/dev/null || echo "warning: could not record backup run"
echo "backup ok: $FILE ($(du -h "$FILE" | cut -f1))"
