import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View } from 'react-native';

import { AppText, Filters } from '@/components/ui';
import { useLanguage } from '@/language';
import { railwayDirectionLabel, railwayDirections } from '@/railway-directions';
import { convertSavedRailwayDirection, useRailwayFavorites } from '@/railway-favorite-hooks';
import type { RailwayFavoriteIdentity } from '@/railway-favorites';
import { space, touchTarget } from '@/theme';

export function RailwayDirectionChoice({ service, selected, onSelect }: {
  service: RailwayFavoriteIdentity; selected?: string; onSelect: (direction: string) => void;
}) {
  const { copy, locale } = useLanguage();
  const labels = copy.railwayFavorites;
  const options = railwayDirections(service);
  const { items } = useRailwayFavorites();
  const legacy = items.some((item) => !item.directionId && item.mode === service.mode
    && item.lineId === service.lineId && item.stationId === service.stationId);
  const pending = useRef(false);
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string>();
  return <View style={styles.section}>
    <AppText variant="detail" accessibilityRole="header">{labels.directionChoice}</AppText>
    <Filters options={options.map((option) => [option.id, railwayDirectionLabel(option, locale, copy.mtr.nextTrains.towards)])}
      selected={selected ?? ''} onSelect={(id) => { if (!pending.current) { setResult(undefined); onSelect(id); } }} />
    {!options.length && <AppText variant="detail" tone="muted">{labels.directionUnavailable}</AppText>}
    {!!options.length && !selected && <AppText variant="caption" tone="muted">{labels.chooseDirection}</AppText>}
    {legacy && <>
      <AppText variant="caption" tone="muted">{labels.legacy}</AppText>
      {selected && <Pressable accessibilityRole="button" disabled={busy} accessibilityState={{ disabled: busy, busy }}
        style={styles.convert} onPress={async () => {
          if (pending.current) return;
          pending.current = true;
          setBusy(true);
          const outcome = await convertSavedRailwayDirection({ ...service, directionId: selected });
          pending.current = false;
          if (!active.current) return;
          const message = outcome ? labels.converted : labels.write;
          setResult(message);
          AccessibilityInfo.announceForAccessibility(message);
          setBusy(false);
        }}>
        <AppText variant="detail" tone="primary">{labels.convertLegacy}</AppText>
      </Pressable>}
    </>}
    {result && <AppText variant="caption" accessibilityLiveRegion="polite">{result}</AppText>}
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: space.xs },
  convert: { minHeight: touchTarget, minWidth: touchTarget, justifyContent: 'center', alignSelf: 'flex-start', paddingVertical: space.sm },
});
