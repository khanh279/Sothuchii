/**
 * Trạng thái thanh toán của từng khoản "Cần chuyển" của một bill và của cả bill (hàm thuần, chỉ ĐỌC dữ liệu). Tiền là ĐỒNG.
 *
 * Dùng phân bổ chung `allocateBillPayments` (`billAllocation.ts`): mỗi khoản trả thuộc sổ bill (kể cả gộp nợ sổ bill) từ A cho B trừ dần vào các
 * khoản "A phải chuyển cho B" của các bill, bill cũ trước, áp cho MỌI cặp người. Ở đây chỉ đổi kết quả đó thành trạng thái "đã trả / một phần / chưa".
 * Không ghi nhận / sửa bất cứ giao dịch nào; trả dư thì phần dư không thuộc khoản chuyển nào.
 */

import { allocateBillPayments } from '@/domain/billAllocation';
import { DEBT_ZERO } from '@/domain/ledger';
import type { Bill } from '@/types/bill';
import type { Vnd } from '@/types/money';
import type { Pay } from '@/types/pay';
import { roundVnd } from '@/domain/money';

export type TransferPayState = 'paid' | 'unpaid' | 'partial' | 'moved';

export interface BillTransferStatus {
  from: string;
  to: string;
  /** Tổng số tiền cần chuyển theo bill. */
  amount: Vnd;
  /** Đã trả (đã phân bổ vào khoản chuyển này) và còn thiếu. */
  /** Đã trả thật (không gồm phần đã chuyển nợ) và còn thiếu. */
  paid: Vnd;
  remaining: Vnd;
  /** Phần đã chuyển nợ sang người khác (xem `billDebtTransfer`). */
  moved: Vnd;
  state: TransferPayState;
}

/** Trạng thái các khoản cần chuyển của MỌI bill (khoá: mã bill), mỗi khoản đúng thứ tự của `computeSplit(...).transfers`. */
export function billTransferStatuses(bills: readonly Bill[], pays: readonly Pay[]): Map<string, BillTransferStatus[]> {
  const result = new Map<string, BillTransferStatus[]>();
  for (const [billId, slots] of allocateBillPayments(bills, pays).byBill) {
    result.set(
      billId,
      slots.map((slot) => {
        const remaining = slot.left < DEBT_ZERO ? 0 : slot.left;
        const moved = roundVnd(slot.moved);
        const paid = Math.max(0, roundVnd(slot.amount - remaining - moved));
        // Chuyển nợ hết (chưa trả đồng nào) là "Đã chuyển nợ", không phải đã thanh toán.
        const state: TransferPayState = remaining <= 0 ? (moved >= 1 && paid < DEBT_ZERO ? 'moved' : 'paid') : paid < DEBT_ZERO ? 'unpaid' : 'partial';
        return { from: slot.from, to: slot.to, amount: slot.amount, paid, remaining, moved, state };
      }),
    );
  }
  return result;
}

/**
 * Trạng thái chung của cả bill ở danh sách: "Đã thanh toán" chỉ khi MỌI khoản cần chuyển đã hoàn thành (bill không có khoản nào cần chuyển
 * — ví dụ chỉ một người hoặc mọi người đã cân bằng — không còn gì phải trả nên cũng là đã thanh toán); còn lại là "Chưa thanh toán",
 * kể cả khi mới thanh toán một phần.
 */
export function billSettled(statuses: readonly BillTransferStatus[] | undefined): boolean {
  return (statuses ?? []).every((status) => status.state === 'paid' || status.state === 'moved');
}

/**
 * Trạng thái 3 mức của cả bill ở danh sách: "paid" khi mọi khoản chuyển đã hoàn thành (xem `billSettled`); "partial" (Thanh toán một phần) khi bill ĐÃ CÓ giao dịch thanh toán
 * nhưng chưa xong (ít nhất một khoản chuyển đã được trừ một phần hoặc trả xong, còn khoản khác chưa); "unpaid" khi chưa khoản nào được trả.
 */
export function billPayState(statuses: readonly BillTransferStatus[] | undefined): TransferPayState {
  if (billSettled(statuses)) return 'paid';
  return (statuses ?? []).some((status) => status.state !== 'unpaid') ? 'partial' : 'unpaid';
}

export const TRANSFER_STATE_LABEL: Record<TransferPayState, string> = {
  paid: 'Đã thanh toán',
  unpaid: 'Chưa thanh toán',
  partial: 'Thanh toán một phần',
  moved: 'Đã chuyển nợ',
};
