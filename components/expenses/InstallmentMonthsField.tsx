import React from "react";
import { Controller, type Control } from "react-hook-form";
import { AppRadioGroup } from "@/components/ui/AppRadioGroup";
import { AppTextInput } from "@/components/ui/AppTextInput";
import type { ExpenseFormValues, TOption } from "@/types";
import { MAX_PLAN_MONTHS, MIN_PLAN_MONTHS } from "@/utils/expenses/installments/planMonthBounds";

type MonthsChoice = NonNullable<ExpenseFormValues["installmentMonthsChoice"]>;

// Radio ids come from AppRadioGroup: radio-option-3 / -6 / -12 / -24 / -other.
const MONTHS_OPTIONS: TOption<MonthsChoice>[] = [
  { label: "3", value: "3" },
  { label: "6", value: "6" },
  { label: "12", value: "12" },
  { label: "24", value: "24" },
  { label: "Other", value: "other" },
];

// The typed month count's own range, shown under the Other input.
function otherMonthsError(value: string | undefined, choice: MonthsChoice | undefined): string | undefined {
  if (choice !== "other") {
    return undefined;
  }
  const months = Number(value);
  if (!/^\d+$/.test(value ?? "") || months < MIN_PLAN_MONTHS || months > MAX_PLAN_MONTHS) {
    return `Between ${MIN_PLAN_MONTHS} and ${MAX_PLAN_MONTHS} months`;
  }
  return undefined;
}

interface InstallmentMonthsFieldProps {
  control: Control<ExpenseFormValues>;
  isDisabled?: boolean;
  caption?: string;
  error?: string;
  // The plan-wide check (months against the billed ones, total against the months). It only keeps the form invalid;
  // its message shows through `error` and the amount fields.
  planError?: (values: ExpenseFormValues) => string | undefined;
}

export function InstallmentMonthsField({ control, isDisabled = false, caption, error, planError }: InstallmentMonthsFieldProps) {
  return (
    <Controller
      control={control}
      name="installmentMonths"
      rules={{
        validate: (value, values) =>
          otherMonthsError(value, values.installmentMonthsChoice) ?? planError?.(values) ?? true,
      }}
      render={({ field: monthsField, fieldState: monthsState }) => (
        <Controller
          control={control}
          name="installmentMonthsChoice"
          render={({ field: choiceField }) => (
            <>
              <AppRadioGroup<MonthsChoice | "">
                label="Months"
                options={MONTHS_OPTIONS}
                value={choiceField.value ?? ""}
                onChange={(choice) => {
                  if (choice === "") {
                    return;
                  }
                  choiceField.onChange(choice);
                  if (choice !== "other") {
                    monthsField.onChange(choice);
                  }
                }}
                isDisabled={isDisabled}
                caption={caption}
                error={error}
              />
              {choiceField.value === "other" && (
                <AppTextInput
                  label="Months"
                  placeholder={`${MIN_PLAN_MONTHS} to ${MAX_PLAN_MONTHS}`}
                  keyboardType="number-pad"
                  maxLength={2}
                  editable={!isDisabled}
                  value={monthsField.value ?? ""}
                  onChangeText={(text) => monthsField.onChange(text.replace(/\D/g, ""))}
                  onBlur={monthsField.onBlur}
                  error={monthsState.isTouched ? otherMonthsError(monthsField.value, choiceField.value) : undefined}
                  testID="installment-months-other-input"
                />
              )}
            </>
          )}
        />
      )}
    />
  );
}
