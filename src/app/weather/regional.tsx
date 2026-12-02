import { useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, StyleSheet, View } from 'react-native';

import { AppText, Filters, Icon, Screen } from '@/components/ui';
import { useLanguage } from '@/language';
import { colors, radius, space, touchTarget } from '@/theme';
import { formatWeatherTime, weatherHideAge } from '@/weather';
import { useRegionalTemperatures } from '@/weather-hooks';
import { formatRegionalTemperature, regionalAreas, regionalDatasetUrl, regionalStaleAge, regionalTemperatureRows, type RegionalArea } from '@/weather-regional';

export default function RegionalWeatherScreen() {
  const { copy: { weather }, locale } = useLanguage();
  const [area, setArea] = useState<RegionalArea>('all');
  const data = useRegionalTemperatures();
  const rows = regionalTemperatureRows(data.report, area, locale, data.now);
  const at = data.report?.observedAt;
  const isHistorical = at !== undefined && data.now - at >= regionalStaleAge;
  const isExpired = at !== undefined && data.now - at >= weatherHideAge;

  return (
    <Screen hasHeader contentStyle={styles.screen}>
      <View style={styles.heading}>
        <View style={styles.copy}>
          <AppText variant="detail">{weather.regional.subtitle}</AppText>
          {at !== undefined && <AppText variant="caption" tone="muted">{weather.observed(formatWeatherTime(at, locale, true))}</AppText>}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={data.failure ? weather.retry : weather.refresh}
          accessibilityState={{ busy: data.refreshing, disabled: !data.canRefresh }}
          accessibilityHint={!data.canRefresh && !data.refreshing ? weather.retryWait : undefined}
          disabled={!data.canRefresh} onPress={data.refresh}
          style={[styles.button, !data.canRefresh && styles.disabled]}>
          {data.refreshing ? <ActivityIndicator size="small" color={colors.primary} /> : <Icon name="arrow.clockwise" size={18} />}
        </Pressable>
      </View>
      {isHistorical && <AppText variant="caption" tone="muted" accessibilityLiveRegion="polite">
        {isExpired ? weather.expired : weather.lastData}
      </AppText>}
      {data.failure && <AppText variant="caption" tone="error" accessibilityRole="alert">{weather.issues[data.failure]}</AppText>}
      <Filters options={regionalAreas.map(key => [key, weather.regional.areas[key]])} selected={area} onSelect={setArea} />
      <View style={styles.panel}>
        {rows.length ? rows.map((row, index) => (
          <View key={row.id} style={[styles.row, index > 0 && styles.divider]} accessible>
            <View style={styles.copy}>
              <AppText variant="detail">{row.name[locale]}</AppText>
              {!isHistorical && row.stale && row.value !== undefined && (
                <AppText variant="caption" tone="muted">{weather.lastData}</AppText>
              )}
              {row.observedAt !== at && <AppText variant="caption" tone="muted">
                {weather.observed(formatWeatherTime(row.observedAt, locale, true))}
              </AppText>}
            </View>
            {row.value === undefined ? <AppText variant="caption" tone="muted" style={styles.value}>{weather.regional.noReading}</AppText>
              : <AppText variant="homeCardTitle" style={styles.value}>{formatRegionalTemperature(row.value, row.precision)}</AppText>}
          </View>
        )) : <AppText variant="detail" tone="muted" style={styles.row} accessibilityLiveRegion="polite">
          {data.loading ? weather.loading : data.report ? weather.regional.noStations : weather.unavailable}
        </AppText>}
      </View>
      <Pressable accessibilityRole="link"
        onPress={() => void Linking.openURL(regionalDatasetUrl(locale)).catch(() => Alert.alert(weather.openLinkFailed))}
        style={styles.source}>
        <AppText variant="caption" tone="primary" style={styles.copy}>{weather.attribution}</AppText>
        <Icon name="arrow.up.right" size={12} />
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { gap: space.md },
  heading: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
  copy: { flex: 1, minWidth: 0 },
  button: { minWidth: touchTarget, minHeight: touchTarget, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.6 },
  panel: { borderRadius: radius.card, borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth,
    backgroundColor: colors.surface },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  value: { textAlign: 'right', maxWidth: '45%', fontVariant: ['tabular-nums'] },
  source: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: touchTarget },
});
