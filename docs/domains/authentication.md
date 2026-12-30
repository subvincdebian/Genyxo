# Account and sessions

[Backend domains](README.md)

On registration, [AuthService](../../apps/backend/src/auth/auth.service.ts) waits for the result of confirmation delivery. If delivery failed, the account may already exist. Before registering again, check the user status and the resend path. In the test environment, verify the email in Mailpit.

Successful sign-in and session validity are checked separately. When working with JWT, check revocation of a specific token and account-wide revocation, including a request with an old cached profile. For a password change, a wrong current password must keep the previous sessions. A successful change clears recovery data and revokes sessions.

Check [registration](../../apps/backend/src/auth/auth.service.spec.ts), [JWT revocation](../../apps/backend/src/auth/jwt.strategy.spec.ts), [password change](../../apps/backend/src/profile/profile-security.spec.ts) and [avatar](../../apps/backend/src/users/avatar.spec.ts). For enterprise sign-in, see [organizations](organizations.md).
