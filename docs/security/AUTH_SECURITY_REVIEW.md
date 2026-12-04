# Phase 1B.1 Auth security review

Read-only hosted configuration, project `svxmlejmhlocsjjtftxd`, 2026-12-04.

| Control | Observed | Work before release |
|---|---|---|
| Password policy | Minimum 6 characters, no composition requirement, leaked-password protection disabled. | Agree a stronger minimum, prioritize unique passphrases, and require reset of known compromised credentials. Supabase documents leaked-password protection on Pro and above. Plan lookup was denied in the prior review with HTTP 403. An organization owner or billing administrator must confirm entitlement and approve any plan or Auth change. [Supabase password security](https://supabase.com/docs/guides/auth/password-security) |
| Sessions | JWT lifetime 3,600 seconds, reuse interval 10 seconds, inactivity and timebox both 0. | Verify refresh rotation and revocation through isolated Auth. Test expired and replayed tokens, sign-out, and demotion using an already authenticated client. Do not infer rotation from the interval alone. |
| Rate limits | Hosted values returned for email 25, token refresh 150, verification 30 and OTP 30. | Preserve hosted limits, test reset/invite abuse controls and add monitoring and recovery procedures. No live limit tests were run. |
| Email and registration | Email enabled, mailer autoconfirm enabled, anonymous sign-ins disabled. | Test eligibility and delivery for invite, reset and signup. Confirm desired verification policy and migration of existing accounts before changing it. |
| MFA and recovery | TOTP enrollment and verification enabled. Recent authentication for password update disabled. | Require an approved MFA policy for admins and service operators. Verify enrollment, lost factor and account recovery in staging. Configuration does not establish user enrollment or enforcement. |

Use least-privilege operators, MFA for hosted administration, redacted monitoring, protected recovery contacts and tested demotion while plan entitlement is unresolved. No hosted settings changed.
