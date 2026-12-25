#!/usr/bin/env bash
# Daily compressed Postgres backup for a self-hosted Contest Atlas deployment.
#
#   deploy/backup-postgres.sh [--dry-run]
#
# Runs `pg_dump` inside the `atlas-postgres` container, gzips the dump to
# `$BACKUP_DIR/atlas-YYYY-MM-DD.sql.gz`, restricts it to mode 600, and prunes
# backups older than 14 days. Credentials are never hardcoded: the script uses
# the container's local Postgres access. If your container requires a password,
# export PGPASSWORD in the environment (or use a .pgpass inside the container);
# the value is forwarded through docker without being printed.
#
# Example cron (03:15 every day):
#   15 3 * * * /opt/contest-atlas/deploy/backup-postgres.sh >> /var/log/atlas-backup.log 2>&1

set -euo pipefail

CONTAINER="${ATLAS_PG_CONTAINER:-atlas-postgres}"
DB_USER="${POSTGRES_USER:-atlas}"
DB_NAME="${POSTGRES_DB:-atlas}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/contest-atlas}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

DRY_RUN=0
for arg in "$@"; do
  case "$arg" in
    --dry-run)
      DRY_RUN=1
      ;;
    -h|--help)
      sed -n '1,22p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "[backup] unknown option: $arg" >&2
      exit 2
      ;;
  esac
done

if ! [[ "$RETENTION_DAYS" =~ ^[0-9]+$ ]] || [ "$RETENTION_DAYS" -lt 1 ]; then
  echo "[backup] RETENTION_DAYS must be a positive integer" >&2
  exit 2
fi

DATE="$(date -u +%F)"
TARGET="${BACKUP_DIR}/atlas-${DATE}.sql.gz"
TMP="${TARGET}.tmp.$$"

DOCKER_ARGS=()
if [ -n "${PGPASSWORD:-}" ]; then
  # `-e NAME` (no value) forwards the host environment variable without putting
  # the secret on the command line.
  DOCKER_ARGS+=(-e PGPASSWORD)
fi

PRUNE_CMD=(find "$BACKUP_DIR" -maxdepth 1 -type f -name 'atlas-*.sql.gz' -mtime "+${RETENTION_DAYS}")
DUMP_DISPLAY="docker exec${DOCKER_ARGS[*]:+ ${DOCKER_ARGS[*]}} ${CONTAINER} pg_dump -U ${DB_USER} -d ${DB_NAME} | gzip -9 > ${TARGET}"

if [ "$DRY_RUN" -eq 1 ]; then
  echo "[backup] dry run: no files will be written and no docker command will run"
  echo "[backup] backup dir: ${BACKUP_DIR}"
  echo "[backup] target: ${TARGET} (mode 600)"
  echo "[backup] dump command: ${DUMP_DISPLAY}"
  echo "[backup] retention: keep ${RETENTION_DAYS} days; would remove files older than ${RETENTION_DAYS} days:"
  if [ -d "$BACKUP_DIR" ]; then
    "${PRUNE_CMD[@]}" -print | sort || true
  else
    echo "  (backup dir does not exist yet)"
  fi
  exit 0
fi

if ! command -v docker >/dev/null 2>&1; then
  echo "[backup] docker is not installed or not on PATH" >&2
  exit 1
fi

umask 077
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

cleanup() {
  rm -f "$TMP"
}
trap cleanup EXIT

echo "[backup] dumping ${DB_NAME} from ${CONTAINER} to ${TARGET}"
if ! docker exec "${DOCKER_ARGS[@]}" "$CONTAINER" pg_dump -U "$DB_USER" -d "$DB_NAME" | gzip -9 > "$TMP"; then
  echo "[backup] pg_dump failed" >&2
  exit 1
fi
chmod 600 "$TMP"
mv "$TMP" "$TARGET"
chmod 600 "$TARGET"
echo "[backup] wrote ${TARGET} ($(wc -c < "$TARGET") bytes, mode 600)"

echo "[backup] pruning backups older than ${RETENTION_DAYS} days in ${BACKUP_DIR}"
"${PRUNE_CMD[@]}" -print -delete | sed 's/^/[backup] removed /' || true
echo "[backup] done"
