# Selective historical receivable evidence guard

Additive migration `20261205010006_historical_receivable_evidence.sql` prevents one specific misleading report: a current cancellation/refund state being presented as if that state were known at an earlier business cutoff. It changes no business rows, amounts, source write privileges or existing invoice/payment mutation rules.

The guard is applied after the existing finance permission/date checks in `receivable_aging` and customer statements. It considers only recognized standalone invoice journals within the requested company, customer filter, branch and date scope. It refuses a past-cutoff report when either of these conditions makes the historic result unprovable:

- An invoice is currently cancelled, void or refunded, its recognition journal precedes the cutoff, and its last update is later than that cutoff. The current state alone does not establish the earlier state.
- A recognized receipt at or before that cutoff is now cancelled/refunded and lacks a complete dated correction trail. Recognition is verified from the native receipt journal or allocation source, not inferred from a failed/unrecognized payment attempt.

The error is `55000`: `Historical receivable balance unavailable: a later cancellation or an undated recognized-payment correction lacks a complete dated correction trail.` This reports unavailable evidence instead of returning a misleading zero or partial aggregate. Current-date reads and historical reads without the identified ambiguity continue to work. An ambiguous customer outside the requested filter or branch does not block that filter's report. Company-wide historical control reports fail when their included history is ambiguous; they cannot honestly claim a complete reconciled aggregate in that case.

This is a fail-closed read control, not reconstructed status history. Future dated correction/reversal documents and a reviewed history import can supply the missing evidence. No accountant sign-off, refund implementation or guessed historic status is created here.

## Evidence

`node database/tests/financial-historical-cutoffs.mjs` builds the actual pre-guard migration baseline in isolated PGlite, creates native issued/partially settled synthetic invoices through RPCs, and verifies that existing RLS already blocks direct client payment/invoice/line changes. It therefore adds no redundant source mutation controls.

The test then creates a privileged synthetic legacy-cancellation fixture before applying `10006`. No trigger is disabled and no final journal is inserted by the test. The earlier implementation wrongly returns an empty earlier-cutoff result for that cancelled document. After applying `10006`, that precise request is refused, while another customer's earlier outstanding 115 and current outstanding 75 remain correct. Native receipt posting remains functional. Five test groups pass.

The fixture is evidence of inherited/privileged data ambiguity, not a claim of a new client authorization exploit. Hosted data, credentials and environments are never accessed. CI runs this test alongside the 18-group financial scenario and nine-group opening-subledger suite.
