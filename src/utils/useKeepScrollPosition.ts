import { useCallback, useRef } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

/**
 * Keeps a list where the customer left it when they open another screen (product detail,
 * cart tab, …) and come back. Android can lose a list's scroll offset while its screen is
 * hidden, which sends the customer back to the top. The offset is saved when the screen
 * loses focus and put back when it regains focus — only if the list actually moved, and
 * never once the customer starts scrolling again.
 *
 * Usage: const keep = useKeepScrollPosition();
 *   <FlatList ref={keep.ref} onScroll={keep.onScroll} onScrollBeginDrag={keep.onScrollBeginDrag} scrollEventThrottle={16} … />
 */
export function useKeepScrollPosition() {
  const ref = useRef<any>(null);
  const offsetRef = useRef(0);
  const savedRef = useRef(0);
  const userScrolledRef = useRef(false);

  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    offsetRef.current = e.nativeEvent.contentOffset.y;
  }, []);

  const onScrollBeginDrag = useCallback(() => {
    userScrolledRef.current = true;
  }, []);

  useFocusEffect(
    useCallback(() => {
      userScrolledRef.current = false;
      const timers: ReturnType<typeof setTimeout>[] = [];

      if (savedRef.current > 0) {
        const restore = () => {
          const saved = savedRef.current; // read now: reset() may have cleared it (new search etc.)
          if (saved <= 0 || userScrolledRef.current) return;
          if (Math.abs(offsetRef.current - saved) <= 2) return; // still where it was
          ref.current?.scrollToOffset?.({ offset: saved, animated: false });
        };
        // A few tries: rows may still be measuring right after the screen is shown again
        [0, 120, 350].forEach(ms => timers.push(setTimeout(restore, ms)));
      }

      return () => {
        timers.forEach(clearTimeout);
        savedRef.current = offsetRef.current; // leaving the screen → remember the position
      };
    }, []),
  );

  /** Forget the saved position — call when the list gets new content (new search / category). */
  const reset = useCallback(() => {
    savedRef.current = 0;
  }, []);

  return { ref, onScroll, onScrollBeginDrag, reset };
}
