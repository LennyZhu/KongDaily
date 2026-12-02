import { useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { HomeTransitPinAction, useHomeTransitSave } from '@/components/home-transit-save';
import { AppText, Icon } from '@/components/ui';
import { useLanguage } from '@/language';
import { colors, space, touchTarget } from '@/theme';
import { tramFavoriteOptions, tramFavoriteTarget, type TramFavorite } from '@/tram-favorite-identity';
import { loadTramFavorites, setTramFavorite, useTramFavorites } from '@/tram-favorites';
import type { TramStop } from '@/tram-static';

type FavoriteState = ReturnType<typeof useTramFavorites>;

function FavoriteAction({ favorite, stop, state, labelBinding, leading, trailing }: {
  favorite: TramFavorite; stop: TramStop; state: FavoriteState; labelBinding?: boolean;
  leading?: ReactNode; trailing?: ReactNode;
}) {
  const { copy, locale } = useLanguage();
  const { items, status } = state;
  const saved = items.some(({ id }) => id === favorite.id);
  const home = useHomeTransitSave(favorite, saved);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const bound = labelBinding && tramFavoriteTarget(favorite);
  const binding = bound ? `${bound.locCode} · ${bound.direction === 'eastbound' ? copy.tram.eastbound : copy.tram.westbound}` : undefined;
  const text = status === 'error' ? copy.bus.retry : saved ? copy.railwayFavorites.saved : copy.railwayFavorites.save;
  const operation = saved && status !== 'error' ? copy.busFavorites.remove : text;
  const disabled = busy || home.busy || status === 'loading';

  async function press() {
    if (pending.current || disabled) return;
    if (home.enabled && !saved && status === 'ready') { await home.save(); return; }
    pending.current = true;
    setBusy(true);
    setFailed(false);
    try {
      if (status === 'error') await loadTramFavorites();
      else setFailed(await setTramFavorite(favorite, !saved) === 'failed');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <View>
    <View style={styles.actionRow}>
      {leading}
      <Pressable accessibilityRole="button"
        accessibilityLabel={[operation, stop.localizedStopNames[locale], binding].filter(Boolean).join(' · ')}
        accessibilityState={{ selected: saved, busy: busy || home.busy, disabled }}
        onPress={() => void press()} disabled={disabled}
        style={({ pressed }) => [styles.action, !!leading && styles.trailingAction, pressed && styles.pressed]}>
        <Icon name={saved ? 'bookmark.fill' : 'bookmark'} size={16} color={colors.primary} />
        <AppText variant="detail" tone="primary" style={styles.text}>{binding ? `${text} · ${binding}` : text}</AppText>
      </Pressable>
      {trailing}
    </View>
    <HomeTransitPinAction action={home} saved={saved} disabled={disabled} />
    {(failed || status === 'error') && <AppText variant="caption" tone="error" accessibilityRole="alert">
      {status === 'error' ? copy.railwayFavorites.read : copy.railwayFavorites.write}
    </AppText>}
  </View>;
}

export function TramFavoriteAction({ favorite, stop, leading }: { favorite: TramFavorite; stop: TramStop; leading: ReactNode }) {
  return <FavoriteAction key={favorite.id} favorite={favorite} stop={stop} state={useTramFavorites()} leading={leading} />;
}

export function TramStopFavoriteActions({ stop, mapAction }: { stop: TramStop; mapAction: ReactNode }) {
  const state = useTramFavorites();
  const options = tramFavoriteOptions(stop.stopId);
  const prior = state.items.filter(item => item.stopId === stop.stopId && !options.some(({ id }) => item.id === id));
  const favorites = [...options, ...prior];
  if (!favorites.length) return <View style={styles.actionRow}>{mapAction}</View>;
  return <>{favorites.map((favorite, index) => <FavoriteAction key={favorite.id} favorite={favorite}
    stop={stop} state={state} labelBinding={options.length > 1} trailing={index === 0 ? mapAction : undefined} />)}</>;
}

const styles = StyleSheet.create({
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.sm },
  action: { maxWidth: '100%', minHeight: touchTarget, minWidth: touchTarget, alignSelf: 'flex-start', flexDirection: 'row',
    alignItems: 'center', gap: space.xs, paddingHorizontal: space.xs },
  trailingAction: { marginStart: 'auto' },
  text: { flexShrink: 1 },
  pressed: { opacity: 0.65 },
});
