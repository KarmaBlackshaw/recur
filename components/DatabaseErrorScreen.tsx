import React, { useEffect } from "react";
import { BackHandler, View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { AppText } from "@/components/ui/AppText";
import { AppButton } from "@/components/ui/AppButton";
import { colors } from "@/constants/theme";

interface DatabaseErrorScreenProps {
  isRetrying: boolean;
  onRetry: () => void;
}

export function DatabaseErrorScreen({ isRetrying, onRetry }: DatabaseErrorScreenProps) {
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      BackHandler.exitApp();
      return true;
    });
    return () => subscription.remove();
  }, []);

  return (
    <View className="flex-1 bg-background items-center justify-center px-8" testID="database-error-screen">
      <View className="w-16 h-16 rounded-full bg-overdue/15 items-center justify-center mb-5">
        <Feather name="alert-triangle" size={26} color={colors.overdue} />
      </View>
      <AppText variant="title" className="mb-2 text-center" testID="database-error-title">
        Recur couldn't start
      </AppText>
      <AppText variant="body" className="text-textSecondary text-sm text-center mb-8" testID="database-error-body">
        Your data couldn't be opened. Try again, or close and reopen Recur.
      </AppText>
      <AppButton
        label="Try again"
        className="self-stretch"
        loading={isRetrying}
        onPress={onRetry}
        testID="database-error-retry"
      />
    </View>
  );
}
