import React, { forwardRef, useImperativeHandle, useRef } from "react";
import { AppBottomSheet, CONTENT_HEIGHT_SNAP, type AppBottomSheetRef } from "@/components/ui/AppBottomSheet";
import { AppRadioGroup } from "@/components/ui/AppRadioGroup";
import { LOAN_SORTS } from "@/constants/loans";
import type { TLoanSort } from "@/types";

export interface LoanSortSheetRef {
  present: () => void;
}

interface Props {
  value: TLoanSort;
  onChange: (sort: TLoanSort) => void;
}

export const LoanSortSheet = forwardRef<LoanSortSheetRef, Props>(function LoanSortSheet({ value, onChange }, ref) {
  const sheetRef = useRef<AppBottomSheetRef>(null);

  useImperativeHandle(ref, () => ({
    present: () => sheetRef.current?.present(),
  }));

  function pick(picked: TLoanSort) {
    sheetRef.current?.dismiss(() => onChange(picked));
  }

  return (
    <AppBottomSheet ref={sheetRef} title="Sort loans" snapPoints={CONTENT_HEIGHT_SNAP}>
      <AppRadioGroup options={LOAN_SORTS} value={value} onChange={pick} className="px-4 mb-3" />
    </AppBottomSheet>
  );
});
