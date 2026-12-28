import { useEffect } from 'react';
import { installTimetableUpdates } from '@/bus-timetable-runtime';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { complianceDocuments } from '@/compliance-content';
import { TrafficNewsShortcut } from '@/components/traffic-news-ui';
import { LanguageProvider, useLanguage } from '@/language';
import { colors, typography } from '@/theme';

export default function RootLayout() {
  return (
    <>
      <StatusBar style="dark" />
      <LanguageProvider>
        <RootStack />
      </LanguageProvider>
    </>
  );
}

function RootStack() {
  useEffect(installTimetableUpdates, []);
  const { copy, locale } = useLanguage();
  const { privacy, support } = complianceDocuments[locale];

  return (
    <Stack screenOptions={{
      contentStyle: { backgroundColor: colors.background },
      headerStyle: { backgroundColor: colors.surface },
      headerTitleStyle: { ...typography.title, color: colors.text },
      headerTintColor: colors.primary,
      headerBackButtonDisplayMode: 'minimal',
    }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="settings" options={{ title: copy.settings.title }} />
      <Stack.Screen name="settings/privacy" options={{ title: privacy.title }} />
      <Stack.Screen name="settings/support" options={{ title: support.title }} />
      <Stack.Screen name="settings/credits" options={{ title: copy.compliance.creditsHeader }} />
      <Stack.Screen name="search" options={{ title: copy.search.title }} />
      <Stack.Screen name="search/facility-map" options={{ title: copy.search.facilityMap }} />
      <Stack.Screen name="weather" options={{
        title: copy.weather.title,
        headerStyle: { backgroundColor: colors.tintedBackground },
        headerShadowVisible: false,
      }} />
      <Stack.Screen name="weather/forecast" options={{
        title: copy.weather.forecast,
        headerStyle: { backgroundColor: colors.tintedBackground },
        headerShadowVisible: false,
      }} />
      <Stack.Screen name="weather/regional" options={{
        title: copy.weather.temperatures,
        headerStyle: { backgroundColor: colors.tintedBackground },
        headerShadowVisible: false,
      }} />
      <Stack.Screen name="weather/warnings" options={{
        title: copy.weather.warning.title,
        headerStyle: { backgroundColor: colors.tintedBackground },
        headerShadowVisible: false,
      }} />
      <Stack.Screen name="traffic-news" options={{ title: copy.trafficNews.title }} />
      <Stack.Screen name="bus" options={{ headerShown: false }} />
      <Stack.Screen name="transport" options={{
        title: copy.transport.title,
        headerRight: () => <TrafficNewsShortcut />,
        headerStyle: { backgroundColor: colors.tintedBackground },
        headerShadowVisible: false,
      }} />
      <Stack.Screen name="tram/[kind]" options={{ title: copy.transport.modes.tram }} />
      <Stack.Screen name="ferry/[id]" options={{ title: copy.transport.modes.ferry }} />
      <Stack.Screen name="minibus/[id]" options={{ title: copy.transport.modes.minibus }} />
      <Stack.Screen name="mtr/[kind]" options={{ title: copy.transport.modes.mtr }} />
      <Stack.Screen name="light-rail/[kind]" options={{ title: copy.transport.modes.lightRail }} />
      <Stack.Screen name="bus/nearby" options={{
        title: copy.bus.shortcuts.nearby,
        headerRight: () => <TrafficNewsShortcut />,
        headerStyle: { backgroundColor: colors.tintedBackground },
        headerShadowVisible: false,
      }} />
      <Stack.Screen name="bus/nearby/stop" options={{
        title: copy.busStation.title,
        headerStyle: { backgroundColor: colors.tintedBackground },
        headerShadowVisible: false,
      }} />
      <Stack.Screen name="bus/route" options={{
        title: copy.busDetail.title,
        headerStyle: { backgroundColor: colors.tintedBackground },
        headerShadowVisible: false,
      }} />
      <Stack.Screen name="bus/eta" options={{
        title: copy.busEta.title,
        headerStyle: { backgroundColor: colors.tintedBackground },
        headerShadowVisible: false,
      }} />
      <Stack.Screen name="bus/route-map" options={{
        title: copy.busMap.title,
        headerStyle: { backgroundColor: colors.tintedBackground },
        headerShadowVisible: false,
      }} />
      <Stack.Screen name="explore/place/[id]" options={{
        title: copy.explore.placeDetail,
        headerStyle: { backgroundColor: colors.tintedBackground },
        headerShadowVisible: false,
      }} />
    </Stack>
  );
}
