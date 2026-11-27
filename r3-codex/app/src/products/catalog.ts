import { useCallback, useEffect, useRef, useState } from 'react';
import { API, getStock, type Product } from '../api';

export const PAGE_SIZE = 20;
type Page = { items: Product[]; page: number; next: number | null };

function fetchPage(page: number, etag?: string | null) {
  return fetch(`${API}/products?page=${page}`, { headers: etag ? { 'If-None-Match': etag } : {} });
}

export function useCatalog() {
  const [items, setItems] = useState<Product[] | null>(null);
  const [stock, setStock] = useState<Record<string, number>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [done, setDone] = useState(false);
  const etag = useRef<string | null>(null);
  const loading = useRef(false);

  useEffect(() => {
    fetchPage(1).then(async res => {
      const body = (await res.json()) as Page;
      etag.current = res.headers.get('etag');
      setItems(body.items);
      setDone(body.next === null);
    });
    getStock().then(r => setStock(r.body));
  }, []);

  const loadMore = useCallback(async () => {
    if (!items || done || loading.current) return;
    loading.current = true;
    try {
      const res = await fetchPage(items.length / PAGE_SIZE + 1);
      const body = (await res.json()) as Page;
      setItems([...items, ...body.items]);
      setDone(body.next === null);
    } finally {
      loading.current = false;
    }
  }, [items, done]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetchPage(1, etag.current);
      if (res.status === 304) return;
      const body = (await res.json()) as Page;
      etag.current = res.headers.get('etag');
      setItems(body.items);
      setDone(body.next === null);
    } catch (e) {
      console.warn('refresh failed', e);
    } finally {
      setRefreshing(false);
    }
  }, []);

  return { items, stock, refreshing, loadMore, refresh };
}
