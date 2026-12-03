import { useNavigation } from 'expo-router';
import { useMemo, useRef, type PropsWithChildren } from 'react';
import { Keyboard, View, type StyleProp, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

type TabState = {
  type?: string;
  index: number;
  routeNames: readonly string[];
  routes: readonly { key: string; name: string; params?: object }[];
};
type TabNavigation = {
  getState(): TabState | undefined;
  isFocused(): boolean;
  navigate(name: string, params?: object): void;
};

function isRootTabState(state: TabState | undefined): state is TabState {
  if (!state) return false;
  if (state.type === 'tab') return true;
  // SDK 58 seeds state before the first action stamps its navigator type.
  return state.type === undefined && state.routeNames.length === 4
    && ['index', 'nearby', 'explore', 'saved'].every((name) => state.routeNames.includes(name));
}

export function useTabSwipe(navigation: TabNavigation, enabled = true, reserveEdges = true) {
  const startKey = useRef<string | undefined>(undefined);

  return useMemo(() => {
    const pan = Gesture.Pan()
      .enabled(enabled)
      .runOnJS(true)
      .maxPointers(1)
      .activeOffsetX([-20, 20])
      .failOffsetY([-12, 12])
      .onBegin(() => {
        const state = navigation.getState();
        startKey.current = isRootTabState(state) && navigation.isFocused() && !Keyboard.isVisible()
          ? state.routes[state.index]?.key : undefined;
      })
      .onEnd(({ translationX, translationY }, success) => {
        const key = startKey.current;
        startKey.current = undefined;
        if (!success || !key || !navigation.isFocused() || Keyboard.isVisible()) return;
        if (Math.abs(translationX) < 64 || Math.abs(translationX) < Math.abs(translationY) * 1.6) return;

        const state = navigation.getState();
        if (!isRootTabState(state) || state.routes[state.index]?.key !== key) return;
        // SDK 58 only creates lazy routes on first visit; routes is not the tab order.
        const currentName = state.routes[state.index]?.name;
        const index = currentName === undefined ? -1 : state.routeNames.indexOf(currentName);
        if (index < 0) return;
        const nextName = state.routeNames[index + (translationX < 0 ? 1 : -1)];
        if (nextName) navigation.navigate(nextName, state.routes.find((route) => route.name === nextName)?.params);
      });

    // Leave the outer edges available to the native navigation gesture.
    return reserveEdges ? pan.hitSlop({ left: -24, right: -24 }) : pan;
  }, [enabled, navigation, reserveEdges]);
}

export function TabSwipeRegion({ children, enabled, style }: PropsWithChildren<{
  enabled?: boolean;
  style?: StyleProp<ViewStyle>;
}>) {
  const navigation = useNavigation<TabNavigation>();
  const gesture = useTabSwipe(navigation, enabled);
  return <GestureDetector gesture={gesture}>
    <View collapsable={false} style={style}>{children}</View>
  </GestureDetector>;
}
