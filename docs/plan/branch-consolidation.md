# Plan: Consolidate local-only work onto rewritten `origin/master`

**Goal:** one branch, `feat/document-numbering`, based on current `origin/master`, carrying every piece of local-only work, all tests green. Local `master` then reset to `origin/master`. **No push** until the user says "push this".

## Context (verified 2026-11-30)

- `origin/master` was force-rewritten (history cleanup). Local `master` vs remote: 214 ahead / 303 behind, but 203 of the 214 are patch-equivalent to remote commits.
- **Local-only work (not on any remote branch):**
  - Local `master`, 6 commits (document numbering / SKU / OEM / invoice numbers):
    `5973662` schema for document numbering · `62bbf84` shared document number generator · `b428ae1` SKU/OEM/stock adjustment numbering · `2a1a791` server-side INV-YYYYMMDD-#### · `2b363b0` SKU/OEM form controls + POS invoice numbers · `de59d0c` data formats docs.
  - Local branch `TTP-28` (worktree `.worktrees/TTP-28`), 2 commits: `d2f021e` feat(TTP-28) dashboard low-stock watchlist fixes · `1890287` feat(TTP-174) sales analytics top movers UI.
- `origin/fix/storefront-cart-stock-limit` is already on `origin/master` (patch-equivalent). `origin/feat/sprint-2-updates` and `origin/session-code-only` have 0 unique commits. Nothing to bring from them.
- Backups already created: `backup/master-pre-consolidation` (de59d0c), `backup/TTP-28-pre-consolidation` (1890287).
- Migration risk: local migration `20260929000000_standardize_document_numbering` sorts **before** remote's newest `20261110000000_add_cashier_warehouse_roles` and `20261110010000_add_transaction_client_ref`. Remote `client_ref` may overlap the local POS idempotency work.
- Jira: no SKU/OEM/document-numbering ticket in `docs/jira/jira-breakdown.csv`. Closest: TTP-75 Stock Adjustment, TTP-165 adjustment history. Highest ID is TTP-174.

## Step 1 — Prepare the working tree

Stash `docs/activity-log.md` (`git stash push docs/activity-log.md -m consolidation`). Create `feat/document-numbering` from `origin/master`. Untracked files (`.tmp/`, `frontend/dist-debug/`, `backend/seed-more-online.cjs`, `docs/demo-walkthrough-script.md`, this plan) stay untouched.

Acceptance: on `feat/document-numbering` at `origin/master`, clean tree except untracked files.

## Step 2 — Port the 6 document-numbering commits

Cherry-pick `5973662 62bbf84 b428ae1 2a1a791 2b363b0 de59d0c` in order onto `feat/document-numbering`. Resolve conflicts by keeping every remote change and layering the numbering/SKU/OEM feature on top. Never drop remote behaviour such as the cart stock cap, the Parts Assistant, `clientRef` or cashier/warehouse roles.

Acceptance: all 6 applied, no conflict markers (`git grep -n '^<<<<<<<'` empty), files added by those commits all present.

Out of scope: refactoring remote code beyond what conflict resolution requires.

## Step 3 — Reconcile the Prisma migration

Rename `20260929000000_standardize_document_numbering` to a timestamp after `20261110010000` (e.g. `20261130000000_standardize_document_numbering`). Diff its SQL against `20261110010000_add_transaction_client_ref`. Drop any duplicated column, index or enum, and fold the local idempotency key into remote `clientRef` if they serve the same purpose. `schema.prisma` must match the migration chain exactly.

Acceptance: `npx prisma validate` passes; `npx prisma migrate diff --from-migrations backend/prisma/migrations --to-schema-datamodel backend/prisma/schema.prisma --shadow-database-url <shadow>` reports no drift; the migration is idempotent-safe for existing data (the malformed adjustment numbers found earlier are handled).

Out of scope: running the migration against the shared Supabase DB.

## Step 4 — Port the TTP-28 branch commits

Check whether `d2f021e` (watchlist fixes) and `1890287` (top movers UI) are superseded by remote work (e.g. `feat/sales-analytics-critique-fixes` was merged on remote). Cherry-pick whatever is still needed onto `feat/document-numbering`. Skip superseded hunks and record why in the commit body.

Acceptance: watchlist and top-movers behaviour present once, no duplicate components, related tests pass.

## Step 5 — Integration test

Backend: `npm test` in `backend/`. Frontend: `npm test` and `npm run build` in `frontend/`. Fix failures at the root cause. Tests stay as they are unless they assert removed behaviour.

Acceptance: backend and frontend suites green, Vite build succeeds, no new console errors in tests.

## Step 6 — Review the consolidated diff

Review `git diff origin/master...feat/document-numbering` for correctness, security (input validation on SKU/OEM/next-sku endpoint, invoice-number race/collision handling) and CLAUDE.md rules (flat admin tier, Two-Red rule, `cn()` usage, no hardcoded `localhost:5000`).

Acceptance: no CRITICAL/HIGH findings left open.

## Step 7 — Reword commits with TTP IDs

**Decided:** TTP-75 (Stock Adjustment) covers the SKU/OEM/document-numbering work. Rewrite those commits on `origin/master..feat/document-numbering` to `type(TTP-75): description`, non-interactively (scripted `GIT_SEQUENCE_EDITOR`, no `-i`). Commits ported from the TTP-28 branch keep their TTP-28 / TTP-174 ids.

Acceptance: every commit on the branch matches `^(feat|fix|refactor|docs|test|chore|perf|ci)\(TTP-[0-9]+\): `.

## Step 8 — Reset local master and clean up

`git switch master && git reset --hard origin/master && git stash pop`. Remove the `.worktrees/TTP-28` worktree and the `TTP-28` branch only after confirming that Step 4 carried its work. Keep the `backup/*` branches until the PR is merged.

Acceptance: `master` == `origin/master`, `docs/activity-log.md` edit restored, `feat/document-numbering` is the single branch holding all local work.

Out of scope: `git push` (only on the user's explicit "push this").
