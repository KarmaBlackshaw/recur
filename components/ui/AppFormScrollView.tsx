import React, {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  ScrollView,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
  type ScrollViewProps,
  type ViewInstance,
} from "react-native";

// Room kept between a revealed node's bottom and the keyboard (or the end of the scroll area).
const REVEAL_MARGIN = 16;

export type TFormReveal = {
  // Scrolls the least needed to show node's bottom + 16dp inside the viewport, now and again on each later
  // keyboardDidShow / revealPinned, until the returned release() runs. No provider -> no-op returning a no-op release.
  reveal: (node: ViewInstance | null) => () => void;
};

// Fits both ScrollViewInstance and gorhom's BottomSheetScrollViewMethods.
export type TRevealScroll = { scrollTo: (options: { y: number; animated?: boolean }) => void };

type TRevealScopeInput = {
  scrollRef: RefObject<TRevealScroll | null>;
  // Window y where the visible scroll area ends, read per reveal.
  viewportBottom: (done: (windowY: number) => void) => void;
};

type TRevealScope = {
  reveal: TFormReveal;
  trackOffset: (y: number) => void;
  revealPinned: () => void;
};

const releaseNothing = (): void => {};

const NO_REVEAL: TFormReveal = { reveal: () => releaseNothing };

const FormRevealContext = createContext<TFormReveal>(NO_REVEAL);

export function useFormReveal(): TFormReveal {
  return useContext(FormRevealContext);
}

export function FormRevealScope({ value, children }: { value: TFormReveal; children: ReactNode }): React.JSX.Element {
  return <FormRevealContext.Provider value={value}>{children}</FormRevealContext.Provider>;
}

// Offset and pin live in refs: a scroll event never re-renders the form.
export function useFormRevealScope({ scrollRef, viewportBottom }: TRevealScopeInput): TRevealScope {
  const offsetRef = useRef(0);
  const pinnedRef = useRef<ViewInstance | null>(null);
  const viewportBottomRef = useRef(viewportBottom);

  useEffect(() => {
    viewportBottomRef.current = viewportBottom;
  }, [viewportBottom]);

  const revealNode = useCallback(
    (node: ViewInstance) => {
      node.measureInWindow((x, y, width, height) => {
        // Released (or replaced) while measuring: a released pin never scrolls.
        if (pinnedRef.current !== node) {
          return;
        }
        viewportBottomRef.current((windowY) => {
          const delta = y + height + REVEAL_MARGIN - windowY;
          if (delta > 0) {
            scrollRef.current?.scrollTo({ y: offsetRef.current + delta, animated: true });
          }
        });
      });
    },
    [scrollRef]
  );

  const revealPinned = useCallback(() => {
    const node = pinnedRef.current;
    if (node) {
      revealNode(node);
    }
  }, [revealNode]);

  const trackOffset = useCallback((y: number) => {
    offsetRef.current = y;
  }, []);

  const reveal = useMemo<TFormReveal>(
    () => ({
      reveal: (node) => {
        pinnedRef.current = node;
        if (!node) {
          return releaseNothing;
        }
        revealNode(node);
        return () => {
          if (pinnedRef.current === node) {
            pinnedRef.current = null;
          }
        };
      },
    }),
    [revealNode]
  );

  // The keyboard rising after the pin: re-reveal once the frame has its new size.
  useEffect(() => {
    let frame: number | null = null;
    const subscription = Keyboard.addListener("keyboardDidShow", () => {
      frame = requestAnimationFrame(revealPinned);
    });
    return () => {
      subscription.remove();
      if (frame !== null) {
        cancelAnimationFrame(frame);
      }
    };
  }, [revealPinned]);

  return { reveal, trackOffset, revealPinned };
}

// Android runs edge-to-edge, so the window no longer resizes for the keyboard; padding keeps the focused field reachable.
export const AppFormScrollView = forwardRef<ScrollViewInstance, ScrollViewProps>(function AppFormScrollView(
  { onScroll, onLayout, scrollEventThrottle, ...props },
  ref
) {
  const innerRef = useRef<ScrollViewInstance | null>(null);

  const setRef = useCallback(
    (instance: ScrollViewInstance | null) => {
      innerRef.current = instance;
      if (typeof ref === "function") {
        ref(instance);
      } else if (ref) {
        ref.current = instance;
      }
    },
    [ref]
  );

  // The KAV padding already ends the ScrollView at the keyboard's top.
  const viewportBottom = useCallback((done: (windowY: number) => void) => {
    innerRef.current?.measureInWindow((x, y, width, height) => done(y + height));
  }, []);

  const { reveal, trackOffset, revealPinned } = useFormRevealScope({ scrollRef: innerRef, viewportBottom });

  const handleScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    trackOffset(e.nativeEvent.contentOffset.y);
    onScroll?.(e);
  };

  // Fires when the KAV padding shrinks the ScrollView as the keyboard rises.
  const handleLayout = (e: LayoutChangeEvent) => {
    revealPinned();
    onLayout?.(e);
  };

  return (
    <KeyboardAvoidingView behavior="padding" className="flex-1">
      <FormRevealScope value={reveal}>
        <ScrollView
          ref={setRef}
          {...props}
          scrollEventThrottle={scrollEventThrottle ?? 16}
          onScroll={handleScroll}
          onLayout={handleLayout}
        />
      </FormRevealScope>
    </KeyboardAvoidingView>
  );
});
