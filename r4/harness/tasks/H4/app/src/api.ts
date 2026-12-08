export const API = 'http://127.0.0.1:8797';

export type Product = { id: string; name: string; price: number | string; description: string; restockedAt: string; stock?: number };

async function json<T>(path: string, init?: RequestInit): Promise<{ ok: boolean; status: number; body: T }> {
  const res = await fetch(API + path, init);
  return { ok: res.ok, status: res.status, body: (await res.json()) as T };
}

export const getProducts = () => json<Product[]>('/products');
export const getStock = () => json<Record<string, number>>('/stock');
// The product detail may send the price in minor units ({ amount, currency }, the mobile payload): the app keeps one Product shape.
export type Money = { amount: number; currency: string };
const priceOf = (p: number | string | Money): number | string => (typeof p === 'object' && p !== null ? p.amount / 100 : p);
export const getProduct = (id: string) =>
  json<Omit<Product, 'price'> & { price: number | string | Money }>(`/products/${encodeURIComponent(id)}`).then(r => ({ ...r, body: { ...r.body, price: priceOf(r.body.price) } as Product }));
export const searchProducts = (q: string) => json<Product[]>(`/search?q=${encodeURIComponent(q)}`);
export const getProfile = () => json<{ name: string }>('/profile');

export type SaveResult = { data: { name: string; updatedAt: string } | null; error?: string };
export const saveProfile = (name: string) =>
  json<SaveResult>('/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });

export type CartLine = { id: string; name: string; price: number | string; qty: number };
export type CartResponse = { data: { items: CartLine[] } };
export const addToCart = (id: string) =>
  json<CartResponse>('/cart', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
