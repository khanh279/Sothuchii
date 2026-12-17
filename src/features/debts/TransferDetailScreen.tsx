import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { DetailField, DetailHero, DetailNotice } from '@/components/detail-parts';
import { Panel, ScreenTitle } from '@/components/design';
import { useToast } from '@/components/toast';
import { deletePaySynced } from '@/data/payService';
import { spokenName, transferPhrase, transferRecord } from '@/domain/transferBills';
import { describeDebtError, useDebtData } from '@/features/debts/hooks';
import { useColors } from '@/hooks/use-colors';
import { formatVnDate } from '@/utils/date';
import { formatVnd } from '@/utils/format';
import { router } from '@/utils/safe-router';

/**
 * Chi tiết MỘT lần chuyển nợ bill (tham số route `id` = mã nhóm): khoản nào được chuyển sang ai, hai khoản nợ gốc đã được cấn trừ, bill gốc và ngày, kèm nút Hoàn tác (bấm hai lần).
 * Chỉ xem; hoàn tác xoá cả nhóm bản ghi nên các khoản nợ trở về như trước khi chuyển.
 */
export default function TransferDetailScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { bills, pays, loaded, error } = useDebtData();
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const record = useMemo(() => (id ? transferRecord(pays, id) : null), [pays, id]);

  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 3500);
    return () => clearTimeout(timer);
  }, [armed]);

  async function undo() {
    if (!record || busy) return;
    if (!armed) return setArmed(true);
    setBusy(true);
    try {
      await deletePaySynced([record.payId]);
      toast.show('Đã hoàn tác chuyển nợ');
      router.back();
    } catch (e) {
      toast.show(describeDebtError(e));
      setBusy(false);
    }
  }

  let body;
  if (error) body = <DetailNotice text={error} tone="error" />;
  else if (!loaded) body = <ActivityIndicator style={styles.loading} color={colors.primary} />;
  else if (!record) body = <DetailNotice text="Không tìm thấy lần chuyển nợ này. Có thể nó đã được hoàn tác." tone="error" />;
  else {
    const titleOf = (billId: string) => bills.find((bill) => bill.id === billId)?.title || 'Không tên';
    const sources = [...new Set([...record.viaBills, ...record.debtorBills])].map(titleOf).join(', ');
    const rows: { label: string; value: string }[] = [
      { label: 'Khoản chuyển', value: `${spokenName(record.via)} nợ ${spokenName(record.creditor)}` },
      { label: 'Chuyển sang', value: `${spokenName(record.debtor)} nợ ${spokenName(record.creditor)}` },
      { label: 'Cấn trừ', value: `${spokenName(record.debtor)} nợ ${spokenName(record.via)}` },
      { label: 'Ngày', value: formatVnDate(record.date) },
    ];
    if (sources) rows.push({ label: 'Bill gốc', value: sources });
    body = (
      <ScrollView overScrollMode="never" contentContainerStyle={[styles.content, { paddingBottom: 24 + insets.bottom }]}>
        <DetailHero amount={formatVnd(record.amount)} />
        <Panel>
          {rows.map((item, index) => (
            <DetailField key={item.label} label={item.label} value={item.value} last={index === rows.length - 1} />
          ))}
        </Panel>
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void undo()}
          style={[styles.undo, { backgroundColor: armed ? colors.danger : colors.surface, borderColor: colors.danger }]}
        >
          <AppText weight="semibold" color={armed ? '#FFFFFF' : colors.danger} style={styles.undoText}>
            {armed ? 'Chắc chắn?' : 'Hoàn tác chuyển nợ'}
          </AppText>
        </Pressable>
      </ScrollView>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.bg }]}>
      <Stack.Screen options={{ title: 'Chuyển nợ bill', headerShown: false }} />
      <ScreenTitle title={record ? transferPhrase(record.debtor, record.via, record.creditor) : 'Chuyển nợ bill'} topInset={insets.top} />
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 4, gap: 12 },
  loading: { marginTop: 48 },
  undo: { minHeight: 48, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  undoText: { fontSize: 15 },
});
