import { useEffect } from 'react';
import type { Product } from './api';

// Cart events: a screen announces an add, and whoever listens reacts (the cart itself, a badge, analytics).
type Listener = (p: Product) => void;
const listeners = new Set<Listener>();

export function onAddToCart(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export const emitAddToCart = (p: Product) => listeners.forEach(fn => fn(p));

/** Listens to cart adds while the calling component is mounted. */
export function useAddToCartListener(fn: Listener) {
  useEffect(() => {
    const off = onAddToCart(fn);
    return () => {
      off;
    };
  }, [fn]);
}
