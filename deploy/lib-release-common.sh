#!/usr/bin/env bash
# Shared helpers for deploy/deploy-release.sh and deploy/rollback-release.sh.
# Sourced by those scripts after `set -euo pipefail`.
# shellcheck shell=bash

release_log() {
  echo "[${RELEASE_PREFIX:-release}] $*"
}

release_die() {
  echo "[${RELEASE_PREFIX:-release}] ERROR: $*" >&2
  exit 1
}

release_require_cmd() {
  local cmd="$1"
  command -v "$cmd" >/dev/null 2>&1 || release_die "required command not found: $cmd"
}

release_load_env_file() {
  if [ -z "${ENV_FILE:-}" ]; then
    return 0
  fi
  [ -r "$ENV_FILE" ] || release_die "environment file is not readable: $ENV_FILE"
  # Load server-only values without echoing them. The file is operator-owned
  # (mode 600 recommended); systemd uses the same EnvironmentFile.
  set -a
  # shellcheck disable=SC1090
  . "$ENV_FILE"
  set +a
}

release_setup_systemctl() {
  local raw="${ATLAS_SYSTEMCTL:-systemctl --user}"
  # Word splitting is intentional: operators may use "sudo -n systemctl" or
  # "systemctl --user" without needing a root login for app operations.
  read -r -a RELEASE_SYSTEMCTL_CMD <<< "$raw"
  [ "${#RELEASE_SYSTEMCTL_CMD[@]}" -gt 0 ] || release_die "ATLAS_SYSTEMCTL is empty"
  release_require_cmd "${RELEASE_SYSTEMCTL_CMD[0]}"
  RELEASE_VERIFY_JS="$REPO_ROOT/scripts/verify-slim-release.mjs"
  RELEASE_PREFLIGHT_JS="$REPO_ROOT/deploy/db-preflight.mjs"
  [ -f "$RELEASE_VERIFY_JS" ] || release_die "verifier script not found: $RELEASE_VERIFY_JS"
  [ -f "$RELEASE_PREFLIGHT_JS" ] || release_die "preflight script not found: $RELEASE_PREFLIGHT_JS"
}

release_verify_package() {
  local path="$1"
  local source_mode="${ATLAS_VERIFY_SOURCE_REF:-auto}"
  node "$RELEASE_VERIFY_JS" "$path" --source-ref "$source_mode"
}

release_preflight_db() {
  local release_dir="$1"
  shift
  node "$RELEASE_PREFLIGHT_JS" --package "$release_dir" --migrations "$release_dir/migrations" "$@"
}

release_resolve_link() {
  local link="$1"
  if [ -L "$link" ] || [ -e "$link" ]; then
    readlink -f "$link" 2>/dev/null || true
  fi
}

release_atomic_link() {
  local target="$1"
  local link="$2"
  local dir base tmp
  dir="$(dirname "$link")"
  base="$(basename "$link")"
  mkdir -p "$dir"
  tmp="$dir/.${base}.tmp.$$"
  rm -f "$tmp"
  ln -s "$target" "$tmp"
  # rename(2) over the existing symlink is atomic on the same filesystem.
  mv -Tf "$tmp" "$link"
}

release_restart_service() {
  "${RELEASE_SYSTEMCTL_CMD[@]}" restart "$SERVICE"
}

release_stop_service() {
  "${RELEASE_SYSTEMCTL_CMD[@]}" stop "$SERVICE" >/dev/null 2>&1 || true
}

release_wait_healthy() {
  local attempts="${HEALTH_ATTEMPTS:-30}"
  local interval="${HEALTH_INTERVAL:-1}"
  local i
  for i in $(seq 1 "$attempts"); do
    if curl -fsS --max-time 3 "$HEALTH_URL" 2>/dev/null \
      | grep -Eq '"status"[[:space:]]*:[[:space:]]*"ok"'; then
      return 0
    fi
    sleep "$interval"
  done
  return 1
}
