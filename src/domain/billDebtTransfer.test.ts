import type { Bill } from '@/types/bill';
import type { Period } from '@/types/expense';
import type { Pay } from '@/types/pay';

import { billPairKey, buildBillPairItems, buildBillPairs, buildBillPairsFor } from './billPairs';
import { debtTransferDrafts, debtTransferHistory, debtTransferNote, debtTransferOptions, isDebtTransferPay, newDebtTransferGroupId, withTransferPartners } from './billDebtTransfer';
import { debtEvents, finalizeNewPays, ledgerItems, personLedger } from './ledger';
import { billTransferStatuses } from './billPayment';
import { personBillRows } from './billPerson';
import { allocatePayments } from './payExpenses';
import { transferBills, transferLinks, transferRecord, withTransferIds } from './transferBills';

// DỮ LIỆU MẪU do tôi tự tạo; KHÔNG phải dữ liệu thật của người dùng. Tiền là ĐỒNG.
const p = (name: string, paid: number) => ({ name, paid, w: 1 });
const bill = (id: string, date: string, createdAt: number, people: ReturnType<typeof p>[]): Bill => ({ id, title: id, date, createdAt, cat: 'food', people });
const pay = (id: string, from: string, to: string, amt: number, over: Partial<Pay> = {}): Pay => ({
  id,
  createdAt: 10,
  date: '2025-10-10',
  note: '',
  from,
  to,
  amt,
  kind: 'billpay',
  ...over,
});
const ALL: Period = { mode: 'all' } as Period;

// An nợ Bình 50k (D1: Bình chi); Bình nợ tôi 50k (D2: tôi chi). Chiều ngược: An nợ tôi 50k (E1), tôi nợ Chi 60k (E2).
const D1 = bill('D1', '2025-10-01', 1, [p('Bình', 100_000), p('An', 0)]);
const D2 = bill('D2', '2025-10-02', 2, [p('Tôi', 100_000), p('Bình', 0)]);
const BILLS = [D1, D2];

const E1 = bill('E1', '2025-10-03', 3, [p('Tôi', 100_000), p('An', 0)]);
const E2 = bill('E2', '2025-10-04', 4, [p('Chi', 120_000), p('Tôi', 0)]);

/** Ghi một lần chuyển nợ như `transferBillDebtSynced` (không qua lưu trữ). */
function transfer(bills: Bill[], pays: Pay[], debtor: string, via: string, creditor: string, amount: number): Pay[] {
  const options = debtTransferOptions(buildBillPairs(bills, pays, ALL));
  const option = options.find((o) => o.debtor === debtor && o.via === via && o.creditor === creditor)!;
  const drafts = debtTransferDrafts(debtor, via, creditor, amount, option);
  let i = 0;
  const created = finalizeNewPays(drafts, { now: 1_000, today: '2025-10-10', newId: () => `t${++i}` }).map((x) => ({ ...x, grp: newDebtTransferGroupId(1_000) }));
  return [...pays, ...created];
}

describe('debtTransferOptions', () => {
  it('hai khoản nối nhau (A nợ B, B nợ tôi) là một cách chuyển; tối đa là số nhỏ hơn', () => {
    const options = debtTransferOptions(buildBillPairs(BILLS, [], ALL));
    expect(options.map((o) => [o.debtor, o.via, o.creditor, o.debtorOwes, o.viaOwes, o.max])).toEqual([['An', 'Bình', 'Tôi', 50_000, 50_000, 50_000]]);
    expect(options[0]).toMatchObject({ debtorBills: ['D1'], viaBills: ['D2'], owedNow: 0 });
  });

  it('người chung là Tôi: A nợ tôi, tôi nợ Chi', () => {
    const options = debtTransferOptions(buildBillPairs([E1, E2], [], ALL));
    expect(options.map((o) => [o.debtor, o.via, o.creditor, o.max])).toEqual([['An', 'Tôi', 'Chi', 50_000]]);
  });

  it('không có hai khoản nối nhau (chỉ một chiều) thì không có cách chuyển', () => {
    expect(debtTransferOptions(buildBillPairs([D1], [], ALL))).toEqual([]);
    expect(debtTransferOptions([])).toEqual([]);
  });
});

describe('chuyển nợ: B nợ tôi → A nợ tôi (A đang nợ B)', () => {
  const pays = transfer(BILLS, [], 'An', 'Bình', 'Tôi', 50_000);

  it('hai bản ghi chuyển nợ cùng nhóm, ghi chú nói rõ ai nợ ai (không phải thanh toán)', () => {
    expect(pays.map((x) => [x.kind, x.from, x.to, x.amt])).toEqual([
      ['dt', 'An', 'Bình', 50_000],
      ['dt', 'Bình', 'Tôi', 50_000],
    ]);
    expect(pays.every((x) => x.note === 'An nợ tôi thay Bình 50.000 ₫' && isDebtTransferPay(x))).toBe(true);
    expect(debtTransferNote('An', 'Tôi', 'Chi', 50_000)).toBe('An nợ Chi thay tôi 50.000 ₫');
  });

  it('Bình hết nợ tôi, An nợ tôi 50k (khoản nợ mới), An hết nợ Bình', () => {
    const events = debtEvents(BILLS, pays);
    expect(personLedger(events, 'Bình').bill).toBe(0);
    expect(personLedger(events, 'An').bill).toBe(50_000);
    expect(buildBillPairs(BILLS, pays, ALL).map((x) => [x.from, x.to, x.remaining])).toEqual([['An', 'Tôi', 50_000]]);
    expect(buildBillPairs(BILLS, pays, ALL).some((x) => x.key === billPairKey('An', 'Bình'))).toBe(false);
  });

  it('khoản nợ mới hiện như một khoản bill "Nợ chuyển từ Bình" và An trả tôi được trừ vào đó', () => {
    expect(transferBills(pays).map((b) => [b.id.startsWith('dt:'), b.title])).toEqual([[true, 'Nợ chuyển từ Bình']]);
    const paid = [...pays, pay('p1', 'An', 'Tôi', 20_000, { createdAt: 2_000, date: '2025-10-11' })];
    expect(buildBillPairs(BILLS, paid, ALL).find((x) => x.key === billPairKey('An', 'Tôi'))).toMatchObject({ remaining: 30_000, partial: true });
  });

  it('ghi chú hiện trên dòng sổ nợ, không phải "Tôi trả"/"trả tôi"; không sinh chi tiêu cá nhân', () => {
    const binh = personLedger(debtEvents(BILLS, pays), 'Bình').ev.bill.filter((e) => e.k === 'pay');
    expect(ledgerItems(binh).map((x) => [x.t, x.s])).toEqual([['Chuyển nợ bill', 'An nợ tôi thay Bình 50.000 ₫']]);
    expect(allocatePayments(BILLS, pays)).toEqual({});
  });

  it('giữ khoản nợ cũ: phần đã chuyển ghi riêng (không tính là đã trả), chuyển hết thì "Đã chuyển nợ"', () => {
    const part = transfer(BILLS, [], 'An', 'Bình', 'Tôi', 20_000);
    const statuses = billTransferStatuses(BILLS, part);
    expect(statuses.get('D1')?.map((s) => [s.from, s.to, s.amount, s.paid, s.remaining, s.moved, s.state])).toEqual([['An', 'Bình', 50_000, 0, 30_000, 20_000, 'unpaid']]);
    expect(statuses.get('D2')?.map((s) => [s.from, s.to, s.amount, s.paid, s.remaining, s.moved, s.state])).toEqual([['Bình', 'Tôi', 50_000, 0, 30_000, 20_000, 'unpaid']]);
    const full = billTransferStatuses(BILLS, pays);
    expect(full.get('D1')?.map((s) => [s.amount, s.paid, s.remaining, s.moved, s.state])).toEqual([[50_000, 0, 0, 50_000, 'moved']]);
    expect(full.get('D2')?.map((s) => [s.amount, s.paid, s.remaining, s.moved, s.state])).toEqual([[50_000, 0, 0, 50_000, 'moved']]);
    expect(personBillRows(BILLS, pays, 'Bình', ALL).rows.map((r) => [r.amount, r.paid, r.remaining])).toEqual([[50_000, 0, 0]]);
  });

  it('khoản nợ mới nằm cùng bill gốc: liên kết, mở rộng phạm vi, hiện trong cặp và chi tiết một lần chuyển', () => {
    const links = transferLinks(pays);
    expect(links.map((l) => [l.title, l.bills])).toEqual([['Nợ chuyển từ Bình', ['D2']]]);
    expect(withTransferIds(pays, ['D2'])).toEqual(['D2', links[0].id]);
    expect(withTransferIds(pays, ['D1'])).toEqual(['D1']);
    expect(buildBillPairsFor(BILLS, pays, withTransferIds(pays, ['D2'])).map((x) => [x.from, x.to, x.remaining])).toEqual([['An', 'Tôi', 50_000]]);
    const settled = buildBillPairs(BILLS, pays, ALL, true).find((x) => x.key === billPairKey('Bình', 'Tôi'))!;
    expect(settled).toMatchObject({ remaining: 0, moved: 50_000 });
    expect(buildBillPairItems(BILLS, pays, settled).map((i) => [i.billId, i.amount, i.moved, i.state])).toEqual([['D2', 50_000, 50_000, 'moved']]);
    expect(transferRecord(pays, pays[0].grp as string)).toMatchObject({ debtor: 'An', via: 'Bình', creditor: 'Tôi', amount: 50_000, debtorBills: ['D1'], viaBills: ['D2'] });
    expect(transferRecord(pays, 'khong-co')).toBeNull();
  });

  it('chuyển một phần: B còn nợ phần còn lại, A nợ tôi đúng số đã chuyển', () => {
    const part = transfer(BILLS, [], 'An', 'Bình', 'Tôi', 20_000);
    const events = debtEvents(BILLS, part);
    expect(personLedger(events, 'Bình').bill).toBe(30_000);
    expect(personLedger(events, 'An').bill).toBe(20_000);
    expect(buildBillPairsFor(BILLS, part, ['D1', 'D2']).map((x) => [x.from, x.to, x.remaining])).toEqual([
      ['An', 'Bình', 30_000],
      ['Bình', 'Tôi', 30_000],
    ]);
  });
});

describe('chuyển nợ: tôi nợ Chi → An nợ Chi (An đang nợ tôi)', () => {
  it('An hết nợ tôi, tôi còn nợ Chi 10k, An nợ Chi 50k (cặp không có tôi)', () => {
    const pays = transfer([E1, E2], [], 'An', 'Tôi', 'Chi', 50_000);
    const events = debtEvents([E1, E2], pays);
    expect(personLedger(events, 'An').bill).toBe(0);
    expect(personLedger(events, 'Chi').bill).toBe(-10_000);
    expect(buildBillPairs([E1, E2], pays, ALL).map((x) => [x.from, x.to, x.remaining])).toEqual([
      ['An', 'Chi', 50_000],
      ['Tôi', 'Chi', 10_000],
    ]);
    expect(allocatePayments([E1, E2], pays)).toEqual({});
  });
});

describe('debtTransferDrafts', () => {
  it('không tạo gì khi số tiền không dương hoặc trùng người', () => {
    expect(debtTransferDrafts('An', 'Bình', 'Tôi', 0)).toEqual([]);
    expect(debtTransferDrafts('An', 'Bình', 'An', 10_000)).toEqual([]);
    expect(debtTransferDrafts('An', 'An', 'Tôi', 10_000)).toEqual([]);
  });
});

describe('withTransferPartners', () => {
  it('xoá một bản ghi chuyển nợ thì kèm bản ghi cùng nhóm; gộp nợ và khoản thường không bị kéo theo', () => {
    const pays = [
      pay('a', 'An', 'Bình', 50_000, { grp: 'x1', kind: 'dt' }),
      pay('b', 'Bình', 'Tôi', 50_000, { grp: 'x1', kind: 'dt' }),
      pay('c', 'Tôi', 'Chi', 5_000),
      pay('d', 'Dũng', 'Tôi', 1_000, { kind: 'bt', grp: 'g1' }),
      pay('e', 'Tôi', 'Dũng', 1_000, { kind: 'bt', grp: 'g1' }),
    ];
    expect(withTransferPartners(pays, ['b'])).toEqual(['b', 'a']);
    expect(withTransferPartners(pays, ['c'])).toEqual(['c']);
    expect(withTransferPartners(pays, ['d'])).toEqual(['d']);
    expect(isDebtTransferPay(pays[0])).toBe(true);
    expect(isDebtTransferPay(pays[3])).toBe(false);
  });
});

describe('debtTransferHistory', () => {
  it('mỗi lần chuyển nợ một dòng ở trang của mọi người liên quan, mới nhất trước', () => {
    const pays = [
      pay('a', 'An', 'Bình', 50_000, { grp: 'x1', kind: 'dt', note: 'n1', date: '2025-10-10' }),
      pay('b', 'Bình', 'Tôi', 50_000, { grp: 'x1', kind: 'dt', note: 'n1', date: '2025-10-10' }),
      pay('c', 'Dũng', 'Bình', 20_000, { grp: 'x2', kind: 'dt', note: 'n2', date: '2025-10-12' }),
      pay('d', 'Bình', 'Tôi', 20_000, { grp: 'x2', kind: 'dt', note: 'n2', date: '2025-10-12' }),
      pay('e', 'Tôi', 'Bình', 5_000),
    ];
    expect(debtTransferHistory(pays, 'Bình').map((r) => [r.id, r.payId, r.amount, r.note])).toEqual([
      ['x2', 'c', 20_000, 'n2'],
      ['x1', 'a', 50_000, 'n1'],
    ]);
    expect(debtTransferHistory(pays, 'An').map((r) => r.id)).toEqual(['x1']);
    expect(debtTransferHistory(pays, 'Chi')).toEqual([]);
  });
});
