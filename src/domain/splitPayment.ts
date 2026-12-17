/**
 * Chia số tiền "Thanh toán một phần" cho các khoản ĐÃ TÍCH (hàm thuần). Tiền là ĐỒNG.
 * Khoản LỚN NHẤT được trả hết trước, còn tiền mới sang khoản kế; hai khoản bằng nhau giữ thứ tự đưa vào (danh sách xếp cũ trước).
 */

import { roundVnd } from '@/domain/money';
import type { Vnd } from '@/types/money';

export interface PayPart {
  key: string;
  amount: Vnd;
}

/** Các phần cần ghi (lớn trước); khoản không được đồng nào thì không có mặt. Tiền dư quá tổng các khoản không được chia (nơi gọi đã chặn). */
export function splitLargestFirst(items: readonly PayPart[], total: Vnd): PayPart[] {
  let left = roundVnd(total);
  const parts: PayPart[] = [];
  for (const item of [...items].sort((a, b) => b.amount - a.amount)) {
    const amount = roundVnd(Math.min(item.amount, left));
    if (!(amount > 0)) continue;
    parts.push({ key: item.key, amount });
    left = roundVnd(left - amount);
  }
  return parts;
}
