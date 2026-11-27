import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

const KEY = 'hidden';

/** The products the user hid. Older versions stored them as one comma-separated string; newer ones store an array. */
export async function loadHidden(): Promise<string[]> {
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) return [];
  const value = JSON.parse(raw) as string[] | string;
  return Array.isArray(value) ? value : value.split(',');
}

export function useHidden(): string[] {
  const [hidden, setHidden] = useState<string[]>([]);
  useEffect(() => {
    loadHidden().then(setHidden);
  }, []);
  return hidden;
}
