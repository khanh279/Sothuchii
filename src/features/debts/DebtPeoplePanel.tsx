import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { PaymentPanel, type PayChoice } from '@/components/payment-panel';
import type { ReceiveQr } from '@/components/receive-qr-sheet';
import { AppRadius } from '@/constants/palette';
import { recordDebtPaymentSynced, recordPickedPartsSynced } from '@/data/payService';
import { BILL_OWNER_NAME } from '@/domain/bills';
import type { PayPart } from '@/domain/pickedPayment';
import { usePersonDebtLists } from '@/features/debts/DebtBreakdown';
import { billPayItems } from '@/features/bills/BillItemsList';
import { loanPayItems } from '@/features/debts/payItems';
import { buildDebtDetail } from '@/domain/debtDetail';
import { buildDebtOverview } from '@/domain/debtOverview';
import type { DebtPayOption } from '@/domain/debtPay';
import { describeDebtError } from '@/features/debts/hooks';
import { useColors } from '@/hooks/use-colors';
import type { Bill } from '@/types/bill';
import type { Period } from '@/types/expense';
import type { Pay } from '@/types/pay';
import { roundVnd } from '@/domain/money';
import { formatVnd } from '@/utils/format';
import { DEBT_ZERO } from '@/domain/ledger';

interface DataProps {
  bills: readonly Bill[];
  pays: readonly Pay[];
  period: Period;
}

/**
 * Hai ô "Tôi nợ" (tổng tôi phải trả) và "Nợ tôi" (tổng người khác phải trả tôi), tính bằng đúng `buildDebtOverview` (tổng ròng từng người, toàn thời gian). Không bù trừ hai nhóm thành một số.
 * Không bọc thẻ: nơi dùng (thẻ Tổng quan của trang Nợ & bill) tự đặt khung.
 */
export function DebtTotalTiles({ bills, pays }: { bills: readonly Bill[]; pays: readonly Pay[] }) {
  const colors = useColors();
  const overview = useMemo(() => buildDebtOverview(bills, pays, { mode: 'all' }), [bills, pays]);
  return (
    <View style={styles.totals}>
      <View style={[styles.total, { backgroundColor: colors.bg, borderColor: colors.line }]} accessible accessibilityLabel={`Tôi nợ ${formatVnd(overview.owe)}`}>
        <AppText weight="medium" color={colors.muted} style={styles.label}>
          Tôi nợ
        </AppText>
        <AppText weight="display" color={overview.owe >= DEBT_ZERO ? colors.danger : colors.ink} style={styles.value} numberOfLines={1} adjustsFontSizeToFit>
          {formatVnd(overview.owe)}
        </AppText>
      </View>
      <View style={[styles.total, { backgroundColor: colors.bg, borderColor: colors.line }]} accessible accessibilityLabel={`Nợ tôi ${formatVnd(overview.get)}`}>
        <AppText weight="medium" color={colors.muted} style={styles.label}>
          Nợ tôi
        </AppText>
        <AppText weight="display" color={overview.get >= DEBT_ZERO ? colors.success : colors.ink} style={styles.value} numberOfLines={1} adjustsFontSizeToFit>
          {formatVnd(overview.get)}
        </AppText>
      </View>
    </View>
  );
}interface PanelProps extends DataProps {
  name: string;
  onDone: () => void;
  onPaid: (message: string) => Promise<void> | void;
  onFailure: (message: string) => void;
  /** Có thì tờ thanh toán có thêm nút "Chọn các khoản thanh toán" (trang vào chế độ tích chọn). */
  onSelectItems?: () => void;
  /** "Thanh toán một phần": trang vào chế độ tích chọn rồi mới nhập số. */
  onPickPartial?: () => void;
  /** Người kia trả tiền cho mình: thẻ xác nhận có nút "Mã QR nhận tiền". */
  receiveQr?: ReceiveQr;
}

/**
 * Tóm tắt thanh toán công nợ với một người (dùng cho tờ nổi và bảng thanh toán): người trả → người nhận, TỔNG còn phải thanh toán (cả nợ vay và nợ bill, nghìn đồng)
 * và `receiving` = người kia nợ tôi (tôi nhận tiền). `null` khi chưa thanh toán được (hai sổ trái dấu: phải gộp nợ trước).
 */
export function debtPaySummary(detail: ReturnType<typeof buildDebtDetail>, name: string): { payer: string; receiver: string; total: number; receiving: boolean } | null {
  if (!detail.canPay) return null;
  const receiving = detail.payActions[0].balance > 0; // hai sổ cùng dấu: dương = họ nợ tôi
  return {
    payer: receiving ? name : BILL_OWNER_NAME,
    receiver: receiving ? BILL_OWNER_NAME : name,
    total: roundVnd(detail.payActions.reduce((sum, action) => sum + Math.abs(action.balance), 0)),
    receiving,
  };
}

/**
 * Bảng thanh toán công nợ với MỘT người (trong tờ nổi của trang Thanh toán công nợ): dùng lại `PaymentPanel` với HAI nút — Thanh toán toàn bộ (trả hết nợ bill và nợ vay
 * còn lại) và Thanh toán một phần (trả nợ bill trước, rồi nợ vay; phần dư ghi thành nợ vay mới). Ghi bằng `recordDebtPaymentSynced` → `planDebtPayment`
 * (quy tắc phân bổ và xử lý tiền dư giữ nguyên; hai sổ trái dấu thì không có Thanh toán, phải gộp nợ trước).
 */
export function DebtPaymentPanel({ name, bills, pays, period, onSelectItems, onPickPartial, receiveQr, onDone, onPaid, onFailure }: PanelProps) {
  const detail = useMemo(() => buildDebtDetail(bills, pays, name, period), [bills, pays, name, period]);
  const summary = debtPaySummary(detail, name);
  const lists = usePersonDebtLists(bills, pays, name);
  if (!summary) return null;
  // Khoản để phân bổ khi trả một phần: nợ bill và nợ vay CÙNG chiều với số đang thanh toán. Khoá có tiền tố để tách lại khi ghi.
  const billItems = lists.pair && (lists.pair.to === BILL_OWNER_NAME) === summary.receiving ? billPayItems(lists.billItems) : [];
  const loanViews = detail.loan > 0 === summary.receiving ? lists.loanList : [];
  const items = [...billItems.map((item) => ({ ...item, key: `bill:${item.key}` })), ...loanPayItems(loanViews).map((item) => ({ ...item, key: `loan:${item.key}` }))];
  const only = (parts: readonly PayPart[], prefix: string): PayPart[] => parts.filter((part) => part.key.startsWith(prefix)).map((part) => ({ key: part.key.slice(prefix.length), amount: part.amount }));
  const choices: PayChoice[] = [
    { id: 'all', label: 'Thanh toán toàn bộ', amount: summary.total },
    { id: 'partial', label: 'Thanh toán một phần', max: null, placeholder: 'Nhập số tiền' },
  ];
  return (
    <PaymentPanel
      remaining={summary.total}
      choices={choices}
      payer={summary.payer}
      receiver={summary.receiver}
      onSelectItems={onSelectItems}
      receiveQr={receiveQr}
      onPickPartial={onPickPartial}
      items={items}
      onPayParts={async (parts) => {
        const loan = only(parts, 'loan:');
        const result = await recordPickedPartsSynced({
          bill: lists.pair ? { from: lists.pair.from, to: lists.pair.to, parts: only(parts, 'bill:') } : undefined,
          loan: { name, parts: loan, titles: loan.map((part) => lists.loanList.find((view) => view.line.id === part.key)?.line.title ?? '') },
        });
        await onPaid(result.value.message);
      }}
      onPay={async (amount, id) => {
        const option = id as DebtPayOption;
        const result = await recordDebtPaymentSynced(name, option, option === 'partial' ? amount : undefined);
        await onPaid(result.value.message);
      }}
      onDone={onDone}
      onFailure={(e) => onFailure(describeDebtError(e))}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  totals: { flexDirection: 'row', gap: 12 },
  total: { flex: 1, minWidth: 0, borderRadius: AppRadius.card, borderWidth: 1, padding: 14, gap: 2 },
  label: { fontSize: 12.5, lineHeight: 17 },
  value: { fontSize: 22, lineHeight: 30, letterSpacing: -0.3 },
  list: { gap: 8 },
  zone: { gap: 3 },
  zoneHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  zoneTitle: { fontSize: 13, lineHeight: 18 },
  zoneCount: { fontSize: 12.5, lineHeight: 17 },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowName: { fontSize: 15.5, lineHeight: 23 },
  name: { fontSize: 15.5, lineHeight: 21 },
  note: { fontSize: 12.5, lineHeight: 17 },
  amount: { fontSize: 17, lineHeight: 23 },
});
