/**
 * Thao tác Công nợ dành cho giao diện: ghi thay đổi rồi đồng bộ chi tiêu cá nhân (như PWA: lưu xong mới đồng bộ).
 * Thay đổi đã ghi thì không bị huỷ nếu đồng bộ lỗi; lần đồng bộ sau sẽ làm tiếp.
 *
 * Số dư luôn tính lại từ dữ liệu hiện có ngay lúc ghi (không tin số đang hiển thị trên màn hình).
 */

import { loadBills, newBillId } from '@/data/billRepository';
import { syncBillExpenses } from '@/data/billSync';
import { PayInputError, appendPays, deletePayGroup, deletePays, loadPays, replacePayGroup, setPayNotes, updatePay, type PayPatch } from '@/data/payRepository';
import { MERGED_PAY_LABEL } from '@/domain/billAllocation';
import { debtTransferDrafts, debtTransferOptions, newDebtTransferGroupId, withTransferPartners } from '@/domain/billDebtTransfer';
import { spokenName } from '@/domain/transferBills';
import { billPairKey, buildBillPairs, buildBillPairsFor } from '@/domain/billPairs';
import { billTransferStatuses } from '@/domain/billPayment';
import { loanLineViews } from '@/domain/loanAllocation';
import type { PayPart } from '@/domain/splitPayment';
import { checkPairPayment, pairAmountDraft, personBillRows } from '@/domain/billPerson';
import { debtPaymentMessage, planDebtPayment, type DebtPayOption } from '@/domain/debtPay';
import {
  checkUndoMerge,
  debtEvents,
  LOAN_PICK_LABEL,
  loanLines,
  finalizeNewPays,
  mergeAmount,
  mergeDrafts,
  mergeMessage,
  newMergeGroupId,
  paymentDraft,
  paymentMessage,
  personLedger,
  type PayDraft,
} from '@/domain/ledger';
import type { Ledger, Pay } from '@/types/pay';
import type { Period } from '@/types/expense';
import type { Vnd } from '@/types/money';
import { todayStr } from '@/utils/date';
import { formatVnd } from '@/utils/format';

export interface SyncedPayChange<T> {
  value: T;
  /** true nếu thay đổi đã lưu nhưng bước đồng bộ sang chi tiêu cá nhân bị lỗi. */
  syncFailed: boolean;
}

async function thenSync<T>(value: T): Promise<SyncedPayChange<T>> {
  try {
    await syncBillExpenses();
    return { value, syncFailed: false };
  } catch {
    return { value, syncFailed: true };
  }
}

/** Ghi các bản nháp thành khoản trả mới (`ot`), rồi đồng bộ. Trả về các khoản đã tạo. */
async function recordDrafts(drafts: readonly PayDraft[], group?: string): Promise<Pay[]> {
  const created = finalizeNewPays(drafts, { now: Date.now(), today: todayStr(), newId: () => newBillId(), group });
  if (created.length) await appendPays(created);
  return created;
}

export interface RecordResult {
  recorded: boolean;
  /** Câu thông báo cho giao diện; rỗng nếu không ghi gì. */
  message: string;
}

const NOTHING: RecordResult = { recorded: false, message: '' };

/**
 * "Thanh toán toàn bộ" / "Một phần" với `name` ở sổ `ledger`. Không ghi gì nếu số tiền ≤ 0 hoặc sổ đã hết nợ. `note` (tuỳ chọn) là ghi chú của khoản trả, ví dụ tên các khoản vay đã chọn để
 * thanh toán ("Trả: Vay tiền xe"), hiện ở lịch sử thay cho nhãn mặc định.
 */
export async function recordPaymentSynced(name: string, ledger: Ledger, amount: Vnd, note?: string, targetIds?: readonly string[]): Promise<SyncedPayChange<RecordResult>> {
  const [bills, pays] = await Promise.all([loadBills(), loadPays()]);
  const base = paymentDraft(personLedger(debtEvents(bills, pays), name), ledger, amount);
  if (!base) return { value: NOTHING, syncFailed: false };
  // `targetIds` (khoản vay chọn đích danh): ghi nhãn + mã các khoản để khoản trả trừ đúng vào đó (xem `loanLineViews`).
  const draft = { ...base, ...(note?.trim() ? { note: note.trim() } : {}), ...(targetIds?.length ? { lbl: LOAN_PICK_LABEL, bills: [...targetIds] } : {}) };
  await recordDrafts([draft]);
  return thenSync({ recorded: true, message: paymentMessage(draft) });
}

/**
 * "Thanh toán" với `name` theo 4 lựa chọn (nợ bill / nợ vay / một phần / toàn bộ), xem `planDebtPayment`.
 * Mọi khoản của một lần thanh toán được ghi trong MỘT lần lưu rồi mới đồng bộ. Không ghi gì nếu không có gì để trả
 * (ví dụ hai sổ trái dấu, số tiền ≤ 0).
 */
export async function recordDebtPaymentSynced(name: string, option: DebtPayOption, amount?: Vnd): Promise<SyncedPayChange<RecordResult>> {
  const [bills, pays] = await Promise.all([loadBills(), loadPays()]);
  const drafts = planDebtPayment(personLedger(debtEvents(bills, pays), name), option, amount);
  if (!drafts.length) return { value: NOTHING, syncFailed: false };
  await recordDrafts(drafts);
  return thenSync({ recorded: true, message: debtPaymentMessage(drafts) });
}

/** "Gộp nợ" với `name`: trừ giữa nợ vay và nợ bill. Không ghi gì nếu hai sổ không gộp được. */
export async function mergeDebtsSynced(name: string): Promise<SyncedPayChange<RecordResult>> {
  const [bills, pays] = await Promise.all([loadBills(), loadPays()]);
  const debt = personLedger(debtEvents(bills, pays), name);
  const amount = mergeAmount(debt);
  const drafts = mergeDrafts(debt);
  if (!drafts.length) return { value: NOTHING, syncFailed: false };
  await recordDrafts(drafts, newMergeGroupId(Date.now()));
  return thenSync({ recorded: true, message: mergeMessage(amount) });
}

/**
 * "Hoàn tác" một lần gộp nợ (bỏ mọi khoản cùng nhóm). Trả về số khoản đã bỏ.
 * Nếu sau lần gộp đã có giao dịch mới với người đó thì từ chối (ném `PayInputError`) và không sửa gì.
 */
export async function undoMergeSynced(group: string): Promise<SyncedPayChange<number>> {
  const [bills, pays] = await Promise.all([loadBills(), loadPays()]);
  const check = checkUndoMerge(bills, pays, group);
  if (!check.ok) throw new PayInputError(check.message);
  return thenSync(await deletePayGroup(group));
}

/**
 * Thanh toán MỘT PHẦN (hoặc nhập số) nợ bill giữa "Tôi" và `person` trong kỳ: số tiền phải > 0 và không vượt số còn phải thanh toán
 * (tính lại từ dữ liệu hiện có ngay lúc ghi, theo các bill trong kỳ). Không hợp lệ thì ném `PayInputError` và không ghi gì.
 */
export async function recordPersonBillPaymentSynced(person: string, period: Period, amount: Vnd): Promise<SyncedPayChange<RecordResult>> {
  const [bills, pays] = await Promise.all([loadBills(), loadPays()]);
  const net = personBillRows(bills, pays, person, period);
  const check = checkPairPayment(net.remaining, amount);
  if (!check.ok) throw new PayInputError(check.message);
  const draft = pairAmountDraft(net, check.amount);
  if (!draft) return { value: NOTHING, syncFailed: false };
  await recordDrafts([draft]);
  return thenSync({ recorded: true, message: paymentMessage(draft) });
}

/**
 * Thanh toán một phần hoặc toàn bộ cho MỘT cặp người của các bill trong kỳ (màn Chia bill): `from` trả `to`. Số còn phải thanh toán của cặp được
 * tính lại từ dữ liệu hiện có ngay lúc ghi (`buildBillPairs`, cùng quy tắc phân bổ cũ → mới); cặp không còn nợ, đã đổi chiều hoặc số tiền không hợp lệ
 * thì ném `PayInputError` và không ghi gì. Chỉ ghi ĐÚNG MỘT khoản trả sổ bill giữa hai người đó, không đụng tới nợ vay hay cặp khác.
 */
export async function recordBillPairPaymentSynced(from: string, to: string, period: Period, amount: Vnd): Promise<SyncedPayChange<RecordResult>> {
  const [bills, pays] = await Promise.all([loadBills(), loadPays()]);
  const pair = buildBillPairs(bills, pays, period).find((item) => item.key === billPairKey(from, to));
  if (!pair) throw new PayInputError('Không còn khoản nào phải thanh toán giữa hai người này.');
  if (pair.from !== from || pair.to !== to) throw new PayInputError('Khoản cần thanh toán đã thay đổi, hãy mở lại bảng thanh toán.');
  const check = checkPairPayment(pair.remaining, amount);
  if (!check.ok) throw new PayInputError(check.message);
  const draft = pairAmountDraft(pair, check.amount);
  if (!draft) return { value: NOTHING, syncFailed: false };
  await recordDrafts([draft]);
  return thenSync({ recorded: true, message: paymentMessage(draft) });
}

/**
 * Thanh toán một phần hoặc toàn bộ cho cặp `from` → `to` của một BILL GỘP (tập bill `billIds`): như `recordBillPairPaymentSynced` nhưng phạm vi là các bill
 * được chọn thay vì một kỳ. Số còn phải thanh toán tính lại từ dữ liệu hiện có ngay lúc ghi (`buildBillPairsFor`). Vẫn chỉ ghi ĐÚNG MỘT khoản trả sổ bill giữa hai
 * người đó, kèm nhãn `MERGED_PAY_LABEL` và danh sách bill của cặp trong số được chọn (`bills`): khoản trả CHỈ trừ vào các khoản "from phải chuyển cho to" của những bill đó, bill cũ
 * trước, bill mới sau (xem `allocateBillPayments`), không tràn sang bill cũ hơn không được chọn.
 */
export async function recordMergedPaymentSynced(from: string, to: string, billIds: readonly string[], amount: Vnd): Promise<SyncedPayChange<RecordResult>> {
  const [bills, pays] = await Promise.all([loadBills(), loadPays()]);
  const pair = buildBillPairsFor(bills, pays, billIds).find((item) => item.key === billPairKey(from, to));
  if (!pair) throw new PayInputError('Không còn khoản nào phải thanh toán giữa hai người này.');
  if (pair.from !== from || pair.to !== to) throw new PayInputError('Khoản cần thanh toán đã thay đổi, hãy mở lại bảng thanh toán.');
  const check = checkPairPayment(pair.remaining, amount);
  if (!check.ok) throw new PayInputError(check.message);
  const base = pairAmountDraft(pair, check.amount);
  if (!base) return { value: NOTHING, syncFailed: false };
  const draft = { ...base, lbl: MERGED_PAY_LABEL, bills: [...pair.billIds] };
  await recordDrafts([draft]);
  return thenSync({ recorded: true, message: paymentMessage(draft) });
}export interface TransferInput {
  date: string;
  note: string;
  from: string;
  to: string;
  amt: Vnd;
  /** 'vay' (Chuyển tiền) | 'billpay' (Trả bill). */
  kind: 'vay' | 'billpay';
  /** Mã ảnh đính kèm. */
  ph?: readonly string[];
}

/** Form "Ghi nhận": thêm một khoản chuyển tiền / trả bill. Khoản có "Tôi" ở một đầu luôn là một dòng riêng (không gộp); chỉ khoản giữa hai người khác "Tôi" giống hệt khoản đã có (cùng ngày, người, loại, ghi chú) mới được cộng vào đó. */
export async function addTransferSynced(input: TransferInput): Promise<SyncedPayChange<string>> {
  const pay: Pay = { id: newBillId(), createdAt: Date.now(), date: input.date, note: input.note.trim(), from: input.from, to: input.to, amt: input.amt, kind: input.kind, ...(input.ph && input.ph.length > 0 ? { ph: [...input.ph] } : {}) };
  await appendPays([pay]);
  return thenSync(pay.id);
}

/** Form "Lưu thay đổi": sửa một khoản (xem `updatePay`; khoản đang sửa không bị gộp với khoản khác). */
export async function updateTransferSynced(id: string, patch: PayPatch): Promise<SyncedPayChange<boolean>> {
  return thenSync(await updatePay(id, { ...patch, note: patch.note.trim() }));
}

/** Sửa một nhóm khoản trả bill hiển thị chung: chỉ đổi ghi chú nếu không đổi gì khác, ngược lại thay cả nhóm bằng một khoản. */
export async function updatePayGroupSynced(
  ids: readonly string[],
  original: { date: string; from: string; to: string; amt: Vnd },
  patch: { date: string; note: string; from: string; to: string; amt: Vnd },
): Promise<SyncedPayChange<boolean>> {
  const unchanged = Math.abs(patch.amt - original.amt) < 0.5 && patch.from === original.from && patch.to === original.to && patch.date === original.date;
  if (unchanged) return thenSync((await setPayNotes(ids, patch.note.trim())) > 0);
  const pays = await loadPays();
  const billIds = [...new Set(pays.filter((pay) => ids.includes(pay.id)).flatMap((pay) => pay.bills ?? (pay.bill ? [pay.bill] : [])))];
  const replacement: Pay = {
    id: newBillId(),
    createdAt: Date.now(),
    date: patch.date,
    note: patch.note.trim(),
    from: patch.from,
    to: patch.to,
    amt: patch.amt,
    kind: 'repay',
    bills: billIds,
    lbl: 'Thanh toán bill',
  };
  return thenSync(await replacePayGroup(ids, replacement));
}

/** Các phần "Thanh toán một phần" theo khoản đã tích: nợ bill (`key` = mã bill, chiều `from` → `to`) và / hoặc nợ vay với `name` (`key` = mã khoản vay). Đã xếp khoản lớn trước. */
export interface PickedParts {
  bill?: { from: string; to: string; parts: readonly PayPart[] };
  loan?: { name: string; parts: readonly PayPart[]; titles: readonly string[] };
}

/**
 * Ghi "Thanh toán một phần" theo khoản đã tích, mọi phần trong MỘT lần lưu. Mỗi phần nợ bill là một khoản trả chỉ trừ vào đúng bill đó; nợ vay là một khoản trả ghi đích danh các khoản
 * (trừ theo thứ tự đưa vào). Kiểm tra lại số còn phải trả của từng khoản ngay lúc ghi: có khoản không còn đủ thì ném `PayInputError` và không ghi gì.
 */
export async function recordPickedPartsSynced(input: PickedParts): Promise<SyncedPayChange<RecordResult>> {
  const [bills, pays] = await Promise.all([loadBills(), loadPays()]);
  const changed = () => new PayInputError('Khoản cần thanh toán đã thay đổi, hãy mở lại bảng thanh toán.');
  const drafts: PayDraft[] = [];
  const messages: PayDraft[] = [];
  if (input.bill?.parts.length) {
    const { from, to, parts } = input.bill;
    const statuses = billTransferStatuses(bills, pays);
    for (const part of parts) {
      const remaining = (statuses.get(part.key) ?? []).filter((item) => item.from === from && item.to === to).reduce((sum, item) => sum + item.remaining, 0);
      const check = checkPairPayment(remaining, part.amount);
      if (!check.ok) throw changed();
      drafts.push({ kind: 'billpay', from, to, amt: check.amount, lbl: MERGED_PAY_LABEL, bills: [part.key] });
    }
    messages.push({ kind: 'billpay', from, to, amt: drafts.reduce((sum, draft) => sum + draft.amt, 0) });
  }
  if (input.loan?.parts.length) {
    const { name, parts, titles } = input.loan;
    const events = debtEvents(bills, pays);
    const debt = personLedger(events, name);
    const views = loanLineViews(loanLines(events, name), debt.loan);
    for (const part of parts) {
      const view = views.find((item) => item.kind === 'debt' && item.line.id === part.key);
      if (!view || part.amount > view.remaining) throw changed();
    }
    const base = paymentDraft(debt, 'loan', parts.reduce((sum, part) => sum + part.amount, 0));
    if (!base) throw changed();
    const draft = { ...base, note: `Trả: ${titles.join(', ')}`, lbl: LOAN_PICK_LABEL, bills: parts.map((part) => part.key) };
    drafts.push(draft);
    messages.push(draft);
  }
  if (!drafts.length) return { value: NOTHING, syncFailed: false };
  await recordDrafts(drafts);
  return thenSync({ recorded: true, message: debtPaymentMessage(messages) });
}

/** Xoá khoản trả (hoặc cả nhóm hiển thị chung; khoản thuộc một lần chuyển nợ bill thì xoá cả lần đó); khoản chi cá nhân liên kết bị dọn trong bước đồng bộ. */
export async function deletePaySynced(ids: readonly string[]): Promise<SyncedPayChange<number>> {
  const pays = await loadPays();
  return thenSync(await deletePays(withTransferPartners(pays, ids)));
}

/**
 * "Chuyển nợ bill" trong một bill / bill gộp (`billIds`): khoản "`via` nợ `creditor`" được chuyển sang `debtor` (đang nợ `via`) với số tiền `amount`. KHÔNG phải thanh toán. Chỉ sổ bill;
 * hai bản ghi chỉ trừ vào các bill của từng khoản trong phạm vi đó (bill cũ trước).
 * Số tối đa tính lại từ dữ liệu hiện có ngay lúc ghi (số nhỏ hơn giữa hai khoản còn phải thanh toán); không hợp lệ thì ném `PayInputError` và không ghi gì.
 * Ghi HAI bản ghi `kind:'dt'` trong MỘT lần lưu, cùng mã nhóm và ghi chú (xem `debtTransferDrafts`, `transferBills`).
 */
export async function transferBillDebtSynced(debtor: string, via: string, creditor: string, billIds: readonly string[], amount: Vnd): Promise<SyncedPayChange<RecordResult>> {
  const [bills, pays] = await Promise.all([loadBills(), loadPays()]);
  const option = debtTransferOptions(buildBillPairsFor(bills, pays, billIds)).find((item) => item.debtor === debtor && item.via === via && item.creditor === creditor);
  if (!option) throw new PayInputError('Khoản nợ đã thay đổi, hãy mở lại bảng chuyển nợ.');
  const check = checkPairPayment(option.max, amount);
  if (!check.ok) throw new PayInputError(check.message);
  const drafts = debtTransferDrafts(debtor, via, creditor, check.amount, option);
  if (!drafts.length) return { value: NOTHING, syncFailed: false };
  const now = Date.now();
  const group = newDebtTransferGroupId(now);
  const created = finalizeNewPays(drafts, { now, today: todayStr(), newId: () => newBillId() }).map((pay) => ({ ...pay, grp: group }));
  await appendPays(created);
  return thenSync({ recorded: true, message: `Đã chuyển nợ ${spokenName(via)} → ${spokenName(debtor)} ${formatVnd(check.amount)}` });
}
