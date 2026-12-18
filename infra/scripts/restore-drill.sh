#!/usr/bin/env bash
# Restore drill: decrypt latest backup into a SCRATCH database and verify integrity. Never targets prod.
# Usage: ADMIN_URL=postgresql://.../postgres SOURCE_URL=... BACKUP_PASSPHRASE_FILE=... infra/scripts/restore-drill.sh
set -euo pipefail
: "${ADMIN_URL:?}"; : "${SOURCE_URL:?}"; : "${BACKUP_PASSPHRASE_FILE:?}"
file=$(ls -1t "${BACKUP_DIR:-backups}"/*.dump.enc | head -1)
sha256sum -c "$file.sha256"
scratch="restore_drill_$(date +%s)"
psql "$ADMIN_URL" -qc "CREATE DATABASE $scratch"
target="${ADMIN_URL%/*}/$scratch"
start=$(date +%s)
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass "file:${BACKUP_PASSPHRASE_FILE}" -in "$file" | pg_restore --no-owner -d "$target"
echo "restore time: $(( $(date +%s) - start ))s from $file"
q='SELECT (SELECT count(*) FROM "Policy")||\x27/\x27||(SELECT count(*) FROM "Claim")||\x27/\x27||(SELECT count(*) FROM "Settlement")||\x27/\x27||(SELECT count(*) FROM "AuditLog")'
src=$(psql -tA "${SOURCE_URL%%\?*}" -c "$(printf "$q")"); dst=$(psql -tA "$target" -c "$(printf "$q")")
echo "policies/claims/settlements/audit  source=$src  restored=$dst"
[ "$src" = "$dst" ] && echo "RESTORE DRILL PASSED" || { echo "RESTORE DRILL FAILED"; exit 1; }
# Audit immutability trigger must survive the restore.
if { psql -tA "$target" -c "UPDATE \"AuditLog\" SET action='x'" 2>&1 || true; } | grep -q append-only; then echo "audit immutability trigger present after restore"; else echo "audit trigger MISSING"; exit 1; fi
psql "$ADMIN_URL" -qc "DROP DATABASE $scratch"
