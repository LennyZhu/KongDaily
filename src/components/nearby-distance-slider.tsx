import { useRef } from 'react';
import { StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { customNearbyDistance, nearbyDistanceStep, nearbyMaximumDistance } from '@/nearby-distance';
import { colors, touchTarget } from '@/theme';

/** Draft-only control: the parent applies the radius explicitly. */
export function NearbyDistanceSlider({ value, onChange, label, valueText }: {
  value: number; onChange: (value: number) => void; label: string; valueText: string;
}) {
  const width = useRef(0);
  function move(event: GestureResponderEvent) {
    if (width.current > 0) onChange(customNearbyDistance(event.nativeEvent.locationX / width.current * nearbyMaximumDistance));
  }
  return <View style={styles.slider} accessible accessibilityRole="adjustable" accessibilityLabel={label}
    accessibilityValue={{ min: 0, max: nearbyMaximumDistance, now: value, text: valueText }}
    accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
    onAccessibilityAction={({ nativeEvent: { actionName } }) => {
      if (actionName === 'increment' || actionName === 'decrement')
        onChange(customNearbyDistance(value + (actionName === 'increment' ? nearbyDistanceStep : -nearbyDistanceStep)));
    }}
    onLayout={({ nativeEvent }) => { width.current = nativeEvent.layout.width; }}
    onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true}
    onResponderTerminationRequest={() => false} onResponderGrant={move} onResponderMove={move}>
    <View pointerEvents="none" style={styles.track} />
    <View pointerEvents="none" style={[styles.fill, { width: `${value / nearbyMaximumDistance * 100}%` }]} />
    <View pointerEvents="none" style={[styles.thumb, { left: `${value / nearbyMaximumDistance * 100}%` }]} />
  </View>;
}

const styles = StyleSheet.create({
  slider: { height: touchTarget, marginHorizontal: 12, justifyContent: 'center' },
  track: { height: 4, borderRadius: 2, backgroundColor: colors.border },
  fill: { position: 'absolute', height: 4, borderRadius: 2, backgroundColor: colors.primary },
  thumb: { position: 'absolute', width: 24, height: 24, marginLeft: -12, borderRadius: 12, backgroundColor: colors.primary },
});
