import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import type { DebtTransferRecord } from '@/domain/billDebtTransfer';
import { PaidStack, useHiddenPaid } from '@/features/debts/PaidStack';
import { useColors } from '@/hooks/use-colors';
import { formatVnDate } from '@/utils/date';

const hiddenKey = (record: DebtTransferRecord) => `transfer:${record.payId}`;

/**
 * Thẻ "Đã chuyển nợ (N)" ở cuối trang nợ: cùng kiểu với thẻ "Đã thanh toán" (thu gọn sẵn, chữ mờ, "Xóa lịch sử" chỉ ẨN khỏi danh sách),
 * mỗi lần chuyển có nút "Hoàn tác" riêng (bấm hai lần).
 */
export function TransferHistoryCard({ transfers, busy, onUndo }: { transfers: readonly DebtTransferRecord[]; busy: boolean; onUndo: (record: DebtTransferRecord) => void }) {
  const colors = useColors();
  const { hidden } = useHiddenPaid();
  const [armed, setArmed] = useState<string | null>(null);
  const shown = transfers.filter((record) => !hidden.has(hiddenKey(record)));
  const count = shown.length;

  return (
    <PaidStack
      count={count}
      keys={shown.map(hiddenKey)}
      hiddenKeys={transfers.map(hiddenKey).filter((key) => hidden.has(key))}
      text={{
        title: `Đã chuyển nợ (${count})`,
        confirmTitle: 'Xóa lịch sử chuyển nợ',
        message: `Ẩn ${count} lần chuyển nợ khỏi danh sách này.`,
        done: `Đã xóa lịch sử ${count} lần chuyển nợ`,
      }}>
      {shown.map((record) => {
        const sure = armed === record.id;
        return (
          <View key={record.id} style={[styles.row, { borderTopColor: colors.line }]}>
            <View style={styles.flex}>
              <AppText color={colors.muted} style={styles.note}>
                {record.note}
              </AppText>
              <AppText color={colors.muted} style={styles.date}>
                {formatVnDate(record.date)}
              </AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => {
                if (!sure) {
                  setArmed(record.id);
                  setTimeout(() => setArmed((current) => (current === record.id ? null : current)), 3500);
                  return;
                }
                setArmed(null);
                onUndo(record);
              }}
              style={[styles.undo, { backgroundColor: sure ? colors.danger : colors.surface, borderColor: colors.danger }]}>
              <AppText weight="semibold" color={sure ? '#FFFFFF' : colors.danger} style={styles.undoText}>
                {sure ? 'Chắc chắn?' : 'Hoàn tác'}
              </AppText>
            </Pressable>
          </View>
        );
      })}
    </PaidStack>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, paddingVertical: 8, borderTopWidth: 1 },
  note: { fontSize: 14, lineHeight: 19 },
  date: { fontSize: 12.5, lineHeight: 17 },
  undo: { minHeight: 34, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  undoText: { fontSize: 14 },
});
