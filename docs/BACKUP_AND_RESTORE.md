# Backup and restore

* **Backup:** `infra/scripts/backup.sh` runs `pg_dump -Fc`, encrypts with AES-256 (OpenSSL, PBKDF2 200k iterations, passphrase read from a file and never put on the command line), writes a sha256 checksum and keeps the last 14 dumps.
* **Documents volume:** `docker run --rm -v insurecore_documents:/d -v $PWD/backups:/b alpine tar czf - -C /d . | openssl enc -aes-256-cbc -pbkdf2 -pass file:$KEY > backups/documents-$(date +%F).tgz.enc`
* **Schedule:** nightly cron on the host (`15 2 * * * …/backup.sh`). Copy the encrypted files off-host (e.g. personal cloud drive). They're useless without the passphrase, which is stored separately.
* **RPO / RTO targets (demo):** 24 h / 15 min.

## Restore drill (actually executed)
`infra/scripts/restore-drill.sh` verifies the checksum, decrypts into a **scratch** database, compares row counts with the source, checks the audit-immutability trigger survived, then drops the scratch DB.

Result (`docs/evidence/restore-drill.txt`):
```
insurecore-20261218T190138Z.dump.enc: OK
restore time: 0s
policies/claims/settlements/audit  source=6/10/4/18  restored=6/10/4/18
RESTORE DRILL PASSED
audit immutability trigger present after restore
```

## Production restore
1. Stop api and worker (`docker compose stop api worker`).
2. Decrypt and `pg_restore --clean --no-owner` into the database.
3. Run `node prisma/wasm-migrate.mjs deploy` (no-op if up to date).
4. Start the services and check `/ready`.
5. Run `GET /api/v1/finance/reconciliation`; settlements stuck in `PROCESSING` are reconciled by the provider webhook or retried by finance.
