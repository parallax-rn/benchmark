import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { Product } from '../api';
import { useCart } from '../cart';
import { formatPrice } from '../price';
import { Button } from '../ui';

export function QuickAdd({ item, onClose }: { item: Product; onClose: () => void }) {
  const add = useCart(s => s.add);
  return (
    <View testID="quickadd/sheet" style={styles.sheet}>
      <Text style={styles.title}>{item.name}</Text>
      <Text style={styles.price}>{formatPrice(item.price)}</Text>
      <Button id="quickadd/add" label="Add to cart" onPress={() => (add(item), onClose())} />
      <Button id="quickadd/close" label="Close" onPress={onClose} />
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, paddingBottom: 40, backgroundColor: 'white', borderTopLeftRadius: 16, borderTopRightRadius: 16, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 12 },
  title: { fontSize: 20, fontWeight: '700' },
  price: { fontSize: 16, marginVertical: 6 },
});
