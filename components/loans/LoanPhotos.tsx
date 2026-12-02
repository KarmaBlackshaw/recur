import React, { useState } from "react";
import { ActivityIndicator, Image, ScrollView, TouchableOpacity } from "react-native";
import { router } from "expo-router";
import Feather from "@expo/vector-icons/Feather";
import { useLoans } from "@/context/LoanContext";
import { AppLabel } from "@/components/ui/AppLabel";
import { colors } from "@/constants/theme";
import { alertFailure } from "@/utils/accounts/alertFailure";
import { pickImage } from "@/utils/systemScreens";
import { resolveLoanPhoto } from "@/utils/loanPhotos/resolveLoanPhoto";
import type { Loan } from "@/types";

interface Props {
  loan: Loan;
}

export function LoanPhotos({ loan }: Props) {
  const loans = useLoans();
  const [isSaving, setIsSaving] = useState(false);

  async function addPhotos() {
    const result = await pickImage({ mediaTypes: ["images"], allowsMultipleSelection: true, quality: 0.7 });
    if (result.canceled) {
      return;
    }
    setIsSaving(true);
    try {
      await loans.addPhotos(loan.id, result.assets.map(({ uri }) => uri));
    } catch (error) {
      console.error(error);
      alertFailure("Couldn't add photos", error);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <>
      <AppLabel className="px-5 mt-6">Photos</AppLabel>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="grow-0 shrink-0"
        contentContainerClassName="gap-2 px-5"
      >
        {loan.photos.map((name, index) => (
          <TouchableOpacity
            key={name}
            onPress={() => router.push({ pathname: "/loan/photo", params: { id: loan.id, name } })}
            testID={`loan-photo-${index}`}
            accessibilityRole="imagebutton"
            accessibilityLabel={`Photo ${index + 1} of ${loan.photos.length}`}
          >
            <Image source={{ uri: resolveLoanPhoto(name) }} className="size-[72px] rounded-xl bg-surface" />
          </TouchableOpacity>
        ))}
        <TouchableOpacity
          onPress={addPhotos}
          disabled={isSaving}
          className="size-[72px] rounded-xl border border-dashed border-border items-center justify-center"
          testID="loan-photo-add"
          accessibilityRole="button"
          accessibilityLabel="Add photo"
        >
          {isSaving ? (
            <ActivityIndicator color={colors.secondary} />
          ) : (
            <Feather name="image" size={20} color={colors.textMuted} />
          )}
        </TouchableOpacity>
      </ScrollView>
    </>
  );
}
