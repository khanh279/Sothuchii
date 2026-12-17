import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

const IOS = Platform.OS === 'ios';

/**
 * Chiều cao bàn phím đang che đáy màn hình (0 khi ẩn). Native: sự kiện của `Keyboard`; web: phần `visualViewport` bị thu lại so với cửa sổ
 * (trình duyệt điện thoại không báo sự kiện bàn phím).
 */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (Platform.OS === 'web') {
      const viewport = typeof window === 'undefined' ? null : window.visualViewport;
      if (!viewport) return;
      const update = () => setHeight(Math.max(0, Math.round(window.innerHeight - viewport.height)));
      viewport.addEventListener('resize', update);
      return () => viewport.removeEventListener('resize', update);
    }
    const show = Keyboard.addListener(IOS ? 'keyboardWillShow' : 'keyboardDidShow', (event) => setHeight(event.endCoordinates.height));
    const hide = Keyboard.addListener(IOS ? 'keyboardWillHide' : 'keyboardDidHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}
