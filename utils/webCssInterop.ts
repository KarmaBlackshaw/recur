import { Platform } from "react-native";
import { cssInterop } from "nativewind";
import Animated from "react-native-reanimated";
import {
  BottomSheetFlatList,
  BottomSheetScrollView,
  BottomSheetSectionList,
  BottomSheetTextInput,
  BottomSheetView,
} from "@gorhom/bottom-sheet";

// On web Metro loads reanimated's and gorhom's precompiled builds, which skip NativeWind's JSX transform, so a
// `className` on their components is dropped unless the component is registered here. Native compiles their
// sources with the transform and needs nothing, so it registers nothing.
export function registerWebCssInterop(platform: string, register: typeof cssInterop): void {
  if (platform !== "web") {
    return;
  }

  register(Animated.View, { className: "style" });
  register(Animated.Text, { className: "style" });
  register(Animated.Image, { className: "style" });
  register(Animated.ScrollView, { className: "style", contentContainerClassName: "contentContainerStyle" });

  register(BottomSheetView, { className: "style" });
  // Mirrors css-interop's own TextInput mapping.
  register(BottomSheetTextInput, { className: { target: "style", nativeStyleToProp: { textAlign: true } } });
  register(BottomSheetScrollView, { className: "style", contentContainerClassName: "contentContainerStyle" });
  register(BottomSheetFlatList, { className: "style", contentContainerClassName: "contentContainerStyle" });
  register(BottomSheetSectionList, { className: "style", contentContainerClassName: "contentContainerStyle" });
}

registerWebCssInterop(Platform.OS, cssInterop);
