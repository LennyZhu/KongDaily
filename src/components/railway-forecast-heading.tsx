import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui';
import { useLanguage } from '@/language';
import { space, touchTarget } from '@/theme';

export function RailwayForecastHeading({ title, onViewAll }: { title: string; onViewAll?: () => void }) {
  const { copy } = useLanguage();
  return <View style={styles.heading}>
    <AppText variant="homeHeading" accessibilityRole="header" style={styles.title}>{title}</AppText>
    {onViewAll && <Pressable accessibilityRole="button" accessibilityLabel={copy.railwayFavorites.viewAllDirections}
      onPress={onViewAll} style={styles.action}>
      <AppText variant="detail" tone="primary" style={styles.label}>{copy.railwayFavorites.viewAllDirections}</AppText>
    </Pressable>}
  </View>;
}

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.sm },
  title: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  action: { minWidth: touchTarget, minHeight: touchTarget, maxWidth: '100%', justifyContent: 'center', marginStart: 'auto' },
  label: { flexShrink: 1 },
});
