/**
 * "Diễn biến nợ" với một người (hàm thuần, chỉ ĐỌC): mọi việc làm số nợ giữa "Tôi" và người đó thay đổi, theo thời gian, kèm số dư sau mỗi dòng.
 * Dùng đúng các biến động của sổ nợ (`debtEvents`) nên dòng mới nhất luôn khớp số dư ở trang Chi tiết nợ. Dấu: dương = người đó nợ tôi.
 * Xem cả hai sổ thì số dư gộp chung; lọc một sổ thì số dư tính riêng sổ đó.
 */

import { debtEvents, loanRepaymentIds } from '@/domain/ledger';
import { roundVnd } from '@/domain/money';
import { isDebtTransferPay, isTransferBillId, transferGroupOf } from '@/domain/transferBills';
import type { Bill } from '@/types/bill';
import type { DateStr } from '@/types/expense';
import type { Vnd } from '@/types/money';
import type { DebtEvent, Ledger, Pay } from '@/types/pay';

export type TimelineTarget = { type: 'bill' | 'pay' | 'transfer'; id: string };

export interface TimelineRow {
  key: string;
  date: DateStr;
  /** Loại theo quy ước (Trả bill, Thanh toán nợ, Chuyển tiền, Gộp nợ, Chuyển nợ bill) hoặc tên bill. */
  title: string;
  /** Ghi chú của khoản trả / bill; có thể rỗng. */
  sub: string;
  /** Sổ của dòng; null khi một dòng gộp nợ đụng cả hai sổ. */
  ledger: Ledger | null;
  /** Thay đổi của số nợ (gộp nợ ở chế độ xem chung bằng 0). */
  change: Vnd;
  /** Số dư ngay sau dòng này. */
  balance: Vnd;
  /** Số tiền được cấn trừ, chỉ ở dòng gộp nợ. */
  merged?: Vnd;
  /** Nơi mở khi chạm; gộp nợ không có. */
  target?: TimelineTarget;
}

/** Chú thích cũ không phải ghi chú của người dùng. */
const realNote = (note: string | undefined): string => (note && note !== 'Đối soát' && note !== 'Trả nợ' ? note : '');

function describe(event: DebtEvent, repaid: ReadonlySet<string>): Pick<TimelineRow, 'title' | 'sub' | 'target'> {
  if (event.k === 'bill') {
    const id = event.bill!.id;
    return isTransferBillId(id)
      ? { title: 'Chuyển nợ bill', sub: event.bill!.title, target: { type: 'transfer', id: transferGroupOf(id) } }
      : { title: event.bill!.title || 'Không tên', sub: '', target: { type: 'bill', id } };
  }
  const pay = event.pay!;
  if (isDebtTransferPay(pay)) return { title: 'Chuyển nợ bill', sub: realNote(pay.note), target: { type: 'transfer', id: pay.grp ?? '' } };
  const title = event.led === 'bill' ? 'Trả bill' : repaid.has(pay.id) ? 'Thanh toán nợ' : 'Chuyển tiền';
  return { title, sub: realNote(pay.note), target: { type: 'pay', id: pay.id } };
}

/** Các dòng diễn biến với `name`, CŨ NHẤT trước. `ledger` = chỉ một sổ. */
export function debtTimeline(bills: readonly Bill[], pays: readonly Pay[], name: string, ledger?: Ledger): TimelineRow[] {
  const who = name.trim();
  const repaid = loanRepaymentIds(pays);
  const rows: Omit<TimelineRow, 'balance'>[] = [];
  const merges = new Map<string, Omit<TimelineRow, 'balance'>>();
  for (const event of debtEvents(bills, pays)) {
    if (event.who !== who || (ledger && event.led !== ledger)) continue;
    const date = event.d;
    if (event.k === 'bt') {
      // Một lần gộp nợ là hai khoản (mỗi sổ một) cùng nhóm: hiện một dòng.
      const group = event.pay!.grp || event.pay!.id;
      const current = merges.get(group);
      if (current) {
        current.change = roundVnd(current.change + event.v);
        current.ledger = null;
        continue;
      }
      const row = { key: `bt:${group}`, date, title: 'Gộp nợ', sub: 'Cấn trừ nợ vay và nợ bill', ledger: event.led, change: event.v, merged: Math.abs(event.v) };
      merges.set(group, row);
      rows.push(row);
      continue;
    }
    rows.push({ key: `${event.k}:${event.bill?.id ?? event.pay?.id}`, date, ledger: event.led, change: event.v, ...describe(event, repaid) });
  }
  let balance = 0;
  return rows.map((row) => {
    balance = roundVnd(balance + row.change);
    return { ...row, balance };
  });
}
