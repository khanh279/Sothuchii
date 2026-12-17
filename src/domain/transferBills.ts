/**
 * Khoản nợ sinh ra từ "Chuyển nợ bill" (hàm thuần). Một lần chuyển nợ ghi HAI bản ghi `kind:'dt'` cùng mã nhóm `grp` (không phải thanh toán):
 *   1. X → Y: khoản "X nợ Y" giảm x;   2. Y → Z: khoản "Y nợ Z" giảm x.
 * Khoản nợ MỚI "X nợ Z x" không lưu riêng mà suy ra từ nhóm này thành một bill ảo (`transferBills`), để mọi nơi tính nợ bill (phân bổ, cặp cần thanh toán, sổ nợ)
 * thấy nó như một khoản bill bình thường: X trả Z được trừ dần vào đúng khoản này. Bill ảo không nằm trong danh sách bill, không có phần chi của "Tôi" nên không sinh chi tiêu cá nhân.
 */

import { BILL_OWNER_NAME } from '@/domain/bills';
import type { Bill } from '@/types/bill';
import type { Pay } from '@/types/pay';

/** Loại bản ghi của một lần chuyển nợ bill. */
export const DEBT_TRANSFER_KIND = 'dt';

/** Khoản trả thuộc một lần chuyển nợ bill. */
export const isDebtTransferPay = (pay: Pick<Pay, 'kind'>): boolean => pay.kind === DEBT_TRANSFER_KIND;

/** Tiền tố mã của bill ảo. */
const TRANSFER_BILL_PREFIX = 'dt:';

/** Tên hiển thị trong câu: "Tôi" viết thường ("B nợ tôi"), người khác giữ nguyên. */
export const spokenName = (name: string, owner: string = BILL_OWNER_NAME): string => (name === owner ? 'tôi' : name);

/** Câu ngắn của một lần chuyển nợ: "An nợ tôi thay Bình" (An nhận khoản Bình đang nợ tôi). */
export const transferPhrase = (debtor: string, via: string, creditor: string, owner: string = BILL_OWNER_NAME): string => `${debtor} nợ ${spokenName(creditor, owner)} thay ${spokenName(via, owner)}`;

/** Các bill ảo của mọi lần chuyển nợ (mỗi nhóm đủ hai bản ghi): "Z nhận X x", tức X nợ Z x. */
export function transferBills(pays: readonly Pay[]): Bill[] {
  const groups = new Map<string, Pay[]>();
  for (const pay of pays) {
    if (!isDebtTransferPay(pay) || !pay.grp || !((+pay.amt || 0) > 0)) continue;
    const list = groups.get(pay.grp) ?? [];
    list.push(pay);
    groups.set(pay.grp, list);
  }
  const bills: Bill[] = [];
  for (const [grp, list] of groups) {
    if (list.length < 2) continue;
    const [first, second] = [...list].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    const debtor = first.from.trim();
    const via = first.to.trim();
    const creditor = second.to.trim();
    const amount = Math.min(+first.amt || 0, +second.amt || 0);
    if (!debtor || !creditor || debtor === creditor || !(amount > 0)) continue;
    bills.push({
      id: `${TRANSFER_BILL_PREFIX}${grp}`,
      title: `Nợ chuyển từ ${spokenName(via)}`,
      date: second.date,
      createdAt: Math.min(first.createdAt || 0, second.createdAt || 0),
      cat: 'other',
      people: [
        { name: creditor, paid: amount, fix: 0 },
        { name: debtor, paid: 0, fix: amount },
      ],
    });
  }
  return bills;
}

/** Liên kết của khoản nợ mới với bill gốc: `bills` là các bill có khoản "B nợ C" đã được chuyển đi (để hiện khoản nợ mới ngay trong những bill đó). */
export interface TransferLink {
  /** Mã bill ảo. */
  id: string;
  title: string;
  bills: string[];
}

/** Các lần chuyển nợ kèm bill gốc của khoản được chuyển (bản ghi thứ hai của nhóm, `bills`). */
export function transferLinks(pays: readonly Pay[]): TransferLink[] {
  const virtual = new Map(transferBills(pays).map((bill) => [bill.id, bill]));
  const second = new Map<string, Pay>();
  for (const pay of pays) {
    if (!isDebtTransferPay(pay) || !pay.grp) continue;
    const current = second.get(pay.grp);
    if (!current || (pay.createdAt || 0) > (current.createdAt || 0)) second.set(pay.grp, pay);
  }
  const links: TransferLink[] = [];
  for (const [grp, pay] of second) {
    const bill = virtual.get(`${TRANSFER_BILL_PREFIX}${grp}`);
    if (bill) links.push({ id: bill.id, title: bill.title, bills: [...(pay.bills ?? [])] });
  }
  return links;
}

/** Danh sách bill kèm các bill ảo của chuyển nợ (không trùng nếu đã có sẵn); không có chuyển nợ thì trả đúng danh sách đã nhận. */
export function withTransferBills(bills: readonly Bill[], pays: readonly Pay[]): readonly Bill[] {
  const extra = transferBills(pays).filter((bill) => !bills.some((item) => item.id === bill.id));
  return extra.length ? [...bills, ...extra] : bills;
}

/** Bill ảo của chuyển nợ (không sửa / xoá / mở như bill thật). */
export const isTransferBillId = (id: string): boolean => id.startsWith(TRANSFER_BILL_PREFIX);

/** Mã nhóm chuyển nợ của một bill ảo ("" nếu không phải bill ảo). */
export const transferGroupOf = (id: string): string => (isTransferBillId(id) ? id.slice(TRANSFER_BILL_PREFIX.length) : '');

/** Phạm vi bill kèm các bill ảo (khoản nợ mới) của những lần chuyển nợ từ chính các bill đó: khoản nợ mới nằm cùng bill gốc nên cùng được tính, hiển thị và thanh toán. */
export function withTransferIds(pays: readonly Pay[], ids: readonly string[]): string[] {
  const extra = transferLinks(pays)
    .filter((link) => link.bills.some((id) => ids.includes(id)) && !ids.includes(link.id))
    .map((link) => link.id);
  return extra.length ? [...ids, ...extra] : [...ids];
}

/** Chi tiết một lần chuyển nợ (từ nhóm bản ghi `dt`): khoản "via nợ creditor" chuyển sang `debtor`. */
export interface TransferRecord {
  grp: string;
  /** Mã một bản ghi trong nhóm (xoá bản ghi này là xoá cả nhóm). */
  payId: string;
  date: string;
  note: string;
  amount: number;
  debtor: string;
  via: string;
  creditor: string;
  /** Bill của khoản `debtor` → `via` và khoản `via` → `creditor` đã bị trừ. */
  debtorBills: string[];
  viaBills: string[];
}

export function transferRecord(pays: readonly Pay[], grp: string): TransferRecord | null {
  const list = pays.filter((pay) => isDebtTransferPay(pay) && pay.grp === grp).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  if (list.length < 2) return null;
  const [first, second] = list;
  return {
    grp,
    payId: first.id,
    date: first.date,
    note: first.note,
    amount: Math.min(+first.amt || 0, +second.amt || 0),
    debtor: first.from.trim(),
    via: first.to.trim(),
    creditor: second.to.trim(),
    debtorBills: [...(first.bills ?? [])],
    viaBills: [...(second.bills ?? [])],
  };
}
