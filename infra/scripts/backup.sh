#!/usr/bin/env bash
# Encrypted logical backup: pg_dump (custom format) -> AES-256 (openssl, PBKDF2) -> backups/
# Usage: DATABASE_URL=... BACKUP_PASSPHRASE_FILE=/run/secrets/backup_key infra/scripts/backup.sh
set -euo pipefail
: "${DATABASE_URL:?}"; : "${BACKUP_PASSPHRASE_FILE:?passphrase file (never inline)}"
mkdir -p "${BACKUP_DIR:-backups}"
out="${BACKUP_DIR:-backups}/insurecore-$(date -u +%Y%m%dT%H%M%SZ).dump.enc"
pg_dump --format=custom --no-owner "${DATABASE_URL%%\?*}" \
  | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass "file:${BACKUP_PASSPHRASE_FILE}" -out "$out"
sha256sum "$out" > "$out.sha256"
# Retention: keep last 14 encrypted dumps.
ls -1t "${BACKUP_DIR:-backups}"/*.dump.enc 2>/dev/null | tail -n +15 | xargs -r rm -f
echo "$out"
