import { useEffect } from "react";
import { AppState } from "react-native";
import { useNavigation } from "expo-router";
import { useBoolean, type BooleanActions } from "@/utils/useBoolean";

// Amounts hide again once the app leaves the foreground or this navigator moves off routeName.
export function useHiddenAmounts(routeName: string, isInitiallyHidden = true): [boolean, BooleanActions] {
  const navigation = useNavigation();
  const [isHidden, actions] = useBoolean(isInitiallyHidden);
  const { setTrue: hide } = actions;

  useEffect(() => {
    const appStateSubscription = AppState.addEventListener("change", (status) => {
      if (status !== "active") {
        hide();
      }
    });
    const removeRouteListener = navigation.addListener("state", ({ data: { state } }) => {
      if (state.routes[state.index]?.name !== routeName) {
        hide();
      }
    });
    return () => {
      appStateSubscription.remove();
      removeRouteListener();
    };
  }, [navigation, routeName, hide]);

  return [isHidden, actions];
}
