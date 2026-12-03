import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { PropsWithChildren, Ref } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type ColorValue, type ScrollViewProps, type ScrollViewInstance, type StyleProp, type TextProps, type ViewStyle } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, floatingTab, radius, space, touchTarget, typography } from '@/theme';

export type IconName = Extract<SymbolViewProps['name'], string>;

export function Icon({ name, color = colors.primary, size = 22 }: { name: IconName; color?: ColorValue; size?: number }) {
  return <SymbolView name={name} size={size} tintColor={color} weight="medium" accessible={false} />;
}

type AppTextProps = TextProps & {
  variant?: keyof typeof typography;
  tone?: 'text' | 'muted' | 'primary' | 'onPrimary' | 'onPrimaryMuted' | 'error';
};

export function AppText({ variant = 'body', tone = 'text', style, ...props }: AppTextProps) {
  return <Text {...props} style={[typography[variant], { color: colors[tone] }, style]} />;
}

export function Screen({ children, hasHeader = false, contentStyle, topBackgroundColor, scrollRef, refreshControl }: PropsWithChildren<{
  hasHeader?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  topBackgroundColor?: string;
  scrollRef?: Ref<ScrollViewInstance>;
  refreshControl?: ScrollViewProps['refreshControl'];
}>) {
  const { bottom } = useSafeAreaInsets();
  const tabClearance = hasHeader ? 0 : bottom + floatingTab.height + floatingTab.bottomGap + space.lg;

  return (
    <SafeAreaView
      edges={hasHeader ? ['left', 'right', 'bottom'] : ['top', 'left', 'right']}
      style={[styles.screen, topBackgroundColor && { backgroundColor: topBackgroundColor }]}
    >
      <ScrollView
        ref={scrollRef}
        refreshControl={refreshControl}
        style={styles.scroll}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={[styles.screenContent, contentStyle, !hasHeader && { paddingBottom: tabClearance }]}
        automaticallyAdjustsScrollIndicatorInsets={hasHeader}
        scrollIndicatorInsets={hasHeader ? undefined : { bottom: tabClearance }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets={hasHeader}
      >
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

export function PageHeading({ title, description }: { title: string; description?: string }) {
  return (
    <View style={styles.heading}>
      <AppText variant="display" accessibilityRole="header">{title}</AppText>
      {description && <AppText variant="detail" tone="muted">{description}</AppText>}
    </View>
  );
}

export function EmptyState({ icon, title, detail }: { icon: IconName; title: string; detail?: string }) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}><Icon name={icon} /></View>
      <View style={styles.emptyCopy}>
        <AppText variant="title">{title}</AppText>
        {detail && <AppText variant="detail" tone="muted">{detail}</AppText>}
      </View>
    </View>
  );
}

export function Filters<Category extends string>({ options, selected, onSelect, horizontal = false, singleLine = false }: {
  options: ReadonlyArray<readonly [Category, string]>;
  selected: Category;
  onSelect: (category: Category) => void;
  horizontal?: boolean;
  singleLine?: boolean;
}) {
  const buttons = options.map(([key, label]) => {
    const active = selected === key;
    return (
      <Pressable
        key={key}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        accessibilityLabel={singleLine ? label : undefined}
        onPress={() => onSelect(key)}
        style={({ pressed }) => [styles.filter, horizontal ? styles.horizontalFilter : styles.boundedFilter,
          singleLine && styles.compactFilter, active && styles.activeFilter, pressed && styles.pressedFilter]}
      >
        <AppText variant="detail" tone={active ? 'onPrimary' : 'text'} numberOfLines={horizontal || singleLine ? 1 : undefined}
          ellipsizeMode={singleLine ? 'tail' : undefined} style={singleLine && styles.singleLineLabel}>{label}</AppText>
      </Pressable>
    );
  });
  return horizontal
    ? <ScrollView horizontal accessibilityRole="tablist" contentContainerStyle={styles.horizontalFilters}>{buttons}</ScrollView>
    : <View style={styles.filters}>{buttons}</View>;
}

const styles = StyleSheet.create({
  horizontalFilters: { flexDirection: 'row', flexWrap: 'nowrap', gap: space.sm },
  horizontalFilter: { flexShrink: 0, minWidth: touchTarget },
  boundedFilter: { maxWidth: '100%' },
  compactFilter: { minWidth: touchTarget, paddingHorizontal: space.sm },
  singleLineLabel: { maxWidth: '100%' },
  screen: { flex: 1, backgroundColor: colors.background },
  scroll: { backgroundColor: colors.background },
  screenContent: { paddingHorizontal: space.xl, paddingTop: space.lg, paddingBottom: space.section, gap: space.xxl },
  heading: { flexShrink: 1, gap: space.sm },
  empty: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.lg,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.card,
  },
  emptyIcon: {
    width: touchTarget,
    height: touchTarget,
    borderRadius: radius.control,
    backgroundColor: colors.tint,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyCopy: { flex: 1, gap: space.xs },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  filter: {
    minHeight: touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: space.sm,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
  },
  activeFilter: { backgroundColor: colors.primary, borderColor: colors.primary },
  pressedFilter: { opacity: 0.82 },
});
