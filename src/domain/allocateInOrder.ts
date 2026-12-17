/**
 * Chia số tiền "Thanh toán một phần" vào các khoản theo THỨ TỰ ĐÃ TÍCH (hàm thuần). Tiền là ĐỒNG.
 * Khoản tích trước được trả hết; khoản tích sau cùng nhận phần còn lại (có thể chỉ một phần).
 */

import { roundVnd } from '@/domain/money';
import type { PayPart } from '@/domain/pickedPayment';
import type { Vnd } from '@/types/money';

/** `picked`: các khoản đã tích (`amount` = số còn phải trả), đúng thứ tự tích. Khoản không được đồng nào thì không có mặt. */
export function allocateInOrder(picked: readonly PayPart[], total: Vnd): PayPart[] {
  let left = roundVnd(total);
  const parts: PayPart[] = [];
  for (const item of picked) {
    const amount = roundVnd(Math.min(item.amount, left));
    if (!(amount > 0)) continue;
    parts.push({ key: item.key, amount });
    left = roundVnd(left - amount);
  }
  return parts;
}
