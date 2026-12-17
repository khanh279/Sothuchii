import type { Bill } from '@/types/bill';
import type { Pay } from '@/types/pay';

import { debtTimeline } from './debtTimeline';
import { debtEvents, personLedger } from './ledger';

// DỮ LIỆU MẪU do tôi tự tạo; KHÔNG phải dữ liệu thật của người dùng. Tiền: ĐỒNG.
const p = (name: string, paid: number) => ({ name, paid, w: 1 });
const BILLS: Bill[] = [{ id: 'B1', title: 'Lẩu', date: '2025-10-02', createdAt: 2, cat: 'food', people: [p('Tôi', 60_000), p('An', 0)] }];
const pay = (id: string, createdAt: number, date: string, from: string, to: string, amt: number, over: Partial<Pay> = {}): Pay => ({ id, createdAt, date, note: '', from, to, amt, kind: 'vay', ...over });
const PAYS: Pay[] = [
  pay('v1', 1, '2025-10-01', 'Tôi', 'An', 100_000),
  pay('b1', 3, '2025-10-03', 'An', 'Tôi', 10_000, { kind: 'billpay' }),
  pay('v2', 4, '2025-10-04', 'An', 'Tôi', 40_000, { note: 'tiền mặt' }),
];

describe('debtTimeline', () => {
  it('liệt kê theo thời gian, nhãn theo quy ước, số dư cộng dồn và dòng cuối khớp sổ nợ', () => {
    const rows = debtTimeline(BILLS, PAYS, 'An');
    expect(rows.map((r) => [r.title, r.change, r.balance])).toEqual([
      ['Chuyển tiền', 100_000, 100_000],
      ['Lẩu', 30_000, 130_000],
      ['Trả bill', -10_000, 120_000],
      ['Thanh toán nợ', -40_000, 80_000],
    ]);
    expect(rows.map((r) => r.target?.type)).toEqual(['pay', 'bill', 'pay', 'pay']);
    expect(rows[3].sub).toBe('tiền mặt');
    const ledger = personLedger(debtEvents(BILLS, PAYS), 'An');
    expect(rows[rows.length - 1].balance).toBe(ledger.loan + ledger.bill);
  });

  it('lọc một sổ thì số dư tính riêng sổ đó', () => {
    expect(debtTimeline(BILLS, PAYS, 'An', 'bill').map((r) => [r.title, r.balance])).toEqual([
      ['Lẩu', 30_000],
      ['Trả bill', 20_000],
    ]);
    expect(debtTimeline(BILLS, PAYS, 'Bình')).toEqual([]);
  });

  it('gộp nợ là một dòng: xem chung thì tổng không đổi, lọc một sổ thì thấy phần bị trừ', () => {
    const owe: Pay[] = [
      pay('v1', 1, '2025-10-01', 'Tôi', 'An', 100_000),
      pay('v2', 2, '2025-10-02', 'Tôi', 'An', 0),
      pay('g1', 5, '2025-10-05', 'An', 'Tôi', 30_000, { kind: 'bt', led: 'loan', grp: 'g' }),
      pay('g2', 6, '2025-10-05', 'Tôi', 'An', 30_000, { kind: 'bt', led: 'bill', grp: 'g' }),
    ];
    const bill: Bill = { id: 'B2', title: 'Trà', date: '2025-10-02', createdAt: 2, cat: 'food', people: [p('An', 60_000), p('Tôi', 0)] };
    const merged = debtTimeline([bill], owe, 'An').find((r) => r.title === 'Gộp nợ')!;
    expect(merged).toMatchObject({ change: 0, merged: 30_000, ledger: null, balance: 70_000 });
    expect(debtTimeline([bill], owe, 'An', 'loan').map((r) => r.balance)).toEqual([100_000, 70_000]);
  });
});
