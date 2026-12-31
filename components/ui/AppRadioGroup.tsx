import React from "react";
import { View, TouchableOpacity } from "react-native";
import { AppText } from "@/components/ui/AppText";
import { AppLabel } from "@/components/ui/AppLabel";
import { AppFieldError } from "@/components/ui/AppFieldError";
import type { TOption } from "@/types";

interface AppRadioGroupProps<T extends string> {
  label?: string;
  options: TOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
  // Options dim and ignore presses; the selected one stays highlighted.
  isDisabled?: boolean;
  caption?: string;
  // Replaces the caption, never both.
  error?: string;
}

export function AppRadioGroup<T extends string>({
  label,
  options,
  value,
  onChange,
  className = "",
  isDisabled = false,
  caption,
  error,
}: AppRadioGroupProps<T>) {
  return (
    <View className={`${label ? "" : "mt-3"} ${className}`}>
      {label && (
        <AppLabel>
          {label}
        </AppLabel>
      )}
      <View
        className="flex-row flex-wrap gap-2 mb-1"
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
      >
        {options.map((opt) => {
          const isSelected = value === opt.value;
          return (
            <TouchableOpacity
              key={opt.value}
              className={`items-center justify-center min-h-[44px] px-6 rounded-2xl border ${
                isSelected ? "bg-primary/15 border-primary" : "bg-surface border-border"
              }${isDisabled ? " opacity-60" : ""}`}
              onPress={() => onChange(opt.value)}
              disabled={isDisabled}
              testID={`radio-option-${opt.value}`}
              accessibilityRole="radio"
              accessibilityLabel={opt.label}
              accessibilityState={{ selected: isSelected, checked: isSelected }}
            >
              <AppText
                variant="body-bold"
                className={`text-sm ${isSelected ? "text-secondary" : "text-textPrimary"}`}
              >
                {opt.label}
              </AppText>
            </TouchableOpacity>
          );
        })}
      </View>
      {error ? (
        <View className="px-1 mt-1">
          <AppFieldError message={error} />
        </View>
      ) : caption ? (
        <AppText variant="caption" className="px-1 mb-2">{caption}</AppText>
      ) : null}
    </View>
  );
}
