import { Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { DetailNotice } from '@/components/detail-parts';
import { EmptyState, Panel, ScreenTitle } from '@/components/design';
import { AppRadius } from '@/constants/palette';
import { debtTimeline, type TimelineRow, type TimelineTarget } from '@/domain/debtTimeline';
import { useDebtData } from '@/features/debts/hooks';
import { useColors } from '@/hooks/use-colors';
import type { Ledger } from '@/types/pay';
import { formatVnDate } from '@/utils/date';
import { formatVnd } from '@/utils/format';
import { router } from '@/utils/safe-router';

const FILTERS: { key: Ledger | 'all'; label: string }[] = [
  { key: 'all', label: 'Tất cả' },
  { key: 'bill', label: 'Nợ bill' },
  { key: 'loan', label: 'Nợ vay' },
];

/** "+30.000 ₫" / "−30.000 ₫" (dương = người kia nợ tôi thêm). */
const signed = (value: number): string => `${value > 0 ? '+' : value < 0 ? '−' : ''}${formatVnd(Math.abs(value))}`;

function open(target: TimelineTarget) {
  if (target.type === 'bill') router.push({ pathname: '/chia-bill/chi-tiet', params: { id: target.id } });
  else if (target.type === 'transfer') router.push({ pathname: '/cong-no/chuyen-no', params: { id: target.id } });
  else router.push({ pathname: '/cong-no/giao-dich', params: { id: target.id } });
}

/**
 * "Diễn biến nợ" với một người (tham số route `name`, mở từ trang Chi tiết nợ): mọi việc làm số nợ thay đổi, MỚI NHẤT trên cùng, mỗi dòng ghi thay đổi và số dư sau đó.
 * Chỉ xem; chạm một dòng mở bill, giao dịch hoặc lần chuyển nợ tương ứng.
 */
export default function DebtTimelineScreen() {
  const { name = '' } = useLocalSearchParams<{ name?: string }>();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { bills, pays, loaded, error } = useDebtData();
  const [filter, setFilter] = useState<Ledger | 'all'>('all');
  const rows = useMemo(() => debtTimeline(bills, pays, name, filter === 'all' ? undefined : filter), [bills, pays, name, filter]);
  const balance = rows.length ? rows[rows.length - 1].balance : 0;
  const toneOf = (value: number) => (value > 0 ? colors.success : value < 0 ? colors.danger : colors.muted);

  // Mới nhất trước, gom theo ngày.
  const days: { date: string; rows: TimelineRow[] }[] = [];
  for (const row of [...rows].reverse()) {
    const last = days[days.length - 1];
    if (last && last.date === row.date) last.rows.push(row);
    else days.push({ date: row.date, rows: [row] });
  }

  let body;
  if (error) body = <DetailNotice text={error} tone="error" />;
  else if (!loaded) body = <ActivityIndicator style={styles.loading} color={colors.primary} />;
  else {
    body = (
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 24 + insets.bottom }]}>
        <View style={[styles.total, { backgroundColor: colors.surface }]}>
          <AppText color={colors.muted} style={styles.sub}>
            {balance > 0 ? `${name} nợ tôi` : balance < 0 ? `Tôi nợ ${name}` : 'Không còn nợ'}
          </AppText>
          <AppText weight="display" color={toneOf(balance)} style={styles.amount}>
            {signed(balance)}
          </AppText>
        </View>
        <View style={styles.filters}>
          {FILTERS.map((item) => {
            const selected = item.key === filter;
            return (
              <Pressable
                key={item.key}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setFilter(item.key)}
                style={[styles.chip, { backgroundColor: selected ? colors.primary : colors.surface, borderColor: selected ? colors.primary : colors.line }]}>
                <AppText weight="semibold" color={selected ? colors.primaryInk : colors.ink} style={styles.sub}>
                  {item.label}
                </AppText>
              </Pressable>
            );
          })}
        </View>
        {days.length === 0 ? (
          <Panel>
            <EmptyState text="Chưa có khoản nợ nào" icon="check" />
          </Panel>
        ) : (
          days.map((day) => (
            <View key={day.date} style={styles.day}>
              <AppText weight="semibold" color={colors.muted} style={styles.sub}>
                {formatVnDate(day.date)}
              </AppText>
              <Panel>
                {day.rows.map((row, index) => (
                  <Pressable
                    key={row.key}
                    accessibilityRole={row.target ? 'button' : undefined}
                    accessibilityLabel={`${row.title} ${signed(row.change)}`}
                    disabled={!row.target}
                    onPress={() => row.target && open(row.target)}
                    style={[styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line }]}>
                    <View style={styles.flex}>
                      <AppText weight="semibold" style={styles.title} numberOfLines={1}>
                        {row.title}
                      </AppText>
                      <AppText color={colors.muted} style={styles.sub} numberOfLines={2}>
                        {[row.ledger === 'loan' ? 'Nợ vay' : row.ledger === 'bill' ? 'Nợ bill' : '', row.sub, row.merged ? formatVnd(row.merged) : ''].filter(Boolean).join(' · ')}
                      </AppText>
                    </View>
                    <View style={styles.right}>
                      <AppText weight="bold" color={toneOf(row.change)} style={styles.title}>
                        {signed(row.change)}
                      </AppText>
                      <AppText color={colors.muted} style={styles.sub}>
                        {`Còn ${signed(row.balance)}`}
                      </AppText>
                    </View>
                  </Pressable>
                ))}
              </Panel>
            </View>
          ))
        )}
      </ScrollView>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.bg }]}>
      <Stack.Screen options={{ title: 'Diễn biến nợ', headerShown: false }} />
      <ScreenTitle title={`Diễn biến nợ ${name}`} topInset={insets.top} />
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  content: { paddingHorizontal: 16, paddingTop: 4, gap: 12 },
  loading: { marginTop: 48 },
  total: { borderRadius: AppRadius.card, padding: 16, gap: 2 },
  amount: { fontSize: 28, lineHeight: 36 },
  filters: { flexDirection: 'row', gap: 8 },
  chip: { borderWidth: 1, borderRadius: AppRadius.pill, paddingHorizontal: 14, paddingVertical: 7 },
  day: { gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  right: { alignItems: 'flex-end', flexShrink: 0 },
  title: { fontSize: 15, lineHeight: 21 },
  sub: { fontSize: 12.5, lineHeight: 17 },
});
