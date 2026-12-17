import { splitLargestFirst } from './splitPayment';

// DỮ LIỆU MẪU do tôi tự tạo; KHÔNG phải dữ liệu thật của người dùng. Tiền: ĐỒNG.
const items = [
  { key: 'a', amount: 30_000 },
  { key: 'b', amount: 50_000 },
  { key: 'c', amount: 20_000 },
];

describe('splitLargestFirst', () => {
  it('trả hết khoản lớn nhất trước, phần còn lại sang khoản kế', () => {
    expect(splitLargestFirst(items, 70_000)).toEqual([
      { key: 'b', amount: 50_000 },
      { key: 'a', amount: 20_000 },
    ]);
  });

  it('số tiền nhỏ chỉ vào khoản lớn nhất; đủ tổng thì trả hết mọi khoản', () => {
    expect(splitLargestFirst(items, 10_000)).toEqual([{ key: 'b', amount: 10_000 }]);
    expect(splitLargestFirst(items, 100_000).map((part) => part.amount)).toEqual([50_000, 30_000, 20_000]);
  });

  it('bằng nhau thì giữ thứ tự đưa vào; không có tiền thì không có phần nào', () => {
    expect(
      splitLargestFirst(
        [
          { key: 'cu', amount: 10_000 },
          { key: 'moi', amount: 10_000 },
        ],
        10_000,
      ),
    ).toEqual([{ key: 'cu', amount: 10_000 }]);
    expect(splitLargestFirst(items, 0)).toEqual([]);
  });
});
