import React from "react";
import { AppRadioGroup } from "@/components/ui/AppRadioGroup";
import type { AmountMode, TOption } from "@/types";

const AMOUNT_MODE_LABEL: Record<AmountMode, string> = {
  fixed: "Fixed",
  variable: "Variable",
  installment: "Installment",
};

interface AmountModeFieldProps {
  options: AmountMode[];
  value: AmountMode;
  onChange: (value: AmountMode) => void;
  isDisabled?: boolean;
  caption?: string;
}

// How a card bill's amount is set: one fixed amount, asked each month, or split from a total over a plan.
export function AmountModeField({ options, value, onChange, isDisabled, caption }: AmountModeFieldProps) {
  const radioOptions: TOption<AmountMode>[] = options.map((mode) => ({ label: AMOUNT_MODE_LABEL[mode], value: mode }));
  return (
    <AppRadioGroup
      label="Amount"
      options={radioOptions}
      value={value}
      onChange={onChange}
      isDisabled={isDisabled}
      caption={caption}
    />
  );
}
