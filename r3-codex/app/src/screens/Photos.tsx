import React, { useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

export type Photo = { id: string; color: string };

/** The product's photos: swipe sideways for the next or the previous one. */
export function Photos({ photos }: { photos: Photo[] }) {
  const [index, setIndex] = useState(0);
  const { width } = useWindowDimensions();
  const threshold = width / 4;
  const count = useRef(photos.length);
  count.current = photos.length;
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderRelease: (_, g) => {
          if (g.dx < -threshold) setIndex(i => Math.min(count.current - 1, i + 1));
          else if (g.dx > threshold) setIndex(i => Math.max(0, i - 1));
        },
      }),
    [threshold],
  );
  const photo = photos[index];
  return (
    <View testID="product/photos" style={[styles.photo, { backgroundColor: photo?.color ?? '#e6e6e6' }]} {...pan.panHandlers}>
      <Text testID="product/photo-count" style={styles.count}>{photos.length ? `${index + 1}/${photos.length}` : ''}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  photo: { height: 180, borderRadius: 8, justifyContent: 'flex-end', alignItems: 'flex-end', padding: 8 },
  count: { color: 'white', fontWeight: '700' },
});
