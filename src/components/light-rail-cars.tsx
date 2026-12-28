import { StyleSheet, View } from 'react-native';

export function LightRailCars({ length, color }: { length: 1 | 2; color: string }) {
  const car = <View style={styles.car}>
    <View style={[styles.carBody, { borderColor: color }]}>
      <View style={[styles.carWindow, { backgroundColor: color }]} />
      <View style={[styles.carWindow, { backgroundColor: color }]} />
    </View>
    <View style={styles.carWheels}>
      <View style={[styles.carWheel, { backgroundColor: color }]} />
      <View style={[styles.carWheel, { backgroundColor: color }]} />
    </View>
  </View>;
  return <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={styles.cars}>
    {car}
    {length === 2 && <View style={[styles.coupler, { backgroundColor: color }]} />}
    {length === 2 && car}
  </View>;
}

const styles = StyleSheet.create({
  cars: { width: 24, height: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', flexShrink: 0 },
  car: { width: 11, height: 10 },
  carBody: { width: 11, height: 8, borderRadius: 2, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly' },
  carWindow: { width: 3, height: 2, borderRadius: 0.5 },
  carWheels: { height: 2, flexDirection: 'row', justifyContent: 'space-around' },
  carWheel: { width: 2, height: 2, borderRadius: 1 },
  coupler: { width: 2, height: 1 },
});
