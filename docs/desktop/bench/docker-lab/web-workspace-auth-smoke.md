# Web Workspace: 401 and sign-in recovery

**Reproduced before the fix:** the existing Next proxy passes a server HTTP 401 unchanged, but Workspace recognised the sign-in screen only when the UI marker was absent. With an old marker present, a raw Unauthorized was shown. The marker and profile cache do not prove an active HttpOnly session. The cause of a 401 for a current user (missing cookie, revocation/expiry, another server refusal) cannot be distinguished without server diagnostics in that session. The proxy returns 502 on an unavailable upstream; this does not mean the session ended.

**Changed locally:** 401 opens the existing sign-in state and resets only stale Workspace data/history reading. An already sent pagination response does not restore the previous snapshot. Regular same-origin GET/HEAD can use a valid cookie even without the UI marker; a write without the marker is still not sent. The optional time zone write does not delay successfully received history. The client does not delete the working session, does not call logout and does not change the draft.

**Checked:** the original Node regression first got Unauthorized instead of the sign-in state; the changed one passed. An isolated AppModule with MySQL/Redis, the real Next catch-all and server proxy: guest 401, only the marker → 401, an HttpOnly session issued to a separate synthetic account → profile, history and pagination 200; cookie-only GET works, an uncontrolled mutation is not sent, the official backend logout revokes the synthetic session. In the test, the browser flow is modelled by headers in a separate process, not by reading the user's browser profile. The probe cleaned only its own SQL records; the shared lab test environment was not changed.

```powershell
node --test apps/web/tests/workspace-authorization.test.mjs
./docs/desktop/bench/docker-lab/web-workspace-auth-smoke.ps1 -Project <isolated-compose-lab>
```

The new BFF proof check applies only to the named native Auth routes and is off when there is no separate server key; an incoming header of the same name is always discarded. A repeated probe of the regular web routes passed after integration. This is not a fix or deployment to production, not a check of a real user Account and not a confirmation of paid actions.
