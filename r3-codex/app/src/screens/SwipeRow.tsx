import React, { useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';

const OPEN = -88;

/** A row that swipes left to show Delete (React Native core: PanResponder and Animated). */
export function SwipeRow({ id, onDelete, children }: { id: string; onDelete: () => void; children: React.ReactNode }) {
  const x = useRef(new Animated.Value(0)).current;
  const [open, setOpen] = useState(false);
  const settle = (to: number) => {
    setOpen(to !== 0);
    Animated.spring(x, { toValue: to, useNativeDriver: true }).start();
  };
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderMove: (_, g) => x.setValue(Math.min(0, Math.max(OPEN * 1.5, g.dx))),
        onPanResponderRelease: (_, g) => settle(g.dx < OPEN / 2 ? OPEN : 0),
        onPanResponderTerminate: () => settle(0),
      }),
    [],
  );
  return (
    <View style={styles.wrap}>
      {open ? (
        <Pressable testID={`cart/delete/${id}`} onPress={onDelete} style={styles.delete}>
          <Text style={styles.deleteText}>Delete</Text>
        </Pressable>
      ) : null}
      <Animated.View testID={`cart/row/${id}`} style={[styles.row, { transform: [{ translateX: x }] }]} {...pan.panHandlers}>
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { overflow: 'hidden' },
  row: { backgroundColor: 'white', paddingVertical: 14, paddingHorizontal: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#ccc' },
  delete: { position: 'absolute', right: 0, top: 0, bottom: 0, width: -OPEN, backgroundColor: '#d1242f', alignItems: 'center', justifyContent: 'center' },
  deleteText: { color: 'white', fontWeight: '700' },
});
