import React, { useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, Text, View } from 'react-native';

const SECTIONS = [
  { name: 'Deals', caption: 'Discounts this week' },
  { name: 'Picks', caption: 'Chosen for you' },
  { name: 'Popular', caption: 'What others buy' },
  { name: 'New arrivals', caption: 'Just in stock' },
];
const HOLD_MS = 300;

/** Home's sections in the user's order: hold a row's handle, then drag it up or down. */
export function HomeSections() {
  const [order, setOrder] = useState(SECTIONS.map(s => s.name));
  const [dragging, setDragging] = useState<string | null>(null);
  const rowHeight = useRef(0);
  const dy = useRef(new Animated.Value(0)).current;
  const move = (name: string, by: number) =>
    setOrder(o => {
      const from = o.indexOf(name);
      const to = Math.max(0, Math.min(o.length - 1, from + by));
      const next = o.filter(n => n !== name);
      next.splice(to, 0, name);
      return next;
    });
  return (
    <View>
      <Text style={styles.heading}>Home sections</Text>
      {order.map(name => (
        <SectionRow key={name} name={name} caption={SECTIONS.find(s => s.name === name)!.caption} dragging={dragging === name} dy={dy}
          onLayout={h => (rowHeight.current = h)}
          onStart={() => (dy.setValue(0), setDragging(name))}
          onEnd={d => {
            setDragging(null);
            dy.setValue(0);
            move(name, Math.round(d / rowHeight.current));
          }}
        />
      ))}
      <Text testID="sections/order" style={styles.order}>{order.join(', ')}</Text>
    </View>
  );
}

function SectionRow({ name, caption, dragging, dy, onLayout, onStart, onEnd }: { name: string; caption: string; dragging: boolean; dy: Animated.Value; onLayout: (h: number) => void; onStart: () => void; onEnd: (dy: number) => void }) {
  const active = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handlers = useRef({ onStart, onEnd });
  handlers.current = { onStart, onEnd };
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => !active.current,
        onPanResponderGrant: () => {
          active.current = false;
          timer.current = setTimeout(() => ((active.current = true), handlers.current.onStart()), HOLD_MS);
        },
        onPanResponderMove: (_, g) => {
          if (active.current) dy.setValue(g.dy);
          else if (Math.abs(g.dy) > 8 && timer.current) clearTimeout(timer.current);
        },
        onPanResponderRelease: (_, g) => {
          if (timer.current) clearTimeout(timer.current);
          if (active.current) handlers.current.onEnd(g.dy);
          active.current = false;
        },
        onPanResponderTerminate: () => {
          if (timer.current) clearTimeout(timer.current);
          if (active.current) handlers.current.onEnd(0);
          active.current = false;
        },
      }),
    [dy],
  );
  return (
    <Animated.View testID={`sections/row/${name}`} onLayout={e => onLayout(e.nativeEvent.layout.height)} style={[styles.row, dragging && { transform: [{ translateY: dy }], zIndex: 1, backgroundColor: '#eef3ff' }]}>
      <View>
        <Text style={styles.name}>{name}</Text>
        <Text style={styles.caption}>{caption}</Text>
      </View>
      <View testID={`sections/handle/${name}`} style={styles.handle} {...pan.panHandlers}>
        <Text style={styles.grip}>≡</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 16, fontWeight: '700', marginTop: 24, marginBottom: 4 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 4, backgroundColor: 'white', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#ccc' },
  name: { fontSize: 16 },
  caption: { fontSize: 12, color: '#777' },
  handle: { paddingHorizontal: 16, paddingVertical: 8 },
  grip: { fontSize: 20, color: '#999' },
  order: { marginTop: 8, color: '#555' },
});
