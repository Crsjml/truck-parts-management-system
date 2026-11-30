# PO / RFQ Flow UX — Overview

**Ticket:** TTP-95 (Build purchase order creation form) — parent TTP-19. Status-flow parts touch TTP-84.
**File hotspot:** `frontend/src/components/PurchasingModule.jsx` (footer `2240–2430`, date fields `1983–2030`, `updatePoStatus` `721`, `handleReturnToSupplier` `916`).
**Backend:** `backend/src/services/PurchaseOrdersService.js` (`PO_TRANSITIONS` `88`, `updatePurchaseOrderDetails` `277`, `createPurchaseOrder`).

## Current lifecycle (as coded)

```
Draft ──Send RFQ──▶ RFQ Sent ──Confirm──▶ Confirmed ──Receive──▶ Received
  └──────────Confirm (skips RFQ!)─────────▲            │
                                                     Problem Reported ─▶ Returned to Supplier
Billing (separate track): Waiting Bills ──▶ Bills Received
```

## What each term means (answers to the user's questions)

| Thing | Meaning | When it belongs |
|---|---|---|
| **RFQ PDF** | Request-for-Quote sheet sent to supplier asking for prices | Draft, RFQ Sent |
| **PO PDF** | Formal purchase order (binding, after prices agreed) | Confirmed onward |
| **Save Draft** | Saves dates/notes without changing stage | Draft, RFQ Sent |
| **Send RFQ** | Marks RFQ as sent to supplier → stage RFQ Sent | Draft |
| **Save Quoted Prices** | Record the prices the supplier quoted back | RFQ Sent (primary), Confirmed (invoice correction) |
| **Confirm Order** | Lock prices/dates, order is now binding | RFQ Sent only (decision below) |
| **Receive Products** | Goods arrived & checked → stock increments | Confirmed |
| **Mark Bills Received** | Supplier's invoice/bill (paper) arrived — accounts payable track, independent of goods. Unlocks payment tracking | Confirmed, Received |

## Workstreams (run sequentially — all edit the same file)

| # | Doc | Issues covered | Size |
|---|---|---|---|
| 1 | [01-date-constraints.md](./01-date-constraints.md) | Expected arrival ≥ today; payment deadline ≥ order date | S |
| 2 | [02-stage-footer.md](./02-stage-footer.md) | Button clutter, tooltips, Confirm-before-RFQ, quoted prices / bills placement | M |
| 3 | [03-in-app-confirm.md](./03-in-app-confirm.md) | Replace browser `confirm()` (Receive, Cancel, Return) with in-app dialog | S |

Order: 1 → 3 → 2 (2 rewrites the footer that 3 touches the handlers of; doing 3 first keeps 2's diff clean).

## Decisions needing sign-off

1. **Confirm Order requires RFQ Sent** (recommended). Remove `'Confirmed'` from `PO_TRANSITIONS.Draft`. Matches the existing comment "no skipping". Breaks one test row (`['Draft','Confirmed']` in `PurchaseOrdersStatus.test.js:67`) — update it to the rejected list.
2. **Quoted prices editable in RFQ Sent** (new) **and Confirmed** (kept for invoice corrections). Backend already allows any non-Received/Cancelled status — FE-only change.
3. **Bills Received moves out of the footer** into the header billing badge row as a small inline action. Footer = stage-advancement only.

## Execution

Each workstream → one `general-purpose` subagent, `model: sonnet`, effort medium, sequential. Each runs `npm test` in `frontend/` (and `backend/` for 1, 2), then the mandatory UI gate (`design-taste-frontend` → `impeccable`, minimalist/admin tier). Commits local only, `fix(TTP-95): …`, no push.
