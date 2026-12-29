#!/usr/bin/env bash
# Atomic deploy for a verified Contest Atlas slim release.
#
#   deploy/deploy-release.sh \
#     --package <release-dir-or.tar.gz> \
#     --releases-dir <releases-root> --release-id <id> \
#     --current <current-symlink> --service <systemd-unit> \
#     --env-file <app-env-file> --health-url <url>
#
# Works with a non-root deployment user: it only writes inside --releases-dir
# and the --current symlink, and defaults to `systemctl --user`. Override
# ATLAS_SYSTEMCTL (for example "sudo -n systemctl") when using a system unit.
#
# Safety order:
#   1. hard disk gate on / (>= 5 GiB free) and advisory lock (deploy/rollback)
#   2. reject real directory / broken / outside-releases --current BEFORE any
#      package verification or migration (see docs for one-time conversion)
#   3. parse only DATABASE_URL/PORT from --env-file without executing shell
#   4. verify the package input manifest/hashes/versions/source/tar rules
#   5. extract/copy to a mktemp staging dir and re-verify the staged tree
#   6. preflight DATABASE_URL (non-empty and connectable)
#   7. move candidate into releases dir (never overwrite), run migrations,
#      confirm all pending migrations are recorded; migration failure never
#      switches the symlink
#   8. atomically replace --current with a temp symlink + mv -Tf
#   9. restart service and poll the real /api/agent/v1/health envelope; on
#      failure atomically restore the previous release and restart it
set -euo pipefail

RELEASE_PREFIX="deploy"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"
# shellcheck source=deploy/lib-release-common.sh
. "$SCRIPT_DIR/lib-release-common.sh"

PACKAGE_PATH=""
RELEASES_DIR=""
RELEASE_ID=""
CURRENT_LINK=""
SERVICE=""
ENV_FILE=""
HEALTH_URL=""
HEALTH_ATTEMPTS="30"
HEALTH_INTERVAL="1"

usage() {
  cat <<'EOF'
Usage: deploy/deploy-release.sh --package <dir|tar.gz> --releases-dir <dir>
         --current <symlink> --service <unit> [options]

Options:
  --release-id <id>        Directory name under --releases-dir (default: release-<UTC timestamp>)
  --env-file <path>        EnvironmentFile to read DATABASE_URL/PORT from (not shell-evaluated)
  --health-url <url>       Health endpoint (default: ATLAS_HEALTH_URL or
                           http://127.0.0.1:${PORT:-3000}/api/agent/v1/health)
  --health-attempts <n>    Poll attempts after restart (default: 30)
  --health-interval <s>    Seconds between polls (default: 1)
  -h, --help               Show this help
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --package) PACKAGE_PATH="${2:-}"; shift 2 ;;
    --releases-dir) RELEASES_DIR="${2:-}"; shift 2 ;;
    --release-id) RELEASE_ID="${2:-}"; shift 2 ;;
    --current) CURRENT_LINK="${2:-}"; shift 2 ;;
    --service) SERVICE="${2:-}"; shift 2 ;;
    --env-file) ENV_FILE="${2:-}"; shift 2 ;;
    --health-url) HEALTH_URL="${2:-}"; shift 2 ;;
    --health-attempts) HEALTH_ATTEMPTS="${2:-}"; shift 2 ;;
    --health-interval) HEALTH_INTERVAL="${2:-}"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) release_die "unknown option: $1" ;;
  esac
done

[ -n "$PACKAGE_PATH" ] || release_die "--package is required"
[ -n "$RELEASES_DIR" ] || release_die "--releases-dir is required"
[ -n "$CURRENT_LINK" ] || release_die "--current is required"
[ -n "$SERVICE" ] || release_die "--service is required"
[ -d "$PACKAGE_PATH" ] || [ -f "$PACKAGE_PATH" ] || release_die "package not found: $PACKAGE_PATH"
[[ "$HEALTH_ATTEMPTS" =~ ^[0-9]+$ ]] && [ "$HEALTH_ATTEMPTS" -ge 1 ] || release_die "--health-attempts must be a positive integer"
[[ "$HEALTH_INTERVAL" =~ ^[0-9]+([.][0-9]+)?$ ]] || release_die "--health-interval must be a non-negative number"

# Read-only preflight before creating/changing anything.
release_check_disk_space "/"
release_load_env_file
if [ -z "$HEALTH_URL" ]; then
  HEALTH_URL="${ATLAS_HEALTH_URL:-http://127.0.0.1:${PORT:-3000}/api/agent/v1/health}"
fi
release_require_cmd node
release_require_cmd curl
release_require_cmd tar
release_require_cmd cp
release_require_cmd mv
release_require_cmd find
release_setup_systemctl

mkdir -p "$RELEASES_DIR"
RELEASES_DIR="$(cd -- "$RELEASES_DIR" && pwd -P)"
[ "$RELEASES_DIR" != "/" ] || release_die "invalid --releases-dir"
release_acquire_lock "$RELEASES_DIR"

# Reject a real directory, broken symlink or outside-releases target before
# verification/migration. Absent current is allowed for initial deployment.
release_validate_current_link "$CURRENT_LINK" "$RELEASES_DIR" 1
if [ -z "$RELEASE_ID" ]; then
  RELEASE_ID="release-$(date -u +%Y%m%dT%H%M%SZ)"
fi
[[ "$RELEASE_ID" =~ ^[A-Za-z0-9._-]+$ ]] || release_die "--release-id may only contain letters, digits, dot, underscore and dash"
DEST="$RELEASES_DIR/$RELEASE_ID"
[ ! -e "$DEST" ] || release_die "release already exists (refusing to overwrite): $DEST"

STAGING=""
EXTRACT_PARENT=""
cleanup() {
  [ -z "$STAGING" ] || rm -rf "$STAGING"
  [ -z "$EXTRACT_PARENT" ] || rm -rf "$EXTRACT_PARENT"
}
trap cleanup EXIT

# Verify the input BEFORE extraction/copied writes (tar path traversal/symlink
# checks happen in the verifier before it extracts).
release_log "verifying package input $PACKAGE_PATH"
release_verify_package "$PACKAGE_PATH"

STAGING="$(mktemp -d "$RELEASES_DIR/.staging.XXXXXX")"
if [ -d "$PACKAGE_PATH" ]; then
  cp -a "$PACKAGE_PATH/." "$STAGING/"
else
  EXTRACT_PARENT="$(mktemp -d "$RELEASES_DIR/.extract.XXXXXX")"
  tar -xzf "$PACKAGE_PATH" -C "$EXTRACT_PARENT" --no-same-owner --no-same-permissions
  mapfile -t top_entries < <(find "$EXTRACT_PARENT" -mindepth 1 -maxdepth 1 -printf '%f\n')
  [ "${#top_entries[@]}" -eq 1 ] || release_die "archive must contain exactly one top-level directory"
  if [ ! -d "$EXTRACT_PARENT/${top_entries[0]}" ]; then
    release_die "archive top-level entry is not a directory"
  fi
  if [ -n "$(find "$EXTRACT_PARENT" -type l -print -quit)" ]; then
    release_die "archive contains symlinks; refusing"
  fi
  cp -a "$EXTRACT_PARENT/${top_entries[0]}/." "$STAGING/"
  rm -rf "$EXTRACT_PARENT"
  EXTRACT_PARENT=""
fi
chmod 0755 "$STAGING"

release_log "verifying staged candidate"
release_verify_package "$STAGING"

release_log "preflighting database"
if ! release_preflight_db "$STAGING"; then
  release_die "database preflight failed; active release unchanged"
fi

[ ! -e "$DEST" ] || release_die "release already exists (refusing to overwrite): $DEST"
mv -T "$STAGING" "$DEST"
STAGING=""
release_log "candidate staged at $DEST"

release_log "running packaged migrations"
if ! (cd "$DEST" && node scripts/migrate.mjs); then
  release_log "migration failed; active release unchanged; inactive candidate kept at $DEST"
  exit 1
fi
if ! release_preflight_db "$DEST" --expect-migrated; then
  release_log "post-migration verification failed; active release unchanged; inactive candidate kept at $DEST"
  exit 1
fi

PREVIOUS="$(release_resolve_link "$CURRENT_LINK")"
release_atomic_link "$DEST" "$CURRENT_LINK"
release_log "switched $CURRENT_LINK -> $DEST (previous: ${PREVIOUS:-none})"

HEALTH_OK=0
if release_restart_service; then
  if release_wait_healthy; then
    HEALTH_OK=1
  else
    release_log "health check failed for $HEALTH_URL"
  fi
else
  release_log "service restart failed for $SERVICE"
fi

if [ "$HEALTH_OK" -ne 1 ]; then
  release_log "deployment of $RELEASE_ID failed; rolling back (inactive candidate kept at $DEST)"
  if [ -n "$PREVIOUS" ] && [ -d "$PREVIOUS" ]; then
    release_atomic_link "$PREVIOUS" "$CURRENT_LINK"
    if release_restart_service && release_wait_healthy; then
      release_log "rollback succeeded; active release restored to $PREVIOUS"
      exit 1
    fi
    release_log "ROLLBACK FAILED: previous release $PREVIOUS did not become healthy"
    exit 3
  fi
  release_log "ROLLBACK FAILED: no healthy previous release was recorded"
  release_stop_service
  rm -f "$CURRENT_LINK"
  exit 3
fi

release_log "deployed $RELEASE_ID at $DEST; health check ok"
