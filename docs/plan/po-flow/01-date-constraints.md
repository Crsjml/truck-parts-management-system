# 01 — Date constraints (Expected Arrival, Payment Deadline)

**Ticket:** TTP-95 · **Size:** S · **Tier:** Admin (minimalist)

## Problem
`<input type="date">` for Expected Arrival (`PurchasingModule.jsx:1986`) and Payment Deadline (`:2013`) accept any date, including past ones. Backend `parseOptionalDate` only checks validity.

## Rules
- **Expected Arrival ≥ today** (local date).
- **Payment Deadline ≥ order date** (`viewingPo.createdAt` date part; for a new PO = today). No upper bound.
- Editing an *existing* PO whose stored expected date is already past (overdue RFQ) must still save if the user didn't change it — validate only when value differs from stored.

## Tasks
1. **FE helper** — `const toLocalIso = (d = new Date()) => new Date(d).toLocaleDateString('en-CA')` (YYYY-MM-DD local; `toISOString` is UTC and off-by-one in PH +08 before 8am). Put next to `getPoFormFromOrder`.
2. **Native `min` attr** (ponytail rung 4):
   - Expected: `min={toLocalIso()}`.
   - Payment: `min={viewingPo ? toLocalIso(viewingPo.createdAt) : toLocalIso()}`.
3. **Guard in save paths** — `savePo`, `saveRfqDetails`, and the Confirm branch of `updatePoStatus`: if expected changed and `< today` → `notifyError("Expected arrival can't be in the past.")` + set `validationErrors.expectedDeliveryDate`. If payment `< orderDate` → `notifyError('Payment deadline must be on or after the order date.')`. One shared `validatePoDates(poForm, viewingPo)` returning error string or null (three callers, so helper is justified).
4. **Backend** (`PurchaseOrdersService.js`) — trust boundary, mirror the rule:
   - `createPurchaseOrder`: reject expected < start of today; reject payment < start of today.
   - `updatePurchaseOrderDetails`: reject expected < today **only if it changed** vs `po.expectedDeliveryDate`; reject payment < `po.createdAt` date.
   - Throw plain `Error` (existing pattern → 400 via controller).
5. **Tests**
   - Backend: add cases to `backend/src/services/__tests__/PurchaseOrdersService.test.js` (past expected rejected on create; unchanged past expected allowed on update; payment before createdAt rejected).
   - Frontend: one case in `PurchasingModule.test.jsx` asserting `min` attribute on both inputs.

## Validate
```
cd backend && npm test -- PurchaseOrders
cd frontend && npm test -- PurchasingModule
```

## Risks
- Timezone: compare as `YYYY-MM-DD` strings on FE; on BE compare date-only (`setHours(0,0,0,0)`). Docker container TZ may be UTC — allow 1-day leniency on BE, mark with `// ponytail:` comment.
