import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { PayActionBar } from '@/components/pay-action-bar';
import { PaymentPanel } from '@/components/payment-panel';
import { PaymentSheet } from '@/components/payment-sheet';
import { SheetFrame, SheetHeader, useSheetClose } from '@/components/sheet-frame';
import { SvgIcon } from '@/components/svg-icon';
import { useToast } from '@/components/toast';
import { recordMergedPaymentSynced, recordPickedPartsSynced } from '@/data/payService';
import { debtTransferOptions, type DebtTransferOption } from '@/domain/billDebtTransfer';
import { buildBillPairItems, type BillPair } from '@/domain/billPairs';
import { billPayItems } from '@/features/bills/BillItemsList';
import { withTransferBills } from '@/domain/transferBills';
import type { Bill } from '@/types/bill';
import type { Pay } from '@/types/pay';
import { DebtTransferSheet, describeTransfer } from '@/features/bills/DebtTransferSheet';
import { TransferAmountText } from '@/features/bills/TransferAmountText';
import { TransferNames } from '@/features/bills/TransferNames';
import { describeDebtError } from '@/features/debts/hooks';
import { useColors } from '@/hooks/use-colors';
import { formatVnd } from '@/utils/format';
import { AppText } from '@/components/app-text';

interface Props {
  /** Các bill làm phạm vi thanh toán (một bill ở chi tiết bill, nhiều bill ở bill gộp). */
  billIds: readonly string[];
  /** Dữ liệu để liệt kê các khoản tích chọn khi "Thanh toán một phần". */
  bills: readonly Bill[];
  pays: readonly Pay[];
  /** Các cặp còn phải thanh toán trong phạm vi đó (`buildBillPairsFor`). */
  pairs: readonly BillPair[];
  /** Dòng phạm vi dưới số tiền ở bảng thanh toán (ví dụ "Gộp 3 bill"); bỏ trống = không hiện. */
  scope?: string;
  /** Hiện nút Thanh toán (đã tải xong, không lỗi, còn khoản phải trả). */
  visible: boolean;
  /** Đọc lại dữ liệu sau khi ghi. */
  reload: () => Promise<void> | void;
}

/**
 * Luồng thanh toán dùng chung cho chi tiết bill và bill gộp: nút Thanh toán cố định ở đáy trang; luôn mở bảng "Chọn khoản thanh toán" trước (kể cả chỉ còn một khoản),
 * chọn một khoản thì mở bảng thanh toán (toàn bộ / một phần). Ghi bằng `recordMergedPaymentSynced`: khoản trả CHỈ trừ vào các khoản của đúng cặp trong `billIds`, bill cũ trước, bill mới sau; số còn phải trả tính lại ngay lúc ghi nên không ghi quá.
 */
export function BillPayFlow({ billIds, bills, pays, pairs, scope, visible, reload }: Props) {
  const toast = useToast();
  const [chooseOpen, setChooseOpen] = useState(false);
  const [payKey, setPayKey] = useState<string | null>(null);
  const payPair = pairs.find((pair) => pair.key === payKey) ?? null;
  // Chuyển nợ bill: hai khoản nối nhau (A trả B, B trả C) trong các bill này được đổi thành A trả thẳng C (chỉ sổ bill).
  const transferOptions = useMemo(() => debtTransferOptions(pairs), [pairs]);
  const [transferOpen, setTransferOpen] = useState(false);

  return (
    <>
      <PayActionBar visible={visible} bottom={16} onPress={() => setChooseOpen(true)} />
      {chooseOpen && (
        <SheetFrame onClose={() => setChooseOpen(false)}>
          <SheetHeader title="Chọn khoản thanh toán" />
          <PairChoices pairs={pairs} transfers={transferOptions} onPick={setPayKey} onTransfer={() => setTransferOpen(true)} />
        </SheetFrame>
      )}
      {payPair && (
        <PaymentSheet heading={`${payPair.from} trả ${payPair.to}`} amountText={formatVnd(payPair.remaining)} scope={scope} onClose={() => setPayKey(null)}>
          <PaymentPanel
            remaining={payPair.remaining}
            payer={payPair.from}
            receiver={payPair.to}
            items={billPayItems(buildBillPairItems(bills, pays, payPair))}
            onPayParts={async (parts) => {
              const result = await recordPickedPartsSynced({ bill: { from: payPair.from, to: payPair.to, parts } });
              if (result.value.message) toast.show(result.value.message);
              await reload();
            }}
            onPay={async (amount) => {
              const result = await recordMergedPaymentSynced(payPair.from, payPair.to, billIds, amount);
              if (result.value.message) toast.show(result.value.message);
              await reload();
            }}
            onDone={() => setPayKey(null)}
            onFailure={(e) => toast.show(describeDebtError(e))}
          />
        </PaymentSheet>
      )}
      {transferOpen && (
        <DebtTransferSheet
          billIds={billIds}
          options={transferOptions}
          bills={withTransferBills(bills, pays)}
          onClose={() => setTransferOpen(false)}
          onDone={async (message) => {
            if (message) toast.show(message);
            await reload();
          }}
        />
      )}
    </>
  );
}

/** Danh sách cặp trong tờ nổi: chọn xong tờ trượt xuống rồi mở bảng thanh toán của cặp đó. Cuối danh sách là chuyển nợ: chỉ một cách thì ghi luôn câu "A nợ C thay B", còn lại là mục "Chuyển nợ bill" mở danh sách (hoặc giải thích vì sao chưa chuyển được). */
function PairChoices({ pairs, transfers, onPick, onTransfer }: { pairs: readonly BillPair[]; transfers: readonly DebtTransferOption[]; onPick: (key: string) => void; onTransfer: () => void }) {
  const colors = useColors();
  const hide = useSheetClose();
  const only = transfers.length === 1 ? transfers[0] : null;
  return (
    <View style={styles.choices}>
      {pairs.map((pair, index) => (
        <Pressable
          key={pair.key}
          accessibilityRole="button"
          accessibilityLabel={`${pair.from} trả ${pair.to} ${formatVnd(pair.remaining)}`}
          onPress={() => hide(() => onPick(pair.key))}
          style={({ pressed }) => [styles.choice, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line }, { opacity: pressed ? 0.7 : 1 }]}
        >
          <TransferNames from={pair.from} to={pair.to} style={styles.name} />
          <TransferAmountText from={pair.from} to={pair.to} amount={pair.remaining} style={styles.amount} />
          <SvgIcon name="chevronRight" size={16} color={colors.muted} strokeWidth={2} />
        </Pressable>
      ))}
      {
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={only ? `${describeTransfer(only)} ${formatVnd(only.max)}` : 'Chuyển nợ bill'}
          onPress={() => hide(onTransfer, true)}
          style={({ pressed }) => [styles.choice, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line }, { opacity: pressed ? 0.7 : 1 }]}
        >
          <View style={[styles.transferIcon, { backgroundColor: colors.primarySoft }]}>
            <SvgIcon name="swapCircle" size={18} color={colors.primary} strokeWidth={2} />
          </View>
          {only ? (
            <>
              <View style={styles.flex}>
                <AppText weight="semibold" color={colors.primary} style={styles.name} numberOfLines={2}>
                  {describeTransfer(only)}
                </AppText>
                <AppText color={colors.muted} style={styles.sub}>
                  Chuyển nợ
                </AppText>
              </View>
              <AppText weight="bold" color={colors.primary} style={styles.amount}>
                {formatVnd(only.max)}
              </AppText>
            </>
          ) : (
            <AppText weight="semibold" color={colors.primary} style={[styles.name, styles.flex]}>
              Chuyển nợ bill
            </AppText>
          )}
          <SvgIcon name="chevronRight" size={16} color={colors.muted} strokeWidth={2} />
        </Pressable>
      }
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  choices: { paddingTop: 6 },
  transferIcon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  choice: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { fontSize: 15.5, lineHeight: 21 },
  amount: { fontSize: 15.5, lineHeight: 21 },
  sub: { fontSize: 12.5, lineHeight: 17 },
});
