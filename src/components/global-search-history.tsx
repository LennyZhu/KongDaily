import { useState } from 'react';
import { AccessibilityInfo, Alert, Pressable, StyleSheet, View } from 'react-native';

import { AppText, Icon } from '@/components/ui';
import type { Messages } from '@/i18n';
import { searchHistoryPreviewLimit, type SearchHistoryEntry } from '@/search-history';
import { colors, radius, space, touchTarget } from '@/theme';

export function GlobalSearchHistory({ items, labels, cancel, onSearch, onRemove, onClear }: {
  items: readonly SearchHistoryEntry[]; labels: Messages['search']['history']; cancel: string;
  onSearch: (entry: SearchHistoryEntry) => void;
  onRemove: (key: string) => Promise<boolean>; onClear: () => Promise<boolean>;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!items.length) return null;
  const visible = expanded ? items : items.slice(0, searchHistoryPreviewLimit);
  const canExpand = items.length > searchHistoryPreviewLimit;
  const last = canExpand ? visible.at(-1) : undefined;
  function complete(action: Promise<boolean>, message: string) {
    void action.then((saved) => {
      if (saved) AccessibilityInfo.announceForAccessibility(message);
      else Alert.alert(labels.unavailable);
    });
  }
  function remove(entry: SearchHistoryEntry) {
    Alert.alert(labels.remove, entry.query, [
      { text: cancel, style: 'cancel' },
      { text: labels.remove, style: 'destructive', onPress: () => complete(onRemove(entry.key), labels.removed) },
    ]);
  }
  function tag(entry: SearchHistoryEntry, atEnd = false) {
    return <Pressable key={entry.key} accessibilityRole="button"
      accessibilityLabel={entry.query} accessibilityHint={labels.hint}
      accessibilityActions={[{ name: 'remove', label: labels.remove }]}
      onAccessibilityAction={({ nativeEvent }) => { if (nativeEvent.actionName === 'remove') remove(entry); }}
      onPress={() => onSearch(entry)} onLongPress={() => remove(entry)}
      style={({ pressed }) => [styles.tag, atEnd && styles.lastTag, pressed && styles.pressed]}>
      <AppText variant="detail" numberOfLines={1} ellipsizeMode="tail" style={styles.keyword}>{entry.query}</AppText>
    </Pressable>;
  }
  return <View style={styles.section}>
    <View style={styles.heading}>
      <AppText variant="homeHeading" accessibilityRole="header" style={styles.title}>{labels.title}</AppText>
      <Pressable accessibilityRole="button" accessibilityLabel={labels.clear}
        onPress={() => Alert.alert(labels.clearConfirm, undefined, [
          { text: cancel, style: 'cancel' },
          { text: labels.clearAll, style: 'destructive', onPress: () => complete(onClear(), labels.cleared) },
        ])} style={({ pressed }) => [styles.control, pressed && styles.pressed]}>
        <Icon name="trash" size={19} />
      </Pressable>
    </View>
    <View style={styles.tags}>
      {(canExpand ? visible.slice(0, -1) : visible).map((entry) => tag(entry))}
      {last && <View key="history-tail" style={styles.tail}>
        {tag(last, true)}
        <Pressable accessibilityRole="button"
          accessibilityLabel={expanded ? labels.showLess : labels.showMore} accessibilityState={{ expanded }}
          onPress={() => setExpanded((value) => !value)} style={({ pressed }) => [styles.expand, pressed && styles.pressed]}>
          <Icon name={expanded ? 'chevron.up' : 'chevron.down'} size={16} />
        </Pressable>
      </View>}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  section: { marginBottom: space.md },
  heading: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.xs },
  title: { flex: 1, minWidth: 0 },
  control: { minWidth: touchTarget, minHeight: touchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radius.control },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tag: { minWidth: touchTarget, minHeight: touchTarget, maxWidth: '100%', paddingHorizontal: space.md,
    paddingVertical: space.sm, justifyContent: 'center', borderRadius: radius.pill, backgroundColor: colors.pressed },
  // Keep the final keyword and toggle on the same flex line. This unit wraps as a whole,
  // then grows into the remaining row width to place the toggle at the trailing edge.
  tail: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm,
    minWidth: touchTarget * 2 + space.sm, maxWidth: '100%', flexGrow: 1, flexShrink: 0 },
  lastTag: { flexShrink: 1 },
  keyword: { flexShrink: 1 },
  expand: { width: touchTarget, height: touchTarget, flexShrink: 0, alignItems: 'center', justifyContent: 'center',
    borderRadius: radius.pill, backgroundColor: colors.pressed },
  pressed: { backgroundColor: colors.tint },
});
