import React from "react";
import { View } from "react-native";
import { Controller, type Control } from "react-hook-form";
import { AppTextInput } from "@/components/ui/AppTextInput";
import type { ExpenseFormValues } from "@/types";
import type { InstallmentDriver } from "@/utils/expenses/installments/linkInstallmentAmounts";

interface InstallmentAmountFieldsProps {
  control: Control<ExpenseFormValues>;
  driver: InstallmentDriver;
  onDriverChange: (driver: InstallmentDriver) => void;
  derivedCaption: string;
  isTotalDisabled?: boolean;
  totalError?: string;
  monthlyError?: string;
}

export function InstallmentAmountFields({
  control,
  driver,
  onDriverChange,
  derivedCaption,
  isTotalDisabled = false,
  totalError,
  monthlyError,
}: InstallmentAmountFieldsProps) {
  const isTotalDerived = driver === "monthly";
  const isMonthlyDerived = driver === "total";
  return (
    <View className="flex-row gap-3">
      <View className="flex-1">
        <Controller
          control={control}
          name="installmentTotal"
          render={({ field: { value, onChange, onBlur }, fieldState }) => (
            <AppTextInput
              label="Total (₱)"
              placeholder="0.00"
              isAmount
              isMuted={isTotalDerived || isTotalDisabled}
              editable={!isTotalDisabled}
              value={value ?? ""}
              onChangeText={(text) => {
                onChange(text);
                onDriverChange("total");
              }}
              onBlur={onBlur}
              error={fieldState.isTouched ? totalError : undefined}
              caption={isTotalDerived ? derivedCaption : undefined}
              testID="installment-total-input"
            />
          )}
        />
      </View>
      <View className="flex-1">
        <Controller
          control={control}
          name="installmentMonthly"
          render={({ field: { value, onChange, onBlur }, fieldState }) => (
            <AppTextInput
              label="Monthly (₱)"
              placeholder="0.00"
              isAmount
              isMuted={isMonthlyDerived || isTotalDisabled}
              editable={!isTotalDisabled}
              value={value ?? ""}
              onChangeText={(text) => {
                onChange(text);
                onDriverChange("monthly");
              }}
              onBlur={onBlur}
              error={fieldState.isTouched ? monthlyError : undefined}
              caption={isMonthlyDerived ? derivedCaption : undefined}
              testID="installment-monthly-input"
            />
          )}
        />
      </View>
    </View>
  );
}
