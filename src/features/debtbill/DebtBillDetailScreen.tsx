import { Stack } from 'expo-router';
import { useMemo } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { CardHead, EmptyState, ScreenTitle, TitleAction } from '@/components/design';
import { LockableScrollView } from '@/components/lockable-scroll-view';
import { SelectableCard } from '@/components/selectable-card';
import { SvgIcon } from '@/components/svg-icon';
import { PageLayout } from '@/constants/layout';
import { AppRadius } from '@/constants/palette';
import { buildDebtPeopleSplit, type DebtPersonSplit } from '@/domain/debtOverview';
import { isNearZero } from '@/domain/ledger';
import { useDebtData } from '@/features/debts/hooks';
import { useColors } from '@/hooks/use-colors';
import { formatVnd } from '@/utils/format';
import { router } from '@/utils/safe-router';

/**
 * Trang "Chi tiết nợ & bill" (mở từ nút ở thẻ "Các khoản nợ & bill" của tab Nợ & bill): nợ THEO NGƯỜI, toàn thời gian, trong MỘT thẻ — ba phần "Nợ tôi" (người khác phải trả tôi),
 * "Tôi nợ" (tôi phải trả) và "Bù nhau". Mỗi người một khung hiện đủ nợ vay và nợ bill (không có thẻ lọc); chạm khung mở chi tiết toàn bộ khoản nợ với người ấy.
 * Không có logic tính nợ riêng: dùng `buildDebtPeopleSplit`.
 */
type Book = 'loan' | 'bill';
const BOOK_LABEL: Record<Book, string> = { loan: 'Nợ vay', bill: 'Nợ bill' };

/** Nhóm theo người: tên + tổng nợ (nợ vay + nợ bill) ở đầu, bên dưới từng loại nợ còn khác 0 với số có dấu. Chạm CẢ KHUNG mở chi tiết toàn bộ khoản nợ với người đó (không chạm riêng từng khoản). */
function PersonBlock({ person, onOpen }: { person: DebtPersonSplit; onOpen: (name: string) => void }) {
  const colors = useColors();
  const tint = (value: number) => (value > 0 ? colors.success : colors.danger);
  const signed = (value: number) => `${value > 0 ? '+' : '−'}${formatVnd(Math.abs(value))}`;
  const books = (['loan', 'bill'] as const).filter((book) => !isNearZero(person[book]));
  const detail = books.map((book) => `${BOOK_LABEL[book]} ${signed(person[book])}`).join(', ');
  return (
    <SelectableCard selected={false} onPress={() => onOpen(person.name)} accessibilityLabel={`Chi tiết nợ với ${person.name}, ${detail}`}>
      <View style={styles.blockHead}>
        <AppText weight="semibold" style={[styles.flex, styles.rowName]} numberOfLines={1}>
          {person.name}
        </AppText>
        <AppText weight="bold" color={person.tone === 'mid' ? colors.ink : tint(person.total)} style={styles.amount}>
          {person.tone === 'mid' ? formatVnd(0) : signed(person.total)}
        </AppText>
        <SvgIcon name="chevronRight" size={14} color={colors.muted} strokeWidth={1.5} />
      </View>
      {books.map((book) => (
        <View key={book} style={[styles.subRow, { borderTopColor: colors.line }]}>
          <AppText color={colors.muted} style={[styles.flex, styles.rowNote]} numberOfLines={1}>
            {BOOK_LABEL[book]}
          </AppText>
          <AppText weight="semibold" color={tint(person[book])} style={styles.subAmount}>
            {signed(person[book])}
          </AppText>
        </View>
      ))}
    </SelectableCard>
  );
}

/** Một phần của thẻ: nhóm theo người, chia "Nợ tôi" / "Tôi nợ" / "Bù nhau" theo tổng nợ của từng người. */
function PeopleSection({ title, people, tone, onOpen }: { title: string; people: readonly DebtPersonSplit[]; tone: 'get' | 'owe' | 'mid'; onOpen: (name: string) => void }) {
  const colors = useColors();
  if (people.length === 0) return null;
  const total = people.reduce((sum, person) => sum + Math.abs(person.total), 0);
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <AppText weight="semibold" color={colors.muted} style={styles.sectionTitle}>
          {title}
        </AppText>
        {tone !== 'mid' && (
          <AppText weight="semibold" color={tone === 'get' ? colors.success : colors.danger} style={styles.sectionTotal}>
            {tone === 'get' ? '+' : '−'}
            {formatVnd(total)}
          </AppText>
        )}
      </View>
      {people.map((person) => (
        <PersonBlock key={person.name} person={person} onOpen={onOpen} />
      ))}
    </View>
  );
}

export default function DebtBillDetailScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { bills, pays, loaded, error } = useDebtData();
  // Giữ cả người hai sổ bù nhau về 0 (vẫn có từng khoản để xem).
  const everyone = useMemo(() => buildDebtPeopleSplit(bills, pays, true), [bills, pays]);
  const totalOf = (tone: 'get' | 'owe') =>
    ['loan', 'bill'].reduce(
      (sum, book) =>
        sum +
        everyone.reduce((part, person) => {
          const value = person[book as Book];
          return part + (!isNearZero(value) && Math.sign(value) === (tone === 'get' ? 1 : -1) ? Math.abs(value) : 0);
        }, 0),
      0,
    );

  /** Mở chi tiết toàn bộ khoản nợ với người đó (cả nợ vay và nợ bill). */
  const openPerson = (name: string) => router.push({ pathname: '/cong-no/chi-tiet', params: { name, mode: 'all' } });

  return (
    <View style={[styles.screen, { backgroundColor: colors.bg }]}>
      <Stack.Screen options={{ title: 'Chi tiết nợ & bill', headerShown: false }} />
      <ScreenTitle title="Chi tiết nợ & bill" topInset={insets.top} right={<TitleAction label="Giao dịch" onPress={() => router.push('/cong-no/ghi-nhan')} />} />
      {error ? (
        <View style={[styles.notice, { backgroundColor: colors.dangerSoft }]}>
          <AppText color={colors.danger} style={styles.noticeText}>
            {error}
          </AppText>
        </View>
      ) : !loaded ? (
        <ActivityIndicator style={styles.loading} color={colors.primary} />
      ) : (
        <LockableScrollView contentContainerStyle={[styles.content, { paddingBottom: 24 + insets.bottom }]}>
          <View style={[styles.card, { backgroundColor: colors.surface }]}>
            <View style={styles.head}>
              <CardHead
                title="Tất cả"
                rightTop={`${everyone.length} người`}
                rightBottom={
                  <View style={styles.totals}>
                    <AppText color={colors.success} style={styles.total} numberOfLines={1} adjustsFontSizeToFit>
                      +{formatVnd(totalOf('get'))}
                    </AppText>
                    <AppText color={colors.danger} style={styles.total} numberOfLines={1} adjustsFontSizeToFit>
                      −{formatVnd(totalOf('owe'))}
                    </AppText>
                  </View>
                }
              />
            </View>
            {everyone.length === 0 ? (
              <EmptyState text="Không có khoản nợ nào" icon="check" />
            ) : (
              <View style={styles.body}>
                <PeopleSection title="Nợ tôi" tone="get" people={everyone.filter((person) => person.tone === 'get')} onOpen={openPerson} />
                <PeopleSection title="Tôi nợ" tone="owe" people={everyone.filter((person) => person.tone === 'owe')} onOpen={openPerson} />
                <PeopleSection title="Bù nhau" tone="mid" people={everyone.filter((person) => person.tone === 'mid')} onOpen={openPerson} />
              </View>
            )}
          </View>
        </LockableScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: PageLayout.paddingX, paddingTop: PageLayout.contentTop, gap: PageLayout.gap },
  loading: { marginTop: 48 },
  notice: { marginHorizontal: PageLayout.paddingX, padding: 16, borderRadius: 16 },
  noticeText: { fontSize: 15 },
  card: { borderRadius: AppRadius.card, overflow: 'hidden' },
  head: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 10 },
  totals: { alignItems: 'flex-end' },
  total: { fontSize: 11, lineHeight: 15, textAlign: 'right' },
  body: { paddingHorizontal: 12, paddingBottom: 12, gap: 12 },
  section: { gap: 6 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 2 },
  sectionTitle: { fontSize: 13, lineHeight: 18 },
  sectionTotal: { fontSize: 13, lineHeight: 18 },
  blockHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 8 },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth },
  subAmount: { fontSize: 15, lineHeight: 21 },
  flex: { flex: 1, minWidth: 0 },
  rowName: { fontSize: 15.5, lineHeight: 23 },
  rowNote: { fontSize: 12.5, lineHeight: 17 },
  amount: { fontSize: 17, lineHeight: 23 },
});
