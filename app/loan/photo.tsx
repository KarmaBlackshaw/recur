import React from "react";
import { Alert, Image, TouchableOpacity } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import Feather from "@expo/vector-icons/Feather";
import { useLoans } from "@/context/LoanContext";
import { AppFormHeader } from "@/components/ui/AppFormHeader";
import { colors } from "@/constants/theme";
import { alertFailure } from "@/utils/accounts/alertFailure";
import { resolveLoanPhoto } from "@/utils/loanPhotos/resolveLoanPhoto";

export default function LoanPhotoScreen() {
  const { id, name } = useLocalSearchParams<{ id: string; name: string }>();
  const loans = useLoans();
  const loan = loans.loans.find((l) => l.id === id);

  function confirmRemove() {
    Alert.alert("Remove photo?", "It's deleted from this loan.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: async () => {
          try {
            await loans.removePhoto(id, name);
            router.back();
          } catch (error) {
            console.error(error);
            alertFailure("Remove failed", error);
          }
        },
      },
    ]);
  }

  return (
    <SafeAreaView className="flex-1 bg-background">
      <AppFormHeader
        title={loan?.borrower ?? "Photo"}
        right={
          <TouchableOpacity
            onPress={confirmRemove}
            className="w-11 h-11 items-center justify-center"
            testID="loan-photo-remove"
            accessibilityRole="button"
            accessibilityLabel="Remove photo"
          >
            <Feather name="trash-2" size={20} color={colors.overdue} />
          </TouchableOpacity>
        }
      />
      <Image source={{ uri: resolveLoanPhoto(name) }} className="flex-1" resizeMode="contain" />
    </SafeAreaView>
  );
}
