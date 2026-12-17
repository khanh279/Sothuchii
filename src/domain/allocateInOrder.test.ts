import { allocateInOrder } from './allocateInOrder';

// DỮ LIỆU MẪU do tôi tự tạo; KHÔNG phải dữ liệu thật của người dùng. Tiền: ĐỒNG.
const picked = [
  { key: 'a', amount: 30_000 },
  { key: 'b', amount: 50_000 },
  { key: 'c', amount: 20_000 },
];

describe('allocateInOrder', () => {
  it('khoản tích trước trả hết, khoản tích sau cùng nhận phần còn lại', () => {
    expect(allocateInOrder(picked, 60_000)).toEqual([
      { key: 'a', amount: 30_000 },
      { key: 'b', amount: 30_000 },
    ]);
  });

  it('đủ tổng thì trả hết; không có tiền thì không có phần nào', () => {
    expect(allocateInOrder(picked, 100_000).map((part) => part.amount)).toEqual([30_000, 50_000, 20_000]);
    expect(allocateInOrder(picked, 0)).toEqual([]);
  });
});
