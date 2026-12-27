import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui';
import { useLanguage } from '@/language';
import { space } from '@/theme';

export const compactRoute = { paddingVertical: space.sm, gap: space.sm };

export function NearbyRouteSummary({ title, subtitle, direction, boarding, distance, entrance, spoken }: {
  title: string; subtitle?: string; direction?: string; boarding: string; distance: string;
  entrance?: boolean; spoken: string;
}) {
  const { locale } = useLanguage();
  const range = locale === 'en'
    ? (entrance ? 'Entrance · about ' : 'About ') + distance
    : (entrance ? '入口約 ' : '約 ') + distance;
  return <>
    <View style={styles.line}>
      <AppText variant="homeCardTitle" style={styles.text}>{title}</AppText>
      {!!subtitle && <AppText variant="detail" tone="muted" style={styles.text}>{subtitle}</AppText>}
    </View>
    {!!direction && <AppText variant="detail">{direction}</AppText>}
    <AppText variant="detail" tone="muted" accessibilityLabel={spoken}>
      {boarding}<AppText variant="caption" tone="primary"> · {range}</AppText>
    </AppText>
  </>;
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: space.sm },
  text: { maxWidth: '100%', flexShrink: 1 },
});
