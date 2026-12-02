import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, StyleSheet, View } from 'react-native';

import { ForecastDayRow } from '@/components/forecast-day-row';
import { AppText, Icon, Screen } from '@/components/ui';
import { WeatherWarningLink } from '@/components/weather-warning-ui';
import { useLanguage } from '@/language';
import { colors, homeColors, radius, space, touchTarget } from '@/theme';
import {
  formatWeatherTime, primaryWeather, weatherCondition, weatherDatasetUrl, weatherStaleAge,
  weatherTermsUrl,
} from '@/weather';
import { useForecast, useUv, useWeather } from '@/weather-hooks';
import { uvDatasetUrl, uvLevel } from '@/weather-uv';

export default function WeatherScreen() {
  const { copy, locale } = useLanguage();
  const router = useRouter();
  const labels = copy.weather;
  const weather = useWeather(locale);
  const uv = useUv(weather);
  const [showRainfall, setShowRainfall] = useState(false);
  const rain = weather.report?.rainfall;
  const fullTime = (time: number) => formatWeatherTime(time, locale, true);

  function openOfficial(url: string) {
    void Linking.openURL(url).catch(() => Alert.alert(labels.openLinkFailed));
  }

  return (
    <Screen hasHeader contentStyle={styles.screen}>
      <ObservationCard weather={weather} onRefresh={() => { weather.refresh(); uv.refresh(); }} />

      <WeatherWarningLink />

      <ForecastPreview onOpen={() => router.push('/weather/forecast')} />

      <UvSection uv={uv} />

      <View style={styles.section}>
        <AppText variant="homeHeading" accessibilityRole="header">{labels.temperatures}</AppText>
        <Pressable accessibilityRole="button" onPress={() => router.push('/weather/regional')}
          style={({ pressed }) => [styles.panel, styles.listRow, pressed && styles.pressed]}>
          <AppText variant="detail" tone="primary" style={styles.grow}>{labels.regional.open}</AppText>
          <Icon name="chevron.right" size={13} />
        </Pressable>
      </View>

      <View style={styles.section}>
        <AppText variant="homeHeading" accessibilityRole="header">{labels.rainfall}</AppText>
        <View style={styles.panel}>
          {rain ? (
            <>
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: showRainfall }}
                onPress={() => setShowRainfall((shown) => !shown)}
                style={({ pressed }) => [styles.listRow, pressed && styles.pressed]}>
                <View style={styles.grow}>
                  <AppText variant="detail" tone="primary">{showRainfall ? labels.showLess : labels.showRainfall(rain.readings.length)}</AppText>
                  <AppText variant="brandSubtitle" tone="muted">{labels.rainfallWindow(fullTime(rain.startTime), fullTime(rain.endTime))}</AppText>
                  {weather.now - rain.endTime >= weatherStaleAge && (
                    <AppText variant="caption" tone="muted">{labels.lastData}</AppText>
                  )}
                </View>
                <Icon name={showRainfall ? 'chevron.up' : 'chevron.down'} size={13} />
              </Pressable>
              {showRainfall && rain.readings.map(({ place, min, max }) => (
                <View key={place} style={[styles.listRow, styles.separator]}>
                  <AppText variant="detail" style={styles.grow}>{place}</AppText>
                  <View style={styles.rainValues}>
                    {min !== undefined && <AppText variant="caption" style={styles.number}>{labels.rainMin(min)}</AppText>}
                    {max !== undefined && <AppText variant="caption" style={styles.number}>{labels.rainMax(max)}</AppText>}
                  </View>
                </View>
              ))}
            </>
          ) : <AppText variant="detail" tone="muted" style={styles.empty}>{labels.noValue}</AppText>}
        </View>
      </View>

      <View style={styles.attribution}>
        <Pressable accessibilityRole="link" onPress={() => openOfficial(weatherDatasetUrl(locale))}
          style={({ pressed }) => [styles.sourceLink, pressed && styles.pressed]}>
          <AppText variant="detail" tone="primary" style={styles.linkText}>{labels.attribution}</AppText>
          <Icon name="arrow.up.right" size={13} />
        </Pressable>
        <Pressable accessibilityRole="link" onPress={() => openOfficial(uvDatasetUrl(locale))}
          style={({ pressed }) => [styles.sourceLink, pressed && styles.pressed]}>
          <AppText variant="brandSubtitle" tone="primary" style={styles.linkText}>{labels.uvDetail.source}</AppText>
          <Icon name="arrow.up.right" size={12} />
        </Pressable>
        <AppText variant="brandSubtitle" tone="muted" style={styles.center}>{labels.ownership}</AppText>
        <AppText variant="brandSubtitle" tone="muted" style={styles.center}>{labels.hongKongTime}</AppText>
        <Pressable accessibilityRole="link" onPress={() => openOfficial(weatherTermsUrl(locale))}
          style={({ pressed }) => [styles.sourceLink, pressed && styles.pressed]}>
          <AppText variant="brandSubtitle" tone="primary" style={styles.linkText}>{labels.terms}</AppText>
          <Icon name="arrow.up.right" size={12} />
        </Pressable>
      </View>
    </Screen>
  );
}

function ForecastPreview({ onOpen }: { onOpen: () => void }) {
  const { copy, locale } = useLanguage();
  const weather = copy.weather;
  const labels = weather.forecastDetail;
  const forecast = useForecast(locale);
  const days = forecast.days.slice(0, 3);
  const failure = forecast.failure === 'invalid' ? labels.invalid
    : forecast.failure === 'outdated' ? labels.outdated
      : forecast.failure ? weather.issues[forecast.failure] : undefined;
  const empty = forecast.loading ? labels.loading : forecast.expired ? labels.expired : labels.unavailable;

  return (
    <View style={styles.section}>
      <View style={styles.forecastHeading}>
        <AppText variant="homeHeading" accessibilityRole="header" style={styles.grow}>{labels.previewTitle}</AppText>
        <Pressable accessibilityRole="button" onPress={onOpen}
          style={({ pressed }) => [styles.forecastLink, pressed && styles.pressed]}>
          <AppText variant="caption" tone="primary" style={styles.forecastRight}>{labels.open}</AppText>
          <Icon name="chevron.right" size={12} />
        </Pressable>
      </View>
      <View style={styles.panel}>
        {days.length ? days.map((day, index) => (
          <View key={day.date} style={index > 0 ? styles.separator : undefined}>
            <ForecastDayRow day={day} now={forecast.now} />
          </View>
        )) : (
          <View style={styles.forecastRow} accessibilityLiveRegion="polite">
            {forecast.loading ? <ActivityIndicator size="small" color={colors.primary} /> : <Icon name="calendar" size={18} />}
            <AppText variant="detail" tone="muted" style={styles.grow}>{empty}</AppText>
          </View>
        )}
      </View>
      {forecast.updateTime !== undefined && (
        <AppText variant="brandSubtitle" tone="muted">
          {forecast.stale ? `${labels.previewPrevious} · ` : ''}
          {weather.updated(formatWeatherTime(forecast.updateTime, locale, true))}
        </AppText>
      )}
      {days.length > 0 && days.length < 3 && (
        <AppText variant="brandSubtitle" tone="muted">{labels.previewCount(days.length)}</AppText>
      )}
      {failure && <AppText variant="brandSubtitle" tone="error" accessibilityRole="alert">{failure}</AppText>}
    </View>
  );
}

const uvColors = { low: '#387544', moderate: '#bd8d16', high: '#b75719', veryHigh: '#b5303c', extreme: '#75459d' };

function UvSection({ uv }: { uv: ReturnType<typeof useUv> }) {
  const { copy: { weather }, locale } = useLanguage();
  const labels = weather.uvDetail;
  const reading = uv.reading;
  const level = reading?.value === undefined ? undefined : uvLevel(reading.value);
  const hint = level === 'low' ? labels.low : level === 'veryHigh' || level === 'extreme' ? labels.extraProtection : labels.protection;

  return <View style={styles.section}>
    <AppText variant="homeHeading" accessibilityRole="header">{weather.uv}</AppText>
    <View style={[styles.panel, styles.uvPanel]} accessibilityLiveRegion="polite">
      {level && reading ? <>
        <View accessible accessibilityLabel={`${weather.uv} ${reading.value} · ${labels.levels[level]}`} style={styles.uvReading}>
          <View accessible={false} style={[styles.uvIndicator, { backgroundColor: uvColors[level] }]} />
          <AppText variant="title" style={styles.number}>{reading.value}</AppText>
          <AppText variant="detail" style={styles.grow}>{labels.levels[level]}</AppText>
        </View>
        <AppText variant="detail">{hint}</AppText>
        {reading.observedAt !== undefined && <AppText variant="caption" tone="muted">
          {[reading.place, weather.observed(formatWeatherTime(reading.observedAt, locale, true))].filter(Boolean).join(' · ')}
        </AppText>}
      </> : <AppText variant="detail" tone={uv.failure ? 'error' : 'muted'}>
        {uv.failure ? weather.issues[uv.failure] : uv.loading ? weather.loading : labels.noObservation}
      </AppText>}
      {level && uv.failure && <AppText variant="caption" tone="error" accessibilityRole="alert">{weather.issues[uv.failure]}</AppText>}
    </View>
  </View>;
}

function ObservationCard({ weather, onRefresh }: { weather: ReturnType<typeof useWeather>; onRefresh: () => void }) {
  const { copy, locale } = useLanguage();
  const labels = copy.weather;
  const { temperature, humidity } = primaryWeather(weather.report);
  const [icon, condition] = weatherCondition(weather.report?.icons[0]);
  const time = (timestamp: number, full = weather.stale) => formatWeatherTime(timestamp, locale, full);
  const temperatureTime = weather.raw?.temperature?.recordTime;
  const status = weather.raw && !weather.report ? labels.expired
    : weather.stale ? labels.lastData
      : weather.loading && !weather.report ? labels.loading : !weather.report ? labels.unavailable : undefined;

  return (
    <LinearGradient colors={[homeColors.weatherBright, colors.primary, homeColors.weatherDeep]}
      start={{ x: 0, y: 0 }} end={{ x: 1, y: 0.85 }} style={styles.hero}>
      <View pointerEvents="none" style={[styles.wave, styles.waveLeft]} />
      <View pointerEvents="none" style={[styles.wave, styles.waveRight]} />
      <View style={styles.heroHeading}>
        <AppText variant="detail" tone="onPrimaryMuted" style={styles.grow}>{labels.observations}</AppText>
        <Pressable accessibilityRole="button" accessibilityLabel={weather.failure ? labels.retry : labels.refresh}
          accessibilityHint={weather.canRefresh || weather.refreshing ? undefined : labels.retryWait}
          accessibilityState={{ disabled: !weather.canRefresh, busy: weather.refreshing }} disabled={!weather.canRefresh}
          onPress={onRefresh}
          style={({ pressed }) => [styles.refresh, !weather.canRefresh && styles.refreshDisabled, pressed && styles.pressed]}>
          {weather.refreshing ? <ActivityIndicator color={colors.onPrimary} size="small" />
            : <Icon name="arrow.clockwise" size={19} color={colors.onPrimary} />}
          {weather.failure && <AppText variant="caption" tone="onPrimary">{labels.retry}</AppText>}
        </Pressable>
      </View>
      <View style={styles.heroHeading}>
        <AppText variant="display" tone="onPrimary" style={[styles.grow, styles.temperature]}>
          {temperature ? `${temperature.value}°C` : '—'}
        </AppText>
        <View accessible accessibilityLabel={labels.conditions[condition]}>
          <Icon name={icon} size={40} color={homeColors.weatherIcon} />
        </View>
      </View>
      {temperature && <AppText variant="homeCardTitle" tone="onPrimary">{temperature.place}</AppText>}
      {weather.report && !temperature && <AppText variant="detail" tone="onPrimaryMuted">{labels.temperatureUnavailable}</AppText>}
      {status && <AppText variant="detail" tone="onPrimary" accessibilityLiveRegion="polite">{status}</AppText>}
      {weather.failure && (
        <AppText variant="brandSubtitle" tone="onPrimaryMuted" accessibilityRole="alert">{labels.issues[weather.failure]}</AppText>
      )}
      {weather.report && weather.languageFallback && (
        <AppText variant="brandSubtitle" tone="onPrimaryMuted">{labels.languageFallback}</AppText>
      )}

      <View style={styles.metrics}>
        <WeatherMetric label={labels.humidity} value={humidity ? `${humidity.value}%` : labels.noValue}
          note={humidity && weather.report?.humidity
            ? labels.humidityObservation(humidity.place, time(weather.report.humidity.recordTime)) : undefined} />
        <WeatherMetric label={labels.temperatureTime}
          value={temperatureTime === undefined ? labels.noValue : time(temperatureTime)} />
      </View>
      {weather.raw && (
        <AppText variant="brandSubtitle" tone="onPrimaryMuted">{labels.updated(time(weather.raw.updateTime, true))}</AppText>
      )}
      {condition !== 'unknown' && weather.report?.iconUpdateTime !== undefined && (
        <AppText variant="caption" tone="onPrimaryMuted">
          {labels.conditions[condition]} · {labels.iconTime(time(weather.report.iconUpdateTime, true))}
        </AppText>
      )}
    </LinearGradient>
  );
}

function WeatherMetric({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <View style={styles.metric}>
      <AppText variant="caption" tone="onPrimaryMuted">{label}</AppText>
      <AppText variant="title" tone="onPrimary" style={styles.number}>
        {value}
      </AppText>
      {note && <AppText variant="brandSubtitle" tone="onPrimaryMuted">{note}</AppText>}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { gap: space.lg },
  section: { gap: space.sm },
  grow: { flex: 1, minWidth: 0 },
  hero: { padding: space.lg, gap: space.sm, overflow: 'hidden', borderRadius: radius.largeCard },
  heroHeading: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  temperature: { fontSize: 52, fontVariant: ['tabular-nums'] },
  refresh: {
    minWidth: touchTarget, minHeight: touchTarget, paddingHorizontal: space.sm,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs,
    borderColor: homeColors.weatherDivider, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.pill,
  },
  refreshDisabled: { opacity: 0.62 },
  metrics: {
    flexDirection: 'row', gap: space.sm, paddingTop: space.sm, marginTop: space.sm,
    borderTopColor: homeColors.weatherDivider, borderTopWidth: StyleSheet.hairlineWidth,
  },
  metric: { flex: 1, minWidth: 0, gap: space.xs },
  wave: { position: 'absolute', bottom: -55, width: '78%', height: 108, borderRadius: '50%' },
  waveLeft: { left: '-10%', backgroundColor: homeColors.weatherWaveLight, transform: [{ rotate: '4deg' }] },
  waveRight: { right: '-12%', backgroundColor: homeColors.weatherWave, transform: [{ rotate: '-8deg' }] },
  panel: {
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, borderRadius: radius.largeCard,
    backgroundColor: colors.surface, overflow: 'hidden',
  },
  uvPanel: { padding: space.md, gap: space.xs },
  uvReading: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  uvIndicator: { width: 5, height: 20, borderRadius: radius.pill },
  forecastHeading: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  forecastLink: { minHeight: touchTarget, maxWidth: '51%', flexDirection: 'row', alignItems: 'center', gap: space.xs },
  forecastRight: { flexShrink: 1, textAlign: 'right' },
  forecastRow: {
    minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.sm,
    paddingHorizontal: space.md, paddingVertical: space.sm,
  },
  listRow: {
    flexDirection: 'row', alignItems: 'center', minHeight: touchTarget,
    paddingHorizontal: space.md, paddingVertical: space.sm, gap: space.sm,
  },
  empty: { padding: space.md },
  separator: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  number: { fontVariant: ['tabular-nums'] },
  rainValues: { alignItems: 'flex-end', maxWidth: '42%' },
  attribution: { alignItems: 'center' },
  sourceLink: { minHeight: touchTarget, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs },
  linkText: { flexShrink: 1, textAlign: 'center' },
  center: { textAlign: 'center' },
  pressed: { opacity: 0.7 },
});
