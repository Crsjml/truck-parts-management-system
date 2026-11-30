const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  console.log("Fetching data...");
  const onlineCustomers = await prisma.customer.findMany({
    where: { NOT: { authId: { startsWith: 'temp-' } } }
  });
  
  if (onlineCustomers.length === 0) {
    console.log("No online customers found! Run the main seed first.");
    return;
  }

  const parts = await prisma.part.findMany({
    include: { category: true }
  });

  if (parts.length === 0) return;

  // We want to force certain parts to be "top movers" and some to be "slow movers"
  // Let's sort parts by ID for determinism, and pick a few.
  parts.sort((a, b) => a.id.localeCompare(b.id));
  const bestSellers = parts.slice(0, 3);
  const slowMovers = parts.slice(3, 8);
  const normalParts = parts.slice(8);

  // Generate Dates
  const now = new Date();
  const txDates = [];

  // 1. Heavy recent activity (last 7 days): ~30 orders
  for (let i = 0; i < 30; i++) {
    const d = new Date(now.getTime() - Math.random() * 7 * 24 * 60 * 60 * 1000);
    txDates.push(d);
  }

  // 2. Heavy recent activity (last 30 days): ~70 orders
  for (let i = 0; i < 70; i++) {
    const d = new Date(now.getTime() - Math.random() * 30 * 24 * 60 * 60 * 1000);
    txDates.push(d);
  }

  // 3. 2-year spread: ~200 orders with seasonality
  for (let i = 0; i < 24; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 15);
    const month = d.getMonth();
    // Peak season (Nov, Dec) gets more
    let count = 6;
    if (month === 10 || month === 11) count = 20;
    else if (month === 1) count = 2; // slow month

    const startOfMonth = new Date(d.getFullYear(), d.getMonth(), 1);
    const endOfMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0);

    for (let j = 0; j < count; j++) {
      const randTime = startOfMonth.getTime() + Math.random() * (endOfMonth.getTime() - startOfMonth.getTime());
      txDates.push(new Date(randTime));
    }
  }

  // Shuffle dates
  txDates.sort(() => Math.random() - 0.5);

  const MARKUP_FACTOR = 1.15;
  const VAT_RATE = 0.12;
  const round2 = (n) => Math.round(n * 100) / 100;

  console.log(`Generating ${txDates.length} online transactions...`);

  let count = 0;
  for (const date of txDates) {
    const customer = onlineCustomers[Math.floor(Math.random() * onlineCustomers.length)];
    
    // Pick parts
    const rand = Math.random();
    let selectedParts = [];
    if (rand < 0.4) { // 40% chance best sellers
      selectedParts = [bestSellers[Math.floor(Math.random() * bestSellers.length)]];
    } else if (rand < 0.45) { // 5% chance slow movers
      selectedParts = [slowMovers[Math.floor(Math.random() * slowMovers.length)]];
    } else { // 55% normal parts
      const qty = Math.floor(Math.random() * 3) + 1;
      for (let k = 0; k < qty; k++) {
        selectedParts.push(normalParts[Math.floor(Math.random() * normalParts.length)]);
      }
    }
    
    // Deduplicate
    selectedParts = [...new Set(selectedParts)];
    if (selectedParts.length === 0) selectedParts = [parts[0]];

    let subtotalAgg = 0;
    const itemsData = selectedParts.map(part => {
      // Best sellers sell in higher quantities
      const isBestSeller = bestSellers.some(b => b.id === part.id);
      let qty = 1;
      if (isBestSeller) {
        qty = Math.floor(Math.random() * 5) + 2; // 2 to 6
      } else {
        qty = Math.floor(Math.random() * 2) + 1; // 1 to 2
      }

      const rawSubtotal = part.price * qty;
      const subtotalWithMarkup = rawSubtotal * MARKUP_FACTOR;
      subtotalAgg += subtotalWithMarkup;

      return {
        partId: part.id,
        name: part.name,
        quantity: qty,
        price: round2(part.price) // Cost price
      };
    });

    const taxAmount = subtotalAgg * VAT_RATE;
    const total = subtotalAgg + taxAmount;

    const paymentMethod = Math.random() > 0.5 ? 'CARD' : 'GCASH';
    const invoiceNumber = `WEB-${date.getTime().toString().slice(-6)}-${Math.floor(Math.random() * 1000)}`;

    await prisma.transaction.create({
      data: {
        userId: customer.authId,
        customerName: customer.displayName,
        customerEmail: customer.email,
        customerContact: customer.phoneNumber || 'N/A',
        subtotal: round2(subtotalAgg),
        taxAmount: round2(taxAmount),
        total: round2(total),
        status: 'COMPLETED',
        paymentMethod: paymentMethod,
        invoiceNumber: invoiceNumber,
        transactionDate: date,
        stripeSessionId: `cs_test_simulated_${Date.now()}_${Math.random().toString(36).substring(7)}`,
        items: {
          create: itemsData
        }
      }
    });
    count++;
    if (count % 50 === 0) console.log(`Created ${count} transactions...`);
  }

  console.log(`✅ Successfully seeded ${count} online transactions!`);
}

main()
  .catch(e => console.error(e))
  .finally(async () => {
    await prisma.$disconnect();
  });
