import React, { useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import type { Product } from '../api';
import { useCatalog } from '../products/catalog';
import { useHidden } from '../products/hidden';
import type { ScreenProps } from '../routes';
import { CatalogRow } from './CatalogRow';
import { QuickAdd } from './QuickAdd';

export function Products({ navigation }: ScreenProps<'Products'>) {
  const { items, stock, refreshing, loadMore, refresh } = useCatalog();
  const hidden = useHidden();
  const [quick, setQuick] = useState<Product | null>(null);
  if (!items) return <Text style={styles.loading}>Loading…</Text>;
  return (
    <View style={styles.page}>
      {refreshing ? <Text testID="products/refreshing" style={styles.refreshing}>Refreshing…</Text> : null}
      <FlatList
        testID="products/list"
        data={items.filter(p => !hidden.includes(p.id))}
        keyExtractor={p => p.id}
        onEndReached={loadMore}
        onEndReachedThreshold={0.5}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
        renderItem={({ item }) => (
          <CatalogRow item={item} stock={stock[item.id] ?? 0} onOpen={() => navigation.navigate('Product', { id: item.id })} onQuickAdd={() => setQuick(item)} />
        )}
      />
      {quick ? <QuickAdd item={quick} onClose={() => setQuick(null)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  loading: { padding: 16 },
  refreshing: { textAlign: 'center', padding: 6, color: '#555' },
});
