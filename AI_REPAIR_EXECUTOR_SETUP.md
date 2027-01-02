# TD AI Repair Executor — Phase 8C

## Current security state

Phase 8C adds a fail-closed server boundary and request contract. It does **not**
apply source edits yet. The current app has no verified per-user authentication
provider/session contract that a serverless repair endpoint can trust.

Endpoints:
- `GET /api/ai-repair/status`: reports configuration readiness without exposing secret values.
- `POST /api/ai-repair/execute`: rejects unsupported methods, checks server configuration,
  validates a tightly bounded low-risk repair request, and still returns
  `USER_AUTH_NOT_INTEGRATED` until per-user authentication is implemented.

## Required server-side configuration

Configure these as Vercel Environment Variables (never in browser code):
- `TD_REPAIR_EXECUTOR_ENABLED=true`
- `TD_REPAIR_EXECUTOR_SECRET`
- `GITHUB_APP_ID`
- `GITHUB_APP_PRIVATE_KEY`
- `GITHUB_APP_INSTALLATION_ID`
- `TD_REPAIR_ALLOWED_REPO=owner/repository`

Setting these variables alone does not enable execution. The endpoint remains
blocked until the app has verified per-user authentication and the executor
can bind each approval to that authenticated user.

## Required next implementation

1. Integrate a supported per-user identity provider and verify its signed session
   server-side (not a localStorage flag or client-supplied user ID).
2. Bind the authenticated user, proposal ID, exact approval timestamp, and request
   digest into a short-lived, single-use execution authorization.
3. Use a GitHub App installation token scoped only to the configured repository.
4. Permit only allowlisted low-risk categories and source paths; create a new branch,
   never write to the protected base branch.
5. Run the declared tests plus the repository regression suite; open a draft PR.
6. Record commit, workflow run, test results, and rollback metadata in repair history.

Do not add a GitHub PAT or executor secret to the APK, JavaScript bundle, localStorage,
or any client-visible response.
