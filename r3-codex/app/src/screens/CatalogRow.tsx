import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Product } from '../api';
import { formatPrice } from '../price';

export function CatalogRow({ item, stock, onOpen, onQuickAdd }: { item: Product; stock?: number; onOpen: () => void; onQuickAdd: () => void }) {
  return (
    <Pressable testID={`row/${item.id}`} onPress={onOpen} onLongPress={onQuickAdd} delayLongPress={500} style={styles.row}>
      <Text style={styles.name}>{item.name}</Text>
      <View style={styles.side}>
        {stock !== undefined ? <Text testID={`row/${item.id}/stock`}>{stock > 0 ? 'In stock' : 'Out of stock'}</Text> : null}
        <Text testID={`row/${item.id}/price`}>{formatPrice(item.price)}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#ccc', backgroundColor: 'white' },
  name: { fontSize: 16 },
  side: { flexDirection: 'row', gap: 12 },
});
