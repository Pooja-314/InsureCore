"""Read-only access to the system of record. The engine never writes business data."""
import os

import psycopg
from psycopg.rows import dict_row

DSN = os.getenv("ANALYTICS_DATABASE_URL") or os.getenv("DATABASE_URL", "").split("?")[0]

SQL = """
SELECT c.id, c.status::text AS status, p.code AS product, c."claimedAmount" AS claimed_amount,
       c."approvedAmount" AS approved_amount, c."policyId" AS policy_id, c."incidentDate" AS incident_date,
       pol."effectiveDate" AS policy_start, c."submittedAt" AS submitted_at, c."decidedAt" AS decided_at,
       u.email AS assignee,
       (SELECT s.amount FROM "Settlement" s WHERE s."claimId" = c.id AND s.status = 'COMPLETED') AS settled_amount
FROM "Claim" c
JOIN "Policy" pol ON pol.id = c."policyId"
JOIN "Product" p ON p.id = pol."productId"
LEFT JOIN "User" u ON u.id = c."assigneeId"
WHERE (%(df)s::date IS NULL OR c."submittedAt"::date >= %(df)s)
  AND (%(dt)s::date IS NULL OR c."submittedAt"::date <= %(dt)s)
  AND (%(product)s::text IS NULL OR p.code = %(product)s)
  AND (%(status)s::text IS NULL OR c.status::text = %(status)s)
"""


def fetch_claims(df, dt, product, status) -> list[dict]:
    with psycopg.connect(DSN, row_factory=dict_row, connect_timeout=5) as conn:
        conn.read_only = True
        return conn.execute(SQL, {"df": df, "dt": dt, "product": product, "status": status}).fetchall()


def ping() -> bool:
    try:
        with psycopg.connect(DSN, connect_timeout=2) as conn:
            conn.execute("SELECT 1")
        return True
    except Exception:
        return False
