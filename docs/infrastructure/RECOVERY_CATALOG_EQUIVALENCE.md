# Local recovery catalog classification

This review concerns only the synthetic Sprint 2B source and its disposable DR
target. It does not approve a hosted upgrade or establish application acceptance.
The first `pg_restore` attempt failed. The second attempt returned exit 0, after
which the raw catalog hashes still differed. Those hashes are retained; the
differences must be classified rather than hidden as a byte-identical restore.

The independent review read the owner-protected local files
`.tmp/infrastructure/recovery/source-fingerprint.private.json` and
`restored-fingerprint.private.json`. It performed no database transaction,
service restart, restore, or hosted request. Its safe classification is saved as
`independent-catalog-review.json` alongside those files; no credentials or row
contents are included in that classification.

| Evidence | Result |
|---|---|
| Table content fingerprints | All 112 match exactly. |
| Sequence state fingerprints | Both match exactly. |
| Full captured security inventory | 168 policies, 517 constraints, 133 routines, 43 triggers; identities and counts preserved. |
| Routine definitions, trigger definitions and default grants | Unchanged; one routine ACL is reordered only. |
| Relation ACL order | 22 Auth relation ACLs contain the same complete entries in a different order. |
| Routine ACL order | `auth.jwt` contains the same complete entries in a different order. |
| Explicit owner ACL versus null default ACL | Only schema `private` and table `private.erpx_local_environment`, both owned by `postgres`. |
| CHECK expressions | 11 definitions differ only in the placement of a built-in text-array cast. |
| Policy expressions | Five expression fields in four policies have the same cast redistribution. |

The CHECK objects are the status constraints on `goods_receipts`, `invoices`
(clearance and reporting), `payments` (method and status), `purchase_requests`
(priority and status), `report_exports` (format), `sales` (method and status),
and `shifts`. The policy objects are `sales.erpx_no_direct_pos_delete`,
`sales.erpx_no_direct_pos_insert`, `sales.erpx_no_direct_pos_update` (both USING
and WITH CHECK), and `zatca_submissions.zatca_submissions_company_read`.

The accepted SQL difference is narrowly illustrated by:

```sql
-- Source deparse
ARRAY['draft'::character varying, 'on_hold'::character varying]::text[]
-- Restored deparse
ARRAY['draft'::character varying::text, 'on_hold'::character varying::text]
```

The policy deparser also places parentheses around the same cast operands.
All observed elements are ordinary string literals with the same values and
order. PostgreSQL 17 defines the built-in `varchar` to `text` cast as a binary
cast, supporting this specific equivalence. It does not justify removing casts
in general. [PostgreSQL 17 cast catalog](https://github.com/postgres/postgres/blob/REL_17_STABLE/src/include/catalog/pg_cast.dat#L279-L289)

The comparison may sort ACL **entries**, retaining each grantee, grantor,
privilege and grant-option marker. It must not compare only effective access
while discarding the grantor or delegation rights. A null ACL means the
built-in default for the exact object type and unchanged owner. In these two
observed cases that is precisely owner-only `UC` for the schema and owner-only
`arwdDxtm` for the table. A null ACL is not an empty ACL: functions, for example,
have different defaults that can include PUBLIC EXECUTE. Custom default grants
remain an independent exact comparison. [PostgreSQL privilege representation](https://www.postgresql.org/docs/17/ddl-priv.html),
[acldefault and aclexplode](https://www.postgresql.org/docs/17/functions-info.html#FUNCTIONS-ACLITEM-FUNCS)

The SQL normalization must recognize only the complete literal-array forms
above and preserve every literal, order, operator, reference and remaining
expression. It must reject a changed value, extra alternative, NULL semantics,
domain, length constraint, collation, predicate, policy role, command,
permissive/restrictive mode, constraint validation flag, or ownership change.
It must not strip arbitrary parentheses, casts, literals, comments or hashes.
A changed public-catalog definition hash may be classified only after the same
identified object's full unredacted captured expression has passed this narrow
comparison and all its other metadata remains equal. Routine bodies and their
security/search-path configuration are not covered by this exception.

The independent check found no remaining semantic difference within those
captured fields. The root-controlled verifier subsequently passed the physical
restore and narrow semantic comparison in 9.95 seconds, then resumed the DR
services. A separate actual application run passed all seven groups at
2026-12-06 13:44:23 UTC: original password logins, private Storage bytes and signed
URLs, foreign/anonymous denials, financial workspace/reconciliation/stock, and
same-key opening replay with no journal or stock change. Its evidence remains
`recovery/application-report.json`; metadata or counts alone did not establish
those application results. No hosted operation or commercial release occurred.
