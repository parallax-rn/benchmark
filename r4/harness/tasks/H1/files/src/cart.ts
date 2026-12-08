import { create } from 'zustand';
import { parsePrice } from './price';
import { addToCart, type CartLine, type Product } from './api';

export type CartItem = { id: string; name: string; price: number; qty: number };

type Cart = { items: CartItem[]; add: (p: Product) => Promise<void>; clear: () => void };

const toItems = (lines: CartLine[]): CartItem[] => lines.map(l => ({ id: l.id, name: l.name, price: parsePrice(l.price), qty: l.qty }));

// The server keeps the cart: every add answers with the whole cart.
export const useCart = create<Cart>(set => ({
  items: [],
  add: async p => {
    const r = await addToCart(p.id);
    if (!r.ok) return;
    set({ items: toItems(r.body.items ?? []) });
  },
  clear: () => set({ items: [] }),
}));

export function cartTotal(items: CartItem[]): number {
  return items.reduce((sum, i) => sum + i.price * i.qty, 0);
}
