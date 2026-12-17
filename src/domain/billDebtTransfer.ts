/**
 * "Chuyển nợ bill" (hàm thuần, chỉ sổ BILL, không đụng nợ vay). KHÔNG phải thanh toán: chỉ đổi người nợ. Tiền là ĐỒNG.
 *
 * Khi trong các bill đang xem có HAI KHOẢN NỐI NHAU: "X nợ Y" và "Y nợ Z" (Y là người chung; X, Y, Z có thể là "Tôi"), có thể chuyển khoản "Y nợ Z" sang cho X:
 * Y hết nợ Z x, X hết nợ Y x và X nợ Z x (khoản nợ mới). Ví dụ: A nợ B, B nợ tôi 50k, chuyển 50k → B hết nợ tôi, A nợ tôi 50k, A hết nợ B.
 * Ghi hai bản ghi `kind:'dt'` cùng nhóm (xem `transferBills`): X → Y x và Y → Z x; khoản nợ mới của X là bill ảo suy ra từ nhóm này.
 * Xoá một bản ghi thì xoá cả nhóm (`withTransferPartners`); không sinh chi tiêu cá nhân.
 */

import { MERGED_PAY_LABEL } from '@/domain/billAllocation';
import type { BillPair } from '@/domain/billPairs';
import { DEBT_ZERO, type PayDraft } from '@/domain/ledger';
import { roundVnd } from '@/domain/money';
import { DEBT_TRANSFER_KIND, isDebtTransferPay, transferPhrase } from '@/domain/transferBills';
import type { Vnd } from '@/types/money';
import type { Pay } from '@/types/pay';
import { formatVnd } from '@/utils/format';

export { isDebtTransferPay };

/** Một cách chuyển nợ: khoản "`via` nợ `creditor`" được chuyển sang `debtor` (`debtor` đang nợ `via`), tối đa `max`. */
export interface DebtTransferOption {
  debtor: string;
  via: string;
  creditor: string;
  /** Còn phải thanh toán của khoản `debtor` → `via` và khoản `via` → `creditor`. */
  debtorOwes: Vnd;
  viaOwes: Vnd;
  max: Vnd;
  /** `debtor` đang nợ `creditor` sẵn bao nhiêu (0 = chưa nợ); null = đang theo chiều ngược lại. */
  owedNow: Vnd | null;
  /** Bill của từng khoản trong phạm vi (bản ghi chỉ trừ vào các bill này). */
  debtorBills: string[];
  viaBills: string[];
}

/**
 * Các cách chuyển nợ trong phạm vi `pairs` (các cặp còn phải thanh toán của một bill / bill gộp, đã bù trừ hai chiều): mỗi chuỗi A → B, B → C (A khác C, cả hai ≥ ngưỡng nợ).
 * `max` là số nhỏ hơn của hai khoản. Số lớn trước, rồi theo tên.
 */
export function debtTransferOptions(pairs: readonly BillPair[]): DebtTransferOption[] {
  const live = pairs.filter((pair) => pair.remaining >= DEBT_ZERO);
  const options: DebtTransferOption[] = [];
  for (const first of live) {
    for (const second of live) {
      if (first.to !== second.from || first.from === second.to) continue;
      options.push({
        debtor: first.from,
        via: first.to,
        creditor: second.to,
        debtorOwes: first.remaining,
        viaOwes: second.remaining,
        max: roundVnd(Math.min(first.remaining, second.remaining)),
        owedNow: live.some((pair) => pair.from === second.to && pair.to === first.from) ? null : (live.find((pair) => pair.from === first.from && pair.to === second.to)?.remaining ?? 0),
        debtorBills: [...first.billIds],
        viaBills: [...second.billIds],
      });
    }
  }
  return options.sort((x, y) => y.max - x.max || x.debtor.localeCompare(y.debtor) || x.creditor.localeCompare(y.creditor) || x.via.localeCompare(y.via));
}

/** Ghi chú chung của hai bản ghi trong một lần chuyển nợ: "An nợ tôi thay Bình 45.000 ₫". */
export function debtTransferNote(debtor: string, via: string, creditor: string, amount: Vnd): string {
  return `${transferPhrase(debtor, via, creditor)} ${formatVnd(amount)}`;
}

/**
 * Hai bản ghi của một lần chuyển nợ (chưa có mã / ngày, xem `finalizeNewPays`): `debtor` → `via` và `via` → `creditor`, cùng số tiền và ghi chú.
 * Có `scope` (bill của từng khoản trong bill / bill gộp đang xem) thì mỗi bản ghi mang nhãn `MERGED_PAY_LABEL` và danh sách bill đó để chỉ trừ vào đúng các bill này.
 */
export function debtTransferDrafts(debtor: string, via: string, creditor: string, amount: Vnd, scope?: { debtorBills: readonly string[]; viaBills: readonly string[] }): PayDraft[] {
  const amt = roundVnd(amount);
  if (!(amt > 0) || !debtor || !via || !creditor || debtor === via || via === creditor || debtor === creditor) return [];
  const note = debtTransferNote(debtor, via, creditor, amt);
  const limit = (bills: readonly string[]) => (scope ? { lbl: MERGED_PAY_LABEL, bills: [...bills] } : {});
  return [
    { kind: DEBT_TRANSFER_KIND, led: 'bill', from: debtor, to: via, amt, note, ...limit(scope?.debtorBills ?? []) },
    { kind: DEBT_TRANSFER_KIND, led: 'bill', from: via, to: creditor, amt, note, ...limit(scope?.viaBills ?? []) },
  ];
}

/** Mã nhóm của một lần chuyển nợ: "x" + thời gian (base 36), khác tiền tố "g" của gộp nợ. */
export const newDebtTransferGroupId = (now: number): string => `x${now.toString(36)}`;

/** Thêm vào `ids` các khoản cùng nhóm chuyển nợ với khoản được chọn, để xoá một khoản là xoá cả lần chuyển nợ. Thứ tự giữ nguyên, không trùng. */
export function withTransferPartners(pays: readonly Pay[], ids: readonly string[]): string[] {
  const groups = new Set(pays.filter((pay) => ids.includes(pay.id) && isDebtTransferPay(pay)).map((pay) => pay.grp as string));
  const result = [...ids];
  for (const pay of pays) if (pay.grp && groups.has(pay.grp) && isDebtTransferPay(pay) && !result.includes(pay.id)) result.push(pay.id);
  return result;
}

/** Một lần chuyển nợ bill có liên quan đến một người (hiện ở trang Chi tiết nợ của người đó). */
export interface DebtTransferRecord {
  /** Mã nhóm. */
  id: string;
  /** Mã một khoản trong nhóm (xoá khoản này là xoá cả nhóm, xem `withTransferPartners`). */
  payId: string;
  date: string;
  createdAt: number;
  amount: Vnd;
  note: string;
}

/** Các lần chuyển nợ bill mà `name` là người trả thay hoặc người được trả (khoản trả có `name` ở một đầu), mới nhất trước. */
export function debtTransferHistory(pays: readonly Pay[], name: string): DebtTransferRecord[] {
  const who = name.trim();
  const records = new Map<string, DebtTransferRecord>();
  for (const pay of pays) {
    if (!isDebtTransferPay(pay) || (pay.from.trim() !== who && pay.to.trim() !== who) || records.has(pay.grp as string)) continue;
    records.set(pay.grp as string, { id: pay.grp as string, payId: pay.id, date: pay.date, createdAt: pay.createdAt || 0, amount: pay.amt, note: pay.note });
  }
  return [...records.values()].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
}
