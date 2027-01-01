// components/ui/AppBottomSheet.tsx
import React, { forwardRef, useCallback, useEffect, useRef, useState } from "react";
import { View, TouchableOpacity, Keyboard, BackHandler, Platform, useWindowDimensions } from "react-native";
import {
  BottomSheetModal,
  BottomSheetScrollView,
  BottomSheetView,
  BottomSheetBackdrop,
  type BottomSheetBackdropProps,
  type BottomSheetModalProps,
  type BottomSheetScrollViewMethods,
} from "@gorhom/bottom-sheet";
import Feather from "@expo/vector-icons/Feather";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/ui/AppText";
import { FormRevealScope, useFormRevealScope } from "@/components/ui/AppFormScrollView";
import { colors } from "@/constants/theme";

export interface AppBottomSheetRef {
  present: () => void;
  // A write that changes what the sheet shows runs in afterDismiss, once the sheet has closed: mid-close, gorhom 5.2.14
  // leaves a ghost portal and the next present() does nothing.
  dismiss: (afterDismiss?: () => void) => void;
}

// Actions the opener adds under a sheet's own buttons, for that opening only.
export type SheetFooter = (dismiss: () => void) => React.ReactNode;

const DEFAULT_SNAP_POINTS = ["60%", "85%"];

// No fixed snap points: the sheet sizes to its content.
export const CONTENT_HEIGHT_SNAP: string[] = [];

type Props = Omit<BottomSheetModalProps, "children"> & {
  title: string;
  action?: React.ReactNode;
  scrollable?: boolean;
  children: React.ReactNode;
};

export const AppBottomSheet = forwardRef<AppBottomSheetRef, Props>(function AppBottomSheet(
  { title, action, scrollable, children, snapPoints = DEFAULT_SNAP_POINTS, onDismiss, topInset, ...sheetProps },
  ref
) {
  const sheetRef = useRef<BottomSheetModal>(null);
  const afterDismissRef = useRef<(() => void) | null>(null);
  const [isPresented, setIsPresented] = useState(false);
  const { top, bottom } = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const scrollRef = useRef<BottomSheetScrollViewMethods>(null);
  // With the keyboard up gorhom clamps a tall sheet at position 0, so its lower part sits under the keyboard while the
  // scroll frame keeps its height: the visible area ends at the keyboard's top, not at the frame's bottom.
  const viewportBottom = useCallback(
    (done: (windowY: number) => void) => {
      const keyboardTop = Platform.OS === "web" ? undefined : Keyboard.metrics()?.screenY;
      done(keyboardTop ?? height - bottom);
    },
    [height, bottom]
  );
  const { reveal, trackOffset } = useFormRevealScope({ scrollRef, viewportBottom });

  const runAfterDismiss = useCallback(() => {
    const afterDismiss = afterDismissRef.current;
    afterDismissRef.current = null;
    afterDismiss?.();
  }, []);

  const handleDismiss = useCallback(() => {
    setIsPresented(false);
    onDismiss?.();
    runAfterDismiss();
  }, [onDismiss, runAfterDismiss]);

  // gorhom only hides the keyboard on a drag. Closed any other way with it up, Android hands focus to an input behind
  // the sheet and the keyboard stays.
  const dismissSheet = useCallback(() => {
    Keyboard.dismiss();
    sheetRef.current?.dismiss();
  }, []);

  // Registered on present, so a sheet stacked on top handles Back first.
  useEffect(() => {
    if (!isPresented) {
      return;
    }
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      dismissSheet();
      return true;
    });
    return () => subscription.remove();
  }, [isPresented, dismissSheet]);

  React.useImperativeHandle(ref, () => ({
    present: () => {
      runAfterDismiss();
      Keyboard.dismiss();
      setIsPresented(true);
      sheetRef.current?.present();
    },
    dismiss: (afterDismiss) => {
      if (afterDismiss) {
        afterDismissRef.current = afterDismiss;
      }
      dismissSheet();
    },
  }));

  const renderBackdrop = useCallback(
    (props: BottomSheetBackdropProps) => (
      <BottomSheetBackdrop
        {...props}
        disappearsOnIndex={-1}
        appearsOnIndex={0}
        opacity={0.6}
        onPress={Keyboard.dismiss}
      />
    ),
    []
  );

  const header = (
    <View className="flex-row items-center justify-between mb-3 px-4">
      <AppText variant="title" accessibilityRole="header" className="shrink" numberOfLines={2}>
        {title}
      </AppText>
      <View className="flex-row gap-1">
        {action}
        <TouchableOpacity
          className="w-11 h-11 items-center justify-center"
          onPress={dismissSheet}
          accessibilityRole="button"
          accessibilityLabel="Close"
        >
          <Feather name="x" size={20} color={colors.textMuted} />
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <BottomSheetModal
      ref={sheetRef}
      snapPoints={snapPoints}
      // gorhom makes the sheet one accessible element by default, which hides every control inside it from
      // VoiceOver / TalkBack.
      accessible={false}
      // A picker opened from a sheet stacks over it. gorhom's default "switch" minimizes the sheet below to restore it
      // later, but in 5.2.14 onChange overwrites the minimizing status before onClose reads it, so it is dismissed.
      stackBehavior="push"
      backgroundStyle={{ backgroundColor: colors.surface }}
      handleIndicatorStyle={{ backgroundColor: "rgba(255,255,255,0.2)", width: 40 }}
      backdropComponent={renderBackdrop}
      onDismiss={handleDismiss}
      topInset={topInset ?? top}
      {...sheetProps}
    >
      {scrollable ? (
        <FormRevealScope value={reveal}>
          <BottomSheetScrollView
            ref={scrollRef}
            onScroll={(e) => trackOffset(e.nativeEvent.contentOffset.y)}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: bottom }}
          >
            {header}
            {children}
          </BottomSheetScrollView>
        </FormRevealScope>
      ) : (
        <BottomSheetView className="flex-1" style={{ paddingBottom: bottom }}>
          {header}
          {children}
        </BottomSheetView>
      )}
    </BottomSheetModal>
  );
});
