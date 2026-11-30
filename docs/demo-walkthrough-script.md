# Tarlac Truck Pitstop: Full System Demo Script

Spoken narration for a live walkthrough of the admin dashboard, POS, storefront, and account flows. Each line is what you'd actually say while performing the action on screen. Bracketed notes are actions, not lines to read.

Credentials: `docs/seed-accounts.md`. Admin login for both admin segments: `admin@tarlactruckparts.local` / `Admin@12345`.

---

## Part 1: Admin dashboard and POS

### 1. Log in as admin
"I'll start by logging in as an admin." [Sign in with the admin account.]

### 2. Dashboard overview
"This is the dashboard, the first thing a manager sees each morning. Let me walk through it."

### 3. Low stock watchlist
"Here's the low stock watchlist. There are two severity levels: critical, meaning quantity has hit zero, and warning, meaning it's dropped below the reorder point but isn't out yet."

### 4. Low stock alerts
"There's also a low stock alerts popover up here, for when you're not on the dashboard tab and just need a quick check." [Open it from the header.]

### 5. Recent activities
"And down here is recent activities, our audit trail. Every sale, restock, and edit shows up here in order."

### 6. Walk-in customer, admin side
"Now let's say a customer walks up to the counter. I'll head into the POS."

### 7. Sales POS entry
"I'll open a new sale."

### 8. Select a part
"I'll search for a part and add it to the ticket."

### 9. Checkout
"Now I'll move to checkout."

### 10. Find returning customer
"Let's attach this to an existing customer." [Search **Julia Kirsten Palomo**, the one with 3 prior orders.] "This one has 3 prior orders, so you can see order history carries over."

### 11. Cash as payment method
"I'll pay with cash."

### 12. Pay exact
"And I'll pay the exact amount, no change owed."

### 13. Complete sale
"Complete the sale." [Point back to Recent Activities.] "And there it is, already showing up in recent activities."

### 14. Log out
"I'll log out, using the button in the left nav specifically, not just closing the tab."

---

## Part 2: Online customer, guest to signed in

### 15. Online customer, no account yet
"Now let's switch to the customer side. I don't have an account yet, so I'm landing on the storefront as a guest."

### 16. Show login/register page
"Here's the login and register screen."

### 17. Use the shortcut login
"For the demo I'll just use the shortcut login instead of typing everything out."

### 18. Landing page
"And I'm in, back on the landing page."

### 19. Ask the Parts Assistant (then leave it loading)
"Let me show you the Parts Assistant. Customers can ask it about a specific part, like whether it's in stock or what it fits." [Open it, type a question such as "Do you have brake pads for an Isuzu Elf?", send it.] "It takes a few seconds to check the inventory, so while it works, let me show you something else."

### 20. Select your truck
"I'll select my truck." [Pick a truck.] "Notice the catalog only shows parts that fit it. Fitment is the biggest problem when buying truck parts, so the filtering happens right away."

### 21. Select any brand
"I'll narrow it down further by brand."

### 21a. Back to the Parts Assistant
[Reopen the assistant.] "And the Parts Assistant has answered. It checked our live stock and tells the customer what we have and whether it fits, without them having to call the store."

### 22. Catalog page
"Here's the filtered catalog."

### 23. Select a part
"Let's open a part."

### 24. Description and specifications
"You've got the description here, and specifications over here, so it's not all one wall of text."

### 25. Customer reviews
"And reviews right below."

### 26. Add to cart
"I'll add this to my cart."

### 27. Cart pop-out
"Here's the cart flyout, just to confirm it landed."

### 28. Checkout
"Let's go to checkout."

### 29. Card info
"Online payments go through Stripe. Since this is a demo, Stripe is in test mode, so no real money moves. I'll use Stripe's official test card, 4242 4242 4242 4242, with any future expiry date and any CVC. In production, this same screen takes real cards."

### 30. Use your name
"And I'll put my own name on the card field."

### 31. Complete checkout
"Complete the order."

### 32. Track my order
"Now I'll go track my order and show you it's actually there."

### 33. Show review
"Here's the review section on a completed order."

### 34. Edit a past review
"I can edit a review I already left."

### 35. Create a new review
"Or, on a different completed order, leave a brand new one, so you see both paths."

### 36. My profile
"Let's check out my profile."

### 37. Personal details
"Personal details here."

### 38. Company
"Company info here."

### 39. Security
"And security settings here."

---

## Part 3: Admin catalog and analytics

### 40. Log back in as admin
"I'll switch back to the admin account."

### 41. Create new part
"Let's create a new part."

### 42. Apply a template
"I won't start from a blank form, I'll apply an existing part as a template."

### 43. Change the name
"I'll rename it to 2026."

### 44. Add SKU
[Pick the category first.] "The SKU fills in by itself. Every SKU follows the same pattern: a three-letter category code, a three-letter part code, and a five-digit number, like BRK-PAD-00012. The system suggests the next free number, so codes never clash."

### 45. Select category
"I'll assign it a category."

### 46. Next step
"Next step."

### 47. Vehicle compatibility
"I'll add a compatible year."

### 48. Next step
"Next step again."

### 49. Save part
"And save." [Point out it's now findable from the catalog.]

### 50. Open analytics
"Let's jump into analytics."

### 51. Overview
"This is the overview tab."

### 52. Needs attention
"Needs attention is where the important callouts live."

### 53. Pending pickups/orders
"Here are orders sitting in pending pickup."

### 54. Stocked, unsold parts
"And here's stock we're holding that hasn't sold at all, dead inventory."

### 55. Slow-moving stock
"There's a dedicated slow-moving stock view too."

### 56. Revenue trend
"Now the revenue trend chart."

### 57. Filters: channel
"I can filter by channel, in-store versus online."

### 58. Filters: range
"And by range, last 7 days, last 30, or all time."

### 59. Busy periods
"Notice busy periods stays consistent no matter which filter I pick, it doesn't contradict itself."

### 60. Category revenue
"Category revenue shows how each category is doing."

### 61. Top movers
"Top movers, right here."

### 62. Full report
"Let's click into the full report."

### 63. Ranking icons
"These icons show ranking, like this one is up some percent compared to last period."

### 64. Payment method mix
"Here's the payment method mix."

### 65. Order status
"And order status."

### 66. Change order status
"Note you don't change status from this chart, that happens down in the sales invoice ledger, which I'll show now."

### 67. Sales invoice ledger
"Here's the ledger."

### 68. Status and invoices
"Order status and invoices both live here, this is where you'd actually action those pending pickups I mentioned earlier."

---

## Part 4: Admin category management

### 69. Create new category
"Let's look at category management."

### 70. Flat list / hierarchy view
"You can toggle between a flat list and a hierarchy view."

### 71. Main categories
"These are the main categories."

### 72. Subcategories
"And they expand to show subcategories underneath."

### 73. Add category
"I'll add a new one."

### 74. Category name
"I'll call it 'Engine Body Part.'"

### 75. Auto-suggested icon and color
"Watch this, it auto-suggests an icon and color based on the name, I didn't pick these."

### 76. Parent category
"I'll assign it a parent category, and you can see it drop into the hierarchy as a new branch."

---

*End of script.*
