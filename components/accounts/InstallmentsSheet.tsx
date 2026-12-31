import React, { forwardRef, useImperativeHandle, useRef } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { AppBottomSheet, CONTENT_HEIGHT_SNAP, type AppBottomSheetRef } from "@/components/ui/AppBottomSheet";
import { AppListRow } from "@/components/ui/AppListRow";
import { AppText } from "@/components/ui/AppText";
import { useExpenses } from "@/context/ExpenseContext";
import { expenseTitle } from "@/utils/expenseHelpers";
import { formatAmount } from "@/utils/formatAmount";
import { activeInstallmentPlans } from "@/utils/expenses/installments/activeInstallmentPlans";
import { lastBillLabel } from "@/utils/expenses/installments/lastBillLabel";

export interface InstallmentsSheetRef {
  present: () => void;
}

interface InstallmentsSheetProps {
  accountId: string;
}

export const InstallmentsSheet = forwardRef<InstallmentsSheetRef, InstallmentsSheetProps>(function InstallmentsSheet(
  { accountId },
  ref
) {
  const sheetRef = useRef<AppBottomSheetRef>(null);
  const { expenses, getInstallmentProgress } = useExpenses();
  const plans = activeInstallmentPlans(expenses, accountId, getInstallmentProgress);

  useImperativeHandle(ref, () => ({
    present: () => sheetRef.current?.present(),
  }));

  const openPlan = (expenseId: string) => {
    sheetRef.current?.dismiss(() => {
      router.push(`/expense/${expenseId}`);
    });
  };

  return (
    <AppBottomSheet
      ref={sheetRef}
      title="Installments to bill"
      snapPoints={CONTENT_HEIGHT_SNAP}
      keyboardBehavior="interactive"
    >
      <View testID="installments-sheet" className="pb-4">
        {plans.length === 0 ? (
          <AppText variant="meta" className="px-4">
            Nothing left to bill
          </AppText>
        ) : (
          plans.map(({ expense, progress }) => {
            const title = expenseTitle(expense);
            const meta = `${progress.billedCount} of ${progress.totalMonths}${lastBillLabel(expense, progress.totalMonths)}`;
            const amount = formatAmount(progress.remainingAmount);
            return (
              <View key={expense.id} testID={`installments-sheet-row-${expense.id}`}>
                <AppListRow
                  icon="tag"
                  iconTone="accent"
                  title={title}
                  meta={meta}
                  amount={amount}
                  amountTone="accent"
                  caption="to bill"
                  accessory="chevron-right"
                  onPress={() => openPlan(expense.id)}
                  accessibilityLabel={`${title}, ${meta}, ${amount} to bill`}
                />
              </View>
            );
          })
        )}
      </View>
    </AppBottomSheet>
  );
});
