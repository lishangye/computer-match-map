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

release_trim_space() {
  local value="$1"
  value="${value#"${value%%[![:space:]]*}"}"
  value="${value%"${value##*[![:space:]]}"}"
  printf '%s' "$value"
}

# Parse one systemd-style single-line value WITHOUT evaluating shell syntax.
# Supports unquoted values and matching single/double quotes (plus \" and \\ in
# double quotes). Command substitutions, variables and backticks stay literal.
release_parse_env_value() {
  local raw="$1"
  raw="${raw#"${raw%%[![:space:]]*}"}"
  if [ "${#raw}" -ge 2 ] && [ "${raw:0:1}" = '"' ] && [ "${raw: -1}" = '"' ]; then
    raw="${raw:1:${#raw}-2}"
    raw="${raw//\\\"/\"}"
    raw="${raw//\\\\/\\}"
  elif [ "${#raw}" -ge 2 ] && [ "${raw:0:1}" = "'" ] && [ "${raw: -1}" = "'" ]; then
    raw="${raw:1:${#raw}-2}"
  else
    raw="${raw%"${raw##*[![:space:]]}"}"
  fi
  printf '%s' "$raw"
}

release_load_env_file() {
  if [ -z "${ENV_FILE:-}" ]; then
    return 0
  fi
  [ -f "$ENV_FILE" ] || release_die "environment file is missing or not a regular file: $ENV_FILE"
  [ -r "$ENV_FILE" ] || release_die "environment file is not readable: $ENV_FILE"

  # systemd EnvironmentFile is not a shell script. Never source/eval it: read
  # only the keys this tool needs (DATABASE_URL and PORT for the default health
  # URL); ignore everything else and never export other secrets into this shell.
  # A non-empty caller-exported DATABASE_URL/PORT takes precedence.
  local line key raw value found_database=0 found_port=0
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    if [[ "$line" =~ ^[[:space:]]*([#;]|$) ]]; then
      continue
    fi
    if [[ "$line" =~ ^[[:space:]]*([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*=(.*)$ ]]; then
      key="${BASH_REMATCH[1]}"
      raw="${BASH_REMATCH[2]}"
      case "$key" in
        DATABASE_URL)
          value="$(release_parse_env_value "$raw")"
          if [ -z "${DATABASE_URL:-}" ]; then
            if [ -n "$value" ]; then
              DATABASE_URL="$value"
              export DATABASE_URL
            fi
          fi
          found_database=1
          ;;
        PORT)
          value="$(release_parse_env_value "$raw")"
          if [ -z "${PORT:-}" ] && [ -n "$value" ]; then
            PORT="$value"
            export PORT
          fi
          found_port=1
          ;;
        *)
          # Ignored on purpose: deploy only needs DATABASE_URL/PORT from the
          # service EnvironmentFile; other keys stay with systemd.
          ;;
      esac
    fi
  done < "$ENV_FILE"
  # Avoid unused-variable style noise; counts are only for clarity/debugging.
  : "$found_database" "$found_port"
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

# Hard disk gate: root filesystem (and therefore the conventional app root)
# must have at least 5 GiB free, checked both via `df -BG` and exact bytes.
# This runs before any staging/copy/migration/switch; auto-rollback after a
# later health failure is not blocked by this gate.
release_check_disk_space() {
  local mount="${1:-/}"
  release_require_cmd df
  release_require_cmd awk
  local gib bytes min_bytes
  gib="$(LC_ALL=C df -BG "$mount" 2>/dev/null | awk 'NR==2 {gsub(/[[:space:]]+/,"",$4); print $4}')" || true
  bytes="$(LC_ALL=C df -B1 "$mount" 2>/dev/null | awk 'NR==2 {gsub(/[[:space:]]+/,"",$4); print $4}')" || true
  if ! [[ "$bytes" =~ ^[0-9]+$ ]]; then
    release_die "disk space check failed: cannot parse available bytes for $mount"
  fi
  min_bytes=$((5 * 1024 * 1024 * 1024))
  if [ "$bytes" -lt "$min_bytes" ]; then
    release_die "insufficient disk space on $mount: ${gib:-unknown} (${bytes} bytes) available; require at least 5 GiB (${min_bytes} bytes); refusing before any migration or switch"
  fi
  release_log "disk check ok on $mount: ${gib:-unknown} (${bytes} bytes available, minimum 5 GiB)"
}

# Serialize deploy/rollback operations with an advisory lock on a shared file.
# The lock fd is closed automatically when this shell exits or crashes.
release_acquire_lock() {
  local releases_dir="$1"
  release_require_cmd flock
  release_require_cmd mktemp
  RELEASE_LOCK_FILE="$releases_dir/.release.lock"
  if ! : >> "$RELEASE_LOCK_FILE"; then
    release_die "cannot open release lock file: $RELEASE_LOCK_FILE"
  fi
  exec 9<"$RELEASE_LOCK_FILE" || release_die "cannot open release lock file: $RELEASE_LOCK_FILE"
  if ! flock -n 9; then
    release_die "another deploy/rollback is already running (lock: $RELEASE_LOCK_FILE)"
  fi
}

# Validate --current before any verification/migration/switch:
#   - absent is allowed only on initial deploy (allow_absent=1)
#   - must be a symlink (never a real directory/file)
#   - target must exist, be a directory, and be a direct child of releases dir
release_validate_current_link() {
  local link="$1"
  local releases="$2"
  local allow_absent="${3:-0}"
  if [ ! -e "$link" ] && [ ! -L "$link" ]; then
    if [ "$allow_absent" = "1" ]; then
      return 0
    fi
    release_die "no active release symlink at $link"
  fi
  if [ ! -L "$link" ]; then
    if [ -d "$link" ]; then
      release_die "$link is a real directory, not a release symlink; refusing before any verification/migration (see the one-time real-directory conversion in docs/slim-release.md)"
    fi
    release_die "$link exists but is not a release symlink; refusing before any verification/migration"
  fi
  if [ ! -d "$link" ]; then
    release_die "$link is a broken symlink (target missing or not a directory): $(readlink "$link" 2>/dev/null || echo '<unknown>'); refusing before any verification/migration"
  fi
  local resolved releases_real
  resolved="$(readlink -f "$link")" || release_die "cannot resolve current symlink: $link"
  releases_real="$(readlink -f "$releases")" || release_die "cannot resolve releases directory: $releases"
  [ -d "$resolved" ] || release_die "$link does not resolve to a directory: $resolved"
  if [ "$resolved" = "$releases_real" ]; then
    release_die "$link points at the releases root itself, not a release directory: $resolved; refusing before any verification/migration"
  fi
  case "$resolved" in
    "$releases_real"/*) ;;
    *)
      release_die "$link points outside releases directory: $resolved (expected directly under $releases_real); refusing before any verification/migration"
      ;;
  esac
  if [ "$(dirname -- "$resolved")" != "$releases_real" ]; then
    release_die "$link must point directly to a release directory under $releases_real (got $resolved); refusing before any verification/migration"
  fi
}

# Rollback targets must also stay inside the releases directory (direct child).
release_validate_target_dir() {
  local target="$1"
  local releases="$2"
  local target_real releases_real
  target_real="$(readlink -f "$target")" || release_die "cannot resolve target release: $target"
  releases_real="$(readlink -f "$releases")" || release_die "cannot resolve releases directory: $releases"
  [ -d "$target_real" ] || release_die "target release is not a directory: $target_real"
  if [ "$target_real" = "$releases_real" ]; then
    release_die "target release cannot be the releases root itself: $target_real"
  fi
  case "$target_real" in
    "$releases_real"/*) ;;
    *) release_die "target release must be inside $releases_real (got $target_real)" ;;
  esac
  if [ "$(dirname -- "$target_real")" != "$releases_real" ]; then
    release_die "target release must be a direct child of $releases_real (got $target_real)"
  fi
}

release_atomic_link() {
  local target="$1"
  local link="$2"
  local dir base tmpdir
  release_require_cmd mktemp
  dir="$(dirname -- "$link")"
  base="$(basename -- "$link")"
  mkdir -p "$dir"
  # mktemp directory is on the same filesystem so rename(2) over the existing
  # symlink stays atomic and a failed create/rename never disturbs the old link.
  tmpdir="$(mktemp -d "$dir/.${base}.link.XXXXXX")" || release_die "cannot create temporary link directory under $dir"
  if ! ln -s "$target" "$tmpdir/$base"; then
    rm -rf "$tmpdir"
    release_die "cannot create temporary symlink for $link"
  fi
  if ! mv -Tf "$tmpdir/$base" "$link"; then
    rm -rf "$tmpdir"
    release_die "cannot atomically replace $link"
  fi
  rmdir "$tmpdir" 2>/dev/null || rm -rf "$tmpdir"
}

release_restart_service() {
  # Close the release-lock fd (9) only in the systemctl child. A wrapper or
  # service launcher must never inherit the flock descriptor and keep the
  # lock held after this script exits; the parent shell keeps fd 9 open.
  "${RELEASE_SYSTEMCTL_CMD[@]}" restart "$SERVICE" 9>&-
}

release_stop_service() {
  "${RELEASE_SYSTEMCTL_CMD[@]}" stop "$SERVICE" >/dev/null 2>&1 9>&- || true
}

# Health check against the real /api/agent/v1/health envelope:
#   HTTP 200 {"ok":true,"data":{"status":"ok","version":"1",
#             "service":"contest-atlas-agent",...}}
release_wait_healthy() {
  local attempts="${HEALTH_ATTEMPTS:-30}"
  local interval="${HEALTH_INTERVAL:-1}"
  local i body
  for i in $(seq 1 "$attempts"); do
    if body="$(curl -fsS --max-time 3 "$HEALTH_URL" 2>/dev/null)" \
      && printf '%s' "$body" | node -e '
let s = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { s += chunk; });
process.stdin.on("end", () => {
  try {
    const j = JSON.parse(s);
    const ok = j && j.ok === true && j.data &&
      j.data.status === "ok" &&
      j.data.service === "contest-atlas-agent" &&
      j.data.version === "1";
    process.exit(ok ? 0 : 1);
  } catch {
    process.exit(1);
  }
});
'; then
      return 0
    fi
    sleep "$interval"
  done
  return 1
}
