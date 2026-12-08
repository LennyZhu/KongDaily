import type { PropsWithChildren } from 'react';
import { StyleSheet, View } from 'react-native';
import { HomeTrafficNewsContent } from '@/components/traffic-news-ui';
import { useWeatherWarningLinkState, WeatherWarningLinkContent } from '@/components/weather-warning-ui';
import { useTrafficNews } from '@/traffic-news-hooks';
import { space } from '@/theme';

/** Existing subscriptions are owned once here; content components only present them. */
export function HomeAlertRegion({ children }: PropsWithChildren) {
  const weather = useWeatherWarningLinkState(true);
  const traffic = useTrafficNews();
  const hasWeather = weather.status === 'active' && weather.warnings.length > 0;
  const hasTraffic = traffic.unread.length > 0 && !!traffic.state.snapshot;
  return <View style={styles.region}>
    {(hasWeather || hasTraffic) && <View style={styles.alerts}>
      <WeatherWarningLinkContent compact state={weather} />
      <HomeTrafficNewsContent state={traffic.state} unread={traffic.unread} />
    </View>}
    {children}
  </View>;
}
const styles = StyleSheet.create({
  region: { gap: space.lg, overflow: 'visible' },
  alerts: { gap: space.sm },
});
