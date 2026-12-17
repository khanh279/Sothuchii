import { useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { MoneyTextInput } from '@/components/money-input';
import { StepCard } from '@/components/payment-panel';
import { SheetFrame, SheetHeader, useSheetClose } from '@/components/sheet-frame';
import { SvgIcon } from '@/components/svg-icon';
import { AppFonts } from '@/constants/fonts';
import { PayInputError } from '@/data/payRepository';
import { transferBillDebtSynced } from '@/data/payService';
import type { DebtTransferOption } from '@/domain/billDebtTransfer';
import { roundVnd } from '@/domain/money';
import { spokenName } from '@/domain/transferBills';
import { describeDebtError } from '@/features/debts/hooks';
import { useColors } from '@/hooks/use-colors';
import { formatVnd } from '@/utils/format';

interface Props {
  /** Các bill đang xem (một bill hoặc bill gộp): phạm vi tính và ghi. */
  billIds: readonly string[];
  options: readonly DebtTransferOption[];
  onClose: () => void;
  /** Ghi xong (hoặc lỗi không phải do số tiền): báo câu thông báo rồi làm mới dữ liệu. */
  onDone: (message: string) => Promise<void> | void;
}

/** Câu mô tả một cách chuyển: "Chuyển nợ B → A" (khoản B nợ chuyển sang A; "tôi" khi là chủ máy). */
const describe = (option: DebtTransferOption): string => `Chuyển nợ ${spokenName(option.via)} → ${spokenName(option.debtor)}`;

/**
 * "Chuyển nợ bill" của một bill / bill gộp (KHÔNG phải thanh toán): tờ đáy liệt kê các cách chuyển "B → A" từ hai khoản nối nhau (A nợ B, B nợ C) trong các bill đó (xem `debtTransferOptions`).
 * Chọn một dòng thì tờ đó trượt xuống và thẻ giữa màn hình hiện số tiền chuyển (mặc định tối đa, sửa được nhưng không vượt); Xác nhận thì ghi bằng `transferBillDebtSynced`.
 */
export function DebtTransferSheet({ billIds, options, onClose, onDone }: Props) {
  const [picked, setPicked] = useState<DebtTransferOption | null>(null);
  /** Đang chuyển từ tờ chọn sang bước nhập số: tờ chọn đóng xong thì KHÔNG đóng cả luồng. */
  const switching = useRef(false);
  const colors = useColors();
  if (picked) return <TransferStep billIds={billIds} option={picked} onClose={onClose} onDone={onDone} />;
  return (
    <SheetFrame
      onClose={() => {
        if (!switching.current) onClose();
      }}
    >
      <SheetHeader title="Chuyển nợ bill" />
      {options.length === 0 && (
        <AppText color={colors.muted} style={styles.empty}>
          Chưa có hai khoản nối nhau để chuyển nợ.
        </AppText>
      )}
      <Choices
        options={options}
        onPick={(option, hide) => {
          switching.current = true;
          hide(() => {
            switching.current = false;
            setPicked(option);
          }, true);
        }}
      />
    </SheetFrame>
  );
}

function Choices({ options, onPick }: { options: readonly DebtTransferOption[]; onPick: (option: DebtTransferOption, hide: ReturnType<typeof useSheetClose>) => void }) {
  const colors = useColors();
  const hide = useSheetClose();
  return (
    <View style={styles.choices}>
      {options.map((option, index) => (
        <Pressable
          key={`${option.debtor}>${option.via}>${option.creditor}`}
          accessibilityRole="button"
          accessibilityLabel={`${describe(option)} ${formatVnd(option.max)}`}
          onPress={() => onPick(option, hide)}
          style={({ pressed }) => [styles.choice, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line }, { opacity: pressed ? 0.7 : 1 }]}
        >
          <View style={styles.flex}>
            <AppText weight="semibold" style={styles.name} numberOfLines={1}>
              {describe(option)}
            </AppText>
            <AppText color={colors.muted} style={styles.sub} numberOfLines={1}>
              {`${option.debtor} nợ ${spokenName(option.via)} ${formatVnd(option.debtorOwes)} · ${spokenName(option.via)} nợ ${spokenName(option.creditor)} ${formatVnd(option.viaOwes)}`}
            </AppText>
          </View>
          <AppText weight="bold" color={colors.primary} style={styles.amount}>
            {formatVnd(option.max)}
          </AppText>
          <SvgIcon name="chevronRight" size={16} color={colors.muted} strokeWidth={2} />
        </Pressable>
      ))}
    </View>
  );
}

function TransferStep({ billIds, option, onClose, onDone }: { billIds: readonly string[]; option: DebtTransferOption; onClose: () => void; onDone: Props['onDone'] }) {
  const colors = useColors();
  const [amount, setAmount] = useState(option.max);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  async function confirm() {
    if (busy) return;
    if (!(amount > 0)) return setProblem('Nhập số tiền lớn hơn 0.');
    if (roundVnd(amount) > option.max) return setProblem(`Số tiền vượt quá số có thể chuyển (${formatVnd(option.max)}).`);
    Keyboard.dismiss();
    setBusy(true);
    try {
      const result = await transferBillDebtSynced(option.debtor, option.via, option.creditor, billIds, amount);
      onClose();
      await onDone(result.value.message);
    } catch (e) {
      if (e instanceof PayInputError) setProblem(e.message);
      else {
        onClose();
        await onDone(describeDebtError(e));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <SheetFrame placement="center" onClose={onClose}>
      <StepCard title="Chuyển nợ bill" message={describe(option)} problem={problem} busy={busy} onConfirm={() => void confirm()}>
        <View style={styles.inputWrap}>
          <MoneyTextInput
            value={amount}
            onChangeValue={(next) => {
              setAmount(next);
              if (problem) setProblem('');
            }}
            placeholder={formatVnd(option.max)}
            placeholderTextColor={colors.muted}
            accessibilityLabel="Số tiền chuyển nợ"
            style={[styles.input, { backgroundColor: colors.bg, borderColor: problem ? colors.danger : colors.line, color: colors.ink, fontFamily: AppFonts.bold }]}
          />
          <AppText color={colors.muted} style={styles.suffix} pointerEvents="none">
            ₫
          </AppText>
        </View>
        <AppText color={colors.muted} style={styles.note}>
          {`Tối đa ${formatVnd(option.max)}`}
        </AppText>
      </StepCard>
    </SheetFrame>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  choices: { paddingTop: 6 },
  empty: { fontSize: 14, lineHeight: 20, paddingVertical: 10 },
  choice: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { fontSize: 15.5, lineHeight: 21 },
  sub: { fontSize: 12.5, lineHeight: 17 },
  amount: { fontSize: 15.5, lineHeight: 21 },
  inputWrap: { justifyContent: 'center', alignSelf: 'stretch', marginTop: 4 },
  input: { minHeight: 50, borderWidth: 1.5, borderRadius: 14, paddingLeft: 12, paddingRight: 36, fontSize: 22 },
  suffix: { position: 'absolute', right: 14, fontSize: 15 },
  note: { fontSize: 12.5, lineHeight: 17, marginTop: 4 },
});
