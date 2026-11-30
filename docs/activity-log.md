# Activity Log

## [2026-07-04] Repository Cleanup & Audit
- **Goal:** Remove dead code, redundant scripts, and unnecessary dependencies.
- **Actions Taken:**
  - Audited and retained the high-quality `src/tests` (RTL frontend tests & Supertest backend tests).
  - Permanently deleted the python E2E scripts (`tests/qa/`) as they were out of scope for our Node.js stack and used only for debugging.
  - Removed outdated AI patching scripts from the project root (`fix_filters.js`, `update_homepage.js`, `update_tweaks.js`).
  - Archived backend seeder scripts (`seedMockPOs.js`, `seedTestTransactionsAndReviews.js`, `seed_firebase.js`) to a `.archive` folder (gitignored).
  - Swept `package.json` files: Removed unused `lucide-react` from frontend, and `bcryptjs`, `jsonwebtoken`, `mongodb-memory-server` from backend.
- **Rationale:** Strict adherence to the `ponytail` (Deletion over addition) and `testing-qa` (Meaningful tests) skills.

## [2026-07-04] Planning Phase 4 (Upcoming)
- Finalized the architecture for migrating Customer profile metadata (Saved Parts, Phone, Avatar) strictly to MongoDB while leaving Auth to Firebase.
- Planned UI refinements: Centering the category grid and cleaning up the filter reset buttons.

## [2026-07-11] UI Refinements & Testing Setup
- **Goal:** Improve Admin UI real estate, refine Parts Inventory grids, and configure E2E testing.
- **Actions Taken:**
  - Added collapsible sidebar toggle to `App.jsx` for the Admin global navigation.
  - Refactored `PartsCatalog.jsx` grid cards into a bento-box layout with updated Phosphor icons.
  - Fixed overflow clipping issues in `CompatibilityFilter.jsx` dropdowns via `menuPortalTarget`.
  - Added Playwright fixtures and test teardown scripts for upcoming E2E authentication testing.
  - Formatted Dashboard KPI values to 1 decimal place with exact value tooltips.
  - Styled Low Stock Watchlist rows with red highlights and added double-click pre-filtered inventory routing.
  - Overhauled Parts Catalog category filters to a space-efficient two-tier scrolling pill layout.
  - Enforced a dependency between Vehicle Brand and Series dropdowns in the Compatibility Filter.
- **Rationale:** Maximize horizontal screen space for data-dense grids and prepare for robust E2E test coverage.

## [2026-11-26] Local AI Parts Assistant (Ollama)
- **Goal:** Replace the mock storefront chatbot reply with a locally hosted LLM that finds parts and answers site-help questions.
- **Actions Taken:**
  - Added `LlmClient` (Ollama over native fetch, typed errors, `keep_alive`, health check, mock provider), customer-safe `AssistantTools`, and `ChatService` with a 4-round tool loop and a per-turn wall-clock cap (`LLM_TURN_MAX_MS`).
  - Added `POST /api/chat`, `POST /api/chat/stream` (NDJSON) and `GET /api/chat/health` with auth, zod validation and per-user rate limiting; wired `StorefrontChatbot.jsx` to stream replies and show real part cards.
  - Tool output is an allow-list projection: selling price plus a preformatted `priceDisplay` in the store currency, available stock and a derived `stockStatus`; no cost, supplier, markup or minimum-stock data.
  - Assistant search is token-based (stopwords dropped, every token must match, partial-match fallback) via the new read-only `PartsRepository.searchCustomerParts`; `/api/parts` is unchanged.
  - Added a Playwright e2e spec (mock and live modes) and documented setup, env vars and troubleshooting in `README.md`.
- **Rationale:** Local-only model (no paid APIs) with no schema change; internal data can never reach the model or the customer.


## [2026-11-30] Consolidated local document-numbering work onto origin/master
- **Goal:** Land the local SKU / OEM / document-numbering work on the rewritten `origin/master` (branch `feat/document-numbering`, ticket TTP-75).
- **Actions Taken:**
  - origin/master already implements this feature (`recordFormats.js` CAT-PRT-##### SKUs, `normalizeOemNumbers`, `nextInvoiceNumber`, `clientRef`, SA- numbers), so the local CATEGORY-PARTTYPE-##### scheme, `documentNumber.js`, `idempotencyKey` and the SkuField / OEM chip editor were not ported.
  - Kept: PurchaseOrdersService on `retryOnUniqueViolation`, zod `issues` in validation errors, invoice/POS service tests, receipt line SKU, dashboard stale-selection pruning, `docs/data-formats.md` (rewritten), and migration `20261130000000_standardize_document_numbering` (creates the columns schema.prisma already declares).
  - Backups: `backup/master-pre-consolidation`, `backup/TTP-28-pre-consolidation`.
