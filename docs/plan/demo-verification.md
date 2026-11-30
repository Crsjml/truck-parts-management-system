# Demo Script Verification (demo-script-14min.md)

Date: 2026-11-30. Verify-and-report only: no app code changed, nothing committed.

## Summary

**Write-path phases were NOT executed live.** Phase 0 gate: backend `DATABASE_URL` host is `aws-1-ap-south-1.pooler.supabase.com` (remote shared Supabase pooler), so no sales, checkouts, parts, POs, categories, or status changes were made. Only read-only SQL/Prisma SELECTs and code reading were done.

**Browser/UI checks were NOT executed.** The claude-in-chrome extension reported "not connected" on 3 consecutive calls (tabs_context_mcp x2, navigate), so I stopped the browser part. On-screen labels were checked by grepping `frontend/src`, not by viewing the rendered page. Network and console evidence is not available.

| Result | Count |
|---|---|
| PASS (code-read + data; live UI not run) | 14 |
| FAIL | 4 |
| LABEL-MISMATCH | 3 |
| NOT-RUN (needs a live write, an LLM, or the UI) | 11 |

### Phase 0 findings
- DB host: remote Supabase pooler (not a local container). Writes blocked per gate.
- Stripe key prefix: `sk_test_` (test mode OK).
- Parts Assistant LLM: provider is Ollama (`LlmClient.js:251`, default `ollama`). `LLM_PROVIDER`, `OLLAMA_BASE_URL` and `OLLAMA_MODEL` are unset in the container. `GET /api/chat/health` returned `{"ok":false,"modelPresent":false}`. **The assistant is not usable on this stack.** No Anthropic, OpenAI or Gemini key exists, and none is used.
- `/api/health`: ok, database connected.
- Backend `npx vitest run`: 20 files, 515 tests, all pass. `backend/package.json` has no `test` script, so `npm test` fails with "Missing script". Frontend `npx vitest run`: 84 files, 727 tests, all pass (ECONNREFUSED 127.0.0.1:3000 noise from some tests, harmless).
- Seed data:
  - Julia Kirsten Palomo exists as one FTF (`temp-`) customer. She has 15 transactions, not "three previous purchases". 12 are legacy `TTP-xxxx-xxxx` invoices from Aug 2026 and 3 are `INV-20261130-0001..0003` created today (05:36, 05:37 and 06:26 UTC).
  - 107 active parts: 1 Critical (`BDY-BMP-00006`, stock 0) and 8 Warning (e.g. `ELC-ALT-00001` 5/7, `ELC-ALT-00009` 5/5, `SPR-LEF-00003` 5/10).
  - 0 active parts have a non-conforming SKU. 66 parts have `reservedStock > 0`.
  - 1591 transactions: 1210 `INV-########-####`, 358 `WEB-########-####`, 23 legacy-format. No gaps in the three statuses seen (Completed, Ready for Pickup, Order Placed).
  - 66 POs, all in `PO-YYYYMMDD-####` format. Statuses seen: Received, Draft, RFQ Sent, Confirmed, Cancelled, Returned to Supplier. No Problem Reported PO right now.
  - 0 transaction items have an empty SKU snapshot.
  - 26 categories.
- Customer shortcut login was not exercised (UI unavailable).
- **RETRACTED (re-checked 2026-11-30): no stale Prisma client.** `node_modules/.prisma/client` was regenerated Nov 30 (the Aug 6 date is the parent dir), its `index.d.ts` contains `clientRef`, and via `src/config/prisma.js` in the container `transaction.findFirst({select:{salesChannel,clientRef}})` and `part.findFirst({select:{markupOverride,oemNumbers}})` both succeed. Rows below marked FAIL/NOT-RUN "(container)" or "stale client" revert to unverified-live, not failed. Original (wrong) note kept for the record:
- ~~BLOCKER: the running backend container has a stale Prisma client.~~
  - `node_modules/.prisma/client` is dated Aug 6 and lacks `Transaction.salesChannel`, `Transaction.clientRef` and `Part.markupOverride` / `Part.oemNumbers`. The DB does have the `salesChannel` and `clientRef` columns.
  - Through the app's own `src/config/prisma.js`, `transaction.findFirst({select:{salesChannel,clientRef}})` throws "Unknown field `salesChannel`", and the same happens for the Part fields.
  - Impact: any write or query that touches these fields fails in this container. That covers the Stripe checkout transaction create (`CheckoutService.js:138`), the POS `clientRef` idempotency (`TransactionsService.js:240`), part create/update with OEM or markup override, and OEM search (`PartsRepository.js:58`). `GET /api/parts` still returns 200 because `PartsService.js:125-129` maps `part.oemNumbers || []` and `part.markupOverride ?? null`, which hides the problem.
  - The compose command `npx prisma generate && prisma migrate deploy && npm run dev` (`docker-compose.yml:33`) should regenerate the client, but the generated files were not refreshed (the volume `isande_itisdev_backend_node_modules` is stale). Fix is outside this task: regenerate in the container (`docker exec truck-system-backend npx prisma generate`, then restart) or recreate the node_modules volume. **This must be fixed before the demo.**

## Per-section results

Legend: UI = not run (extension disconnected). API = not run live for writes (DB is remote), except GETs noted. Status values:
- PASS = code and data support the claim.
- NOT-RUN = needs a live write, an LLM, or the UI.

### 1. Dashboard and walk-in sales
| Claim | UI | API | Effect | Status | Evidence |
|---|---|---|---|---|---|
| Low-Stock Watchlist shows Warning (stock <= min) and Critical (stock = 0) | label found | n/a | DB: 1 Critical, 8 Warning | PASS | `Dashboard.jsx:266`; severity at `Dashboard.jsx:52` |
| Critical items listed first | n/a | n/a | n/a | **FAIL** | `Dashboard.jsx:54` sorts by `deficit` descending, not by severity. A Warning with a larger shortfall outranks a stock-0 item with a small min (e.g. `ELC-ALT-00001` deficit 2 vs a Critical with min 1). |
| Alert indicator reachable from other pages | n/a | n/a | n/a | PASS (code) | `LowStockAlertPopover.jsx` exists; not seen rendered |
| **Recent Activity** label | label is "Recent Activities" | n/a | n/a | **LABEL-MISMATCH** | `Dashboard.jsx:492` |
| Activity records who and when | n/a | `/api/audit/logins` | sale entries show customer, item count and amount, not the staff actor | **FAIL** (partial) | `Dashboard.jsx:506-509` has no `processedBy`. Stock and purchasing entries come from in-memory React state (`App.jsx:82`, `addLog`) and vanish on reload, so they are not an audit trail. Only logins (AuthLog) and transactions are persisted. |
| **Sales POS Entry** / **Cash** / **Exact** / **Complete sale** labels | found by grep | n/a | n/a | PASS (labels) | grep: each label occurs in the frontend source |
| Complete sale deducts stock immediately | n/a | not run | code | PASS (code) | `TransactionsService.js:172-175`, `isImmediateSale` decrements `stock` |
| Customer lookup reuses existing record (no duplicate) | n/a | not run | code | PASS (code) | `TransactionsService.js:~178-200` matches `temp-` customers by email or phone |
| Invoice `INV-YYYYMMDD-####`, server-generated, Philippine day | n/a | not run | DB: 1210 conform | PASS | `invoiceNumbers.js:12`, `recordFormats.js:95-102` (UTC+8) |
| Duplicate-submit protection | n/a | not run | code and tests | PASS (code) | `clientRef` unique + replay lookup `TransactionsService.js:109,151`; `TransactionsInvoiceNumbering.test.js`. **Broken in the container until the Prisma client is regenerated.** |
| SKU snapshot on line | n/a | not run | DB: 0 empty | PASS | `TransactionsService.js:263` |

### 2. Online customer
| Claim | UI | API | Effect | Status | Evidence |
|---|---|---|---|---|---|
| Shortcut login | not run | not run | n/a | NOT-RUN | |
| Parts Assistant answers with live stock | not run | health false | n/a | **FAIL** | `/api/chat/health` returns `{"ok":false,"modelPresent":false}`; Ollama is not configured or reachable (`LlmClient.js:251`). |
| Truck then brand filter narrow catalog | not run | n/a | n/a | NOT-RUN | `StorefrontFilters.jsx:158` has the truck selector |
| Part drawer description/specs/**Customer Reviews** | not run | n/a | n/a | NOT-RUN | |
| Stripe test checkout, `WEB-` order | not run | n/a | DB: 358 existing WEB- rows | **FAIL** (container) | `CheckoutService.js:138` writes `salesChannel`, which the stale client rejects. Stripe key is `sk_test_`. |
| Stock reserved, not deducted, on checkout | n/a | n/a | code | PASS (code) | `CheckoutService.js:155-160` |
| Reviews limited to verified buyers | n/a | n/a | n/a | NOT-RUN | `routes/reviews.js` not inspected |
| **My Profile**: Personal Details, Company, Security | n/a | n/a | n/a | LABEL-MISMATCH (partial) | "Personal Details" found; "Company" and "Security" grep matched too broadly to confirm. Check `MyAccount.jsx` by eye. |

### 3. Parts, pricing, analytics
| Claim | UI | API | Effect | Status | Evidence |
|---|---|---|---|---|---|
| SKU suggested per category as `CAT-PRT-#####` | not run | `GET /api/parts/next-sku` (auth) | DB: 0 bad SKUs | PASS (code) | `PartsService.js:14-20`, `routes/parts.js:68` |
| OEM normalized on save, multiple allowed | n/a | n/a | n/a | NOT-RUN (blocked by stale client: `oemNumbers` field unknown) | `PartsService.js:151` |
| Selling price = cost x (1 + markup%), override beats global | n/a | n/a | code | PASS (code) | `utils/pricing.js` |
| Save of override/OEM works | n/a | n/a | n/a | **FAIL** (container) | `markupOverride` and `oemNumbers` unknown to the stale client |
| Vehicle-year compatibility filters storefront | n/a | n/a | n/a | NOT-RUN | |
| Needs attention, slow-moving 30/60/90/6 mo | label found | n/a | n/a | PASS (labels) | `Analytics.jsx:356`, `SlowMovingStockReport.jsx:14-17` |
| Revenue Trend In-store / Online | n/a | n/a | n/a | NOT-RUN | channel split reads `salesChannel` |
| **Last 7 days / Last 30 days / All time** labels | n/a | n/a | n/a | **LABEL-MISMATCH** | actual labels are "Last 7 Days", "Last 30 Days", "All Time" (`salesAnalytics.js:4-6`); the script's **bold** claims exact on-screen text |
| Busy Periods, Category Revenue, Top Movers, Payment Method Mix, Order Status | partial | n/a | n/a | PASS (labels) | chart titles at `Analytics.jsx:22-26` ("Category Revenue Allocation", "Order Status Breakdown" are longer than the script's wording) |
| Rank-delta indicators, ledger status change, PDF, report export | n/a | n/a | n/a | NOT-RUN | `getRankDeltaBadge` per DESIGN.md |

### 4. Category management
| Claim | UI | API | Effect | Status | Evidence |
|---|---|---|---|---|---|
| **Flat List** / **Hierarchy**, **Parent Category** labels | found by grep | n/a | DB: 26 categories | PASS (labels) | `CategoryManagement.jsx` |
| Add "Engine Body Part" with icon/color suggestion; flagged incomplete | n/a | n/a | n/a | NOT-RUN | write blocked |

### 5. Purchasing and payables
| Claim | UI | API | Effect | Status | Evidence |
|---|---|---|---|---|---|
| `PO-YYYYMMDD-####` number, kept from RFQ to PO | n/a | n/a | DB: 66/66 conform | PASS | `PurchaseOrdersService.js:90-94` |
| Receive increases stock and sets part cost to latest price | n/a | n/a | code | PASS (code) | `PurchaseOrdersService.js:143-157` |
| Problem Reported blocks Received | n/a | n/a | code | PASS (code, item-level only) | `PurchaseOrdersService.js:145` checks `inspectionStatus === 'Problem'` |
| "No step can be skipped" (status flow) | n/a | n/a | code | **FAIL** | `updatePOStatus` (`PurchaseOrdersService.js:130-173`, controller `PurchaseOrdersController.js:41`) accepts any status string and has no transition guard. Draft to Received, or Returned to Supplier to Received, is allowed over the API; only the UI limits it. |
| Returned to Supplier only from Problem Reported | n/a | n/a | code | PASS | `PurchaseOrdersService.js:240` |
| Payment Pending / Due Soon (<=7d) / Overdue / Paid | n/a | n/a | code | PASS (code) | `getPaymentStatus` `PurchaseOrdersService.js:67-78`. It uses server-local `setHours`, not Philippine time. |
| **Save Draft**, **Expected Arrival**, **Payment Deadline** labels | found by grep | n/a | n/a | PASS (labels) | |
| Billing Waiting Bills / Bills Received | n/a | n/a | code | PASS | `PurchaseOrdersService.js:248` |

### 6. Customer management
| Claim | UI | API | Effect | Status | Evidence |
|---|---|---|---|---|---|
| **Online Clients** / **Face-to-Face**, **Link to online account**, **Mark Ready for Pickup**, **Mark as Picked Up** | found by grep | n/a | n/a | PASS (labels) | `CustomerManagement.jsx` |
| Completed deducts, Cancelled releases reservation | n/a | n/a | code | PASS (code) | `TransactionsService.js:19-34, 88-96` |
| Order flow Placed to Ready to Completed enforced | n/a | n/a | code | NOT-RUN / gap | no ordering check in `updateStatus`, Order Placed to Completed is allowed (not claimed as enforced by the script, noted for Q&A) |
| Link to online account merges records | n/a | n/a | n/a | NOT-RUN | `routes/customers.js:449` |

## Failures: root-cause hypotheses
1. **Stale Prisma client in `truck-system-backend`** (blocks POS idempotency, online checkout, OEM, markup override, OEM search). `node_modules/.prisma/client` predates the schema (Aug 6 vs schema change Nov 30; the schema is bind-mounted, `node_modules` is a named volume). Compose runs `npx prisma generate` at start but the output did not refresh. Check for permissions or volume issues in the `generate` step. Evidence: `node src/config/prisma.js` select of `salesChannel` throws.
2. **Assistant down**: Ollama env/host not configured in compose (`LlmClient.js:251`); health reports `modelPresent:false`. The demo's "Parts Assistant" step cannot work without an Ollama model, or `LLM_PROVIDER=mock`.
3. **Critical not first**: `Dashboard.jsx:54` sorts by deficit only. Fix hypothesis: sort `severity` (critical first) then deficit.
4. **Recent Activity**: wording is "Recent Activities" (`Dashboard.jsx:492`); sale entries lack the staff actor (use `tx.processedBy`); stock/purchasing logs are not persisted (`App.jsx:82`).
5. **No server-side PO state machine**: `PurchaseOrdersService.js:130` and the controller accept any status.
6. Label drift: "Last 7/30 Days", "All Time" capitalization (`salesAnalytics.js:4-6`). Update the script text or the labels.
7. Seed data: Julia has 15 transactions (3 created today), not 3 purchases.
8. Known (not fixed): `SA-` stock-adjustment numbers use UTC day (`PartsRepository.js:130` uses `dateStr` from `PartsService`), unlike the Philippine-day `INV/WEB/PO` numbers.
9. `backend/package.json` has no `test` script (`npm test` fails); tests run via `npx vitest run`.

## Test data created (cleanup)
None. No writes performed. Temporary scripts were copied into the container as `/app/.q1.cjs` to `/app/.q4.cjs` and removed. An accidental empty `backend/.tmp_q.cjs` (from a mistyped command) was created and deleted.

## Coverage gaps (no automated tests found)
- Dashboard watchlist severity ordering and the Recent Activity composition.
- Analytics channel split (In-store/Online), rank deltas, slow-moving buckets (some component tests exist for Needs attention only).
- PO state-machine violations (no test that illegal transitions are rejected, because they are not rejected).
- Category management (icon/color suggestion, hierarchy).
- Customer merge (`routes/customers.js:449` has route tests but not the demo scenario) and the Ready/Picked Up flow end to end.
- Reviews (verified-buyer rule), `routes/reviews.js`: no route tests.
- Checkout/Stripe webhook path against a real Prisma client (tests mock Prisma, so the stale-client problem was invisible).
- Parts Assistant needs a live-LLM or mock-provider smoke test in compose.
