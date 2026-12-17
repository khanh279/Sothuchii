import type { PayItem } from '@/components/payment-panel';
import { isPickableLoan, type LoanLineView } from '@/domain/loanAllocation';
import { formatVnDate } from '@/utils/date';

/** Các khoản vay còn nợ dạng danh sách tích chọn của "Thanh toán một phần" (khoá: mã khoản vay). */
export function loanPayItems(views: readonly LoanLineView[]): PayItem[] {
  return views.filter(isPickableLoan).map((view) => ({ key: view.line.id as string, title: view.line.title || 'Không tên', sub: formatVnDate(view.line.date), amount: view.remaining }));
}
