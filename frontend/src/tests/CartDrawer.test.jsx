import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

vi.mock('../context/SettingsContext', () => ({
  useSettings: () => ({
    // stand-in for the real helper: 15% markup, PHP, 2 decimals
    formatCurrency: (amount) =>
      `PHP ${(Math.round(amount * 1.15 * 100) / 100).toFixed(2)}`,
    displayCurrency: 'PHP',
  }),
}));

import CartDrawer from '../components/CartDrawer';

const brakePad = { id: '1', name: 'Brake Pad', price: 1000, quantity: 2, stock: 5, availableStock: 5 };

const renderCart = (item = brakePad) =>
  render(
    <CartDrawer
      isCartOpen
      setIsCartOpen={() => {}}
      cart={[item]}
      cartTotalItems={2}
      cartTotalAmount={2000}
      updateCartQuantity={() => {}}
      removeFromCart={() => {}}
      handleCheckout={() => {}}
      isCheckingOut={false}
    />
  );

describe('CartDrawer pricing', () => {
  it('renders the marked-up unit price, never the raw price', () => {
    renderCart();
    expect(screen.getByText(/PHP 1,?150\.00/)).toBeInTheDocument();
    expect(screen.queryByText('PHP 1000')).not.toBeInTheDocument();
  });

  it('renders a line subtotal of unit price times quantity', () => {
    renderCart();
    expect(screen.getAllByText(/PHP 2,?300\.00/)).toHaveLength(2);
  });

  it('labels the primary action Checkout', () => {
    renderCart();
    expect(screen.getByRole('button', { name: /checkout/i })).toBeInTheDocument();
  });

  it('marks the subtotal as a live region so screen readers announce changes', () => {
    renderCart();
    const matches = screen.getAllByText(/PHP 2,?300\.00/);
    const liveMatch = matches.find((el) => el.getAttribute('aria-live') === 'polite');
    expect(liveMatch).toBeTruthy();
  });
});

describe('CartDrawer quantity controls', () => {
  it('disables adding at the available-stock limit and still allows reducing quantity', () => {
    renderCart({ ...brakePad, reservedStock: 3, availableStock: 2 });
    expect(screen.getByRole('button', { name: 'Increase quantity of Brake Pad' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Decrease quantity of Brake Pad' })).toBeEnabled();
  });

  it('allows adding when more stock is available', () => {
    renderCart();
    expect(screen.getByRole('button', { name: 'Increase quantity of Brake Pad' })).toBeEnabled();
  });
});
