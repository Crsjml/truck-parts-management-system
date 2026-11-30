# 02 — Stage-gated footer, tooltips, flow rules

**Ticket:** TTP-95 (+ TTP-84 status flow) · **Size:** M · **Tier:** Admin (minimalist — flat, no glow/lift)
**Skills:** `minimalist-ui`, `web-design-guidelines`, `impeccable` → gate `design-taste-frontend`, `impeccable`.

## Problem
Footer (`PurchasingModule.jsx:2240–2430`) shows every action at once: RFQ PDF + PO PDF always, Save Draft + Cancel + Send RFQ + Confirm in Draft, Save Quoted + Bills + Receive in Confirmed. User can't tell what's next, can Confirm without sending RFQ, and quoting prices only happens *after* confirming (backwards).

## Target per stage

| Stage | Left (doc) | Secondary | Primary (one) | Next-step hint |
|---|---|---|---|---|
| Draft | RFQ PDF | Cancel · Save Draft | **Send RFQ** | "Next: download the RFQ PDF, send it to the supplier, then mark RFQ sent." |
| RFQ Sent | RFQ PDF | Cancel · Save Draft · Save Quoted Prices | **Confirm Order** | "Waiting on supplier quote. Enter quoted prices, then confirm." |
| Confirmed | PO PDF | Cancel · Update Prices | **Receive Products (n/N)** | "Check off each delivered item, then receive to add stock." |
| Problem Reported | PO PDF | — | **Send Back to Supplier** | existing |
| Received | PO PDF | — | **Reorder / Duplicate** | "Stock added." |

- **Exactly one primary button per stage.** Everything else `bg-secondary`.
- Hint = one `text-xs text-muted-foreground` line above the footer row. No icons, no boxes.
- **Tooltips:** every footer button gets a plain `title` (admin tier; `AnimatedTooltip` is motion-heavy — skip). Copy:
  - RFQ PDF — "Price request to send the supplier. No prices are binding yet."
  - PO PDF — "Official purchase order with agreed prices."
  - Save Draft — "Save dates and notes. Doesn't change the stage."
  - Send RFQ — "Mark the RFQ as sent to the supplier."
  - Save Quoted Prices / Update Prices — "Record the unit prices the supplier quoted."
  - Confirm Order — "Lock in prices and dates. The order becomes binding."
  - Receive Products — enabled: "Add received quantities to stock." disabled: "Check all N items first."
  - Cancel — "Cancel this order. Can't be undone."
- Disabled-with-reason only for Receive Products (shows progress). Others: hide when not applicable.

## Flow rule changes
1. **Confirm requires RFQ Sent.** Backend: `PO_TRANSITIONS.Draft = ['RFQ Sent','Cancelled']`. Update `PurchaseOrdersStatus.test.js:67` — move `['Draft','Confirmed']` to rejected cases. FE: no Confirm button in Draft.
2. **Quoted price inputs** (`:2096` `isConfirmed ? <input…>`) → editable when `['RFQ Sent','Confirmed'].includes(status)`. Backend already permits.
3. **Bills Received out of footer.** Next to billing `StatusBadge` (`:1919`), when `billingStatus === 'Waiting Bills'` and status ∈ {Confirmed, Received}: small text button "Mark invoice received", `title="The supplier's bill/invoice has arrived. Needed before paying the supplier."`. Remove both footer copies (`:2358`, `:2408`).

## Tasks
1. Backend transition + test update.
2. `STAGE_HINT` const map (status → string) near top of component.
3. Rewrite footer block per table; one primary.
4. Expand quoted-price editable condition.
5. Move Bills action into header.
6. Update `PurchasingModule.test.jsx` (~192 Confirm test: PO must be RFQ Sent; ~212 Save Quoted). Add: Draft shows no Confirm button; Draft shows RFQ PDF not PO PDF.
7. UI gate skills; screenshot each stage light + dark if cluster is up.

## Validate
```
cd backend && npm test -- PurchaseOrdersStatus
cd frontend && npm test -- PurchasingModule && npm run build
```

## Risks
- Demo script may confirm a Draft directly — grep `docs/demo-*.md` for it; update wording if so.
- File ~2800 lines; don't extract footer to new component unless diff gets ugly (YAGNI).
