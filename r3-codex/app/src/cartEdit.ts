import { useCart } from './cart';

export const removeItem = (id: string) => useCart.setState(s => ({ items: s.items.filter(i => i.id !== id) }));
