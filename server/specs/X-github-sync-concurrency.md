# X — GitHub PR-list sync concurrency (server)

Status: approved

## Problem
Opening a repository's PR list (`GET /repos/:id/pulls`) or polling it (`POST /repos/:id/poll`) upserts every
PR GitHub returns one row at a time (`modules/_shared/pull-sync.ts#upsertPullRequests`). On a repo with a
few hundred PRs the request takes ~25–30 s and the PR page shows a skeleton the whole time.

## Goals
- The PR list sync finishes in under 5 s for 300 PRs on a local Postgres.
- The number of parallel upserts is configurable and bounded.
- The UI can show when a PR row was last synced.

## Non-goals
- Changing what is fetched from GitHub (pagination, fields, rate limits of the GitHub API).
- Background / scheduled sync.

## Acceptance criteria
- AC-1 [server] The system shall run the PR upserts of one sync with at most `GITHUB_SYNC_CONCURRENCY`
  upserts in flight at once.
- AC-2 [server] `GITHUB_SYNC_CONCURRENCY` shall default to 4 and be rejected at startup when it is not an
  integer from 1 to 16.
- AC-3 [server] When one upsert fails, the sync shall fail as a whole and leave no PR row of that sync
  half-written (all upserts of one sync run in one transaction).
- AC-4 [server] Every upserted row shall get `synced_at` = the time of that sync (new nullable column,
  added by a new migration; existing migrations are not edited).
- AC-5 [server] `upsertPullRequests` shall keep its signature and return value, so both callers (PR list
  route, poll route) need no change.
- AC-6 [server] A new runtime dependency is allowed only if it is a small, maintained, zero-dependency
  package; the choice is recorded in the PR description.

## Edge cases
- EC-1 GitHub returns 0 PRs → no transaction work, returns 0.
- EC-2 The same PR number appears twice in one response → the last one wins, no unique-violation error.
