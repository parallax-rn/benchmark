import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

const KEY = 'hidden';

/** The products the user hid. */
export async function loadHidden(): Promise<string[]> {
  const raw = await AsyncStorage.getItem(KEY);
  return raw ? (JSON.parse(raw) as string[]) : [];
}

export function useHidden(): string[] {
  const [hidden, setHidden] = useState<string[]>([]);
  useEffect(() => {
    loadHidden().then(setHidden);
  }, []);
  return hidden;
}
