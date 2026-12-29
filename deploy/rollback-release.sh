#!/usr/bin/env bash
# Manual rollback to a previous verified release.
#
#   deploy/rollback-release.sh \
#     --releases-dir <releases-root> --to <release-id|release-dir> \
#     --current <current-symlink> --service <systemd-unit> \
#     --env-file <app-env-file> --health-url <url>
#
# Never runs down-migrations: Contest Atlas migrations are additive and the
# older release must be compatible with the current schema (e.g. 0013 adds
# nullable reminder_deliveries columns). The script checks disk space and the
# shared lock, rejects a real-directory/broken/outside-releases current before
# any verification/preflight, verifies the target package, preflights the DB,
# switches the symlink atomically, restarts and polls the real health envelope.
# If the target is unhealthy it switches back to the previously active release
# and reports failure.
set -euo pipefail

RELEASE_PREFIX="rollback"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"
# shellcheck source=deploy/lib-release-common.sh
. "$SCRIPT_DIR/lib-release-common.sh"

RELEASES_DIR=""
TARGET_ARG=""
CURRENT_LINK=""
SERVICE=""
ENV_FILE=""
HEALTH_URL=""
HEALTH_ATTEMPTS="30"
HEALTH_INTERVAL="1"

usage() {
  cat <<'EOF'
Usage: deploy/rollback-release.sh --to <release-id|dir> --releases-dir <dir>
         --current <symlink> --service <unit> [options]

Options:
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
    --releases-dir) RELEASES_DIR="${2:-}"; shift 2 ;;
    --to) TARGET_ARG="${2:-}"; shift 2 ;;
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

[ -n "$RELEASES_DIR" ] || release_die "--releases-dir is required"
[ -n "$TARGET_ARG" ] || release_die "--to is required"
[ -n "$CURRENT_LINK" ] || release_die "--current is required"
[ -n "$SERVICE" ] || release_die "--service is required"
[[ "$HEALTH_ATTEMPTS" =~ ^[0-9]+$ ]] && [ "$HEALTH_ATTEMPTS" -ge 1 ] || release_die "--health-attempts must be a positive integer"
[[ "$HEALTH_INTERVAL" =~ ^[0-9]+([.][0-9]+)?$ ]] || release_die "--health-interval must be a non-negative number"

# Read-only gates before touching anything.
release_check_disk_space "/"
release_load_env_file
if [ -z "$HEALTH_URL" ]; then
  HEALTH_URL="${ATLAS_HEALTH_URL:-http://127.0.0.1:${PORT:-3000}/api/agent/v1/health}"
fi
release_require_cmd node
release_require_cmd curl
release_require_cmd mv
release_setup_systemctl

[ -d "$RELEASES_DIR" ] || release_die "releases dir not found: $RELEASES_DIR"
RELEASES_DIR="$(cd -- "$RELEASES_DIR" && pwd -P)"
[ "$RELEASES_DIR" != "/" ] || release_die "invalid --releases-dir"
release_acquire_lock "$RELEASES_DIR"

release_validate_current_link "$CURRENT_LINK" "$RELEASES_DIR" 0
PREVIOUS="$(release_resolve_link "$CURRENT_LINK")"
[ -n "$PREVIOUS" ] || release_die "cannot resolve active release at $CURRENT_LINK"

if [ -d "$TARGET_ARG" ]; then
  TARGET="$TARGET_ARG"
else
  TARGET="$RELEASES_DIR/$TARGET_ARG"
fi
[ -e "$TARGET" ] || release_die "target release not found: $TARGET_ARG"
release_validate_target_dir "$TARGET" "$RELEASES_DIR"
TARGET="$(readlink -f "$TARGET")"
if [ "$PREVIOUS" = "$TARGET" ]; then
  release_die "target release is already active: $TARGET"
fi

release_log "verifying rollback target $TARGET"
release_verify_package "$TARGET"
release_log "preflighting database"
release_preflight_db "$TARGET" --expect-migrated || release_die "database preflight failed; active release unchanged"

release_atomic_link "$TARGET" "$CURRENT_LINK"
release_log "switched $CURRENT_LINK -> $TARGET (previous: $PREVIOUS)"

HEALTH_OK=0
if release_restart_service; then
  if release_wait_healthy; then
    HEALTH_OK=1
  else
    release_log "health check failed for rollback target $TARGET"
  fi
else
  release_log "service restart failed for rollback target $TARGET"
fi

if [ "$HEALTH_OK" -ne 1 ]; then
  release_log "rollback target failed health; restoring previous release $PREVIOUS"
  release_atomic_link "$PREVIOUS" "$CURRENT_LINK"
  if release_restart_service && release_wait_healthy; then
    release_log "restored previous release after failed rollback; active release unchanged"
    exit 1
  fi
  release_log "ROLLBACK FAILED: previous release $PREVIOUS did not become healthy either"
  exit 3
fi

release_log "rolled back to $TARGET; health check ok"
