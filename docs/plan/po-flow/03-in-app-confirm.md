# 03 — In-app confirmation dialog (replace browser `confirm()`)

**Ticket:** TTP-95 · **Size:** S · **Tier:** Admin (minimalist)

## Problem
Native `confirm()` breaks the UI on: Receive (`PurchasingModule.jsx:722`), Cancel PO (`:723`), Return to Supplier (`:918`). Also Archive supplier (`:585`) and Archive product (`:2490`) — same fix, include them.

## Reuse (ponytail rung 2)
`ConfirmDialog` already exists, private to `AddPartDrawer.jsx:788` (built on `ui/Drawer.jsx`, has `tone='destructive'`). **Move it** to `frontend/src/components/ui/ConfirmDialog.jsx`, export, import back into `AddPartDrawer`. No new component invented.

## Tasks
1. Extract `ConfirmDialog` + `emptyConfirmDialog` to `ui/ConfirmDialog.jsx`; `AddPartDrawer` imports it. Zero behavior change there.
2. In `PurchasingModule`: `const [confirmDialog, setConfirmDialog] = useState(emptyConfirmDialog)` + helper
   `const askConfirm = (opts) => new Promise(resolve => setConfirmDialog({ ...opts, isOpen: true, resolve }))` — on confirm `resolve(true)`, on close `resolve(false)`, then reset. Callers keep linear `if (!(await askConfirm(...))) return;`.
3. Replace the 5 `confirm()` calls. Copy:
   - **Receive** — "Receive products for {poNumber}?" / "{n} items will be added to stock. This can't be undone." / "Receive & add stock", neutral.
   - **Cancel** — "Cancel {poNumber}?" / "The order will be closed and can't be reopened." / "Cancel order", destructive (Alarm Red, DESIGN.md Two-Red Rule).
   - **Return** — "Send back to supplier?" / existing sentence / "Send back", destructive.
   - **Archive supplier/product** — existing sentence, "Archive", neutral.
4. Render `<ConfirmDialog …/>` once at component root. Must stack above the PO modal portal — check `Drawer` z-index vs PO modal; bump if needed.
5. Leave `alert()` error fallbacks alone (toast path is primary; out of scope).
6. Tests: grep `__tests__` for `window.confirm` mocks; switch to clicking the dialog's confirm button. Add one: clicking Receive opens dialog; dismissing it does not call `updatePurchaseOrderStatus`.

## Validate
```
cd frontend && npm test && npm run build
```

## Risks
- Esc must close only the confirm, not the PO modal underneath — copy AddPartDrawer's `if (!confirmDialog.isOpen)` guard onto the PO modal's Esc handler.
