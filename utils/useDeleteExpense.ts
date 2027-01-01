import { Alert } from "react-native";
import { router } from "expo-router";
import { useExpenses } from "@/context/ExpenseContext";
import { useAccounts } from "@/context/AccountContext";
import { useSnackbar } from "@/context/SnackbarContext";
import dayjs from "dayjs";
import { alertFailure } from "@/utils/accounts/alertFailure";
import { logFailure } from "@/utils/accounts/logFailure";
import { expenseTitle } from "@/utils/expenseHelpers";
import { canEndInstallmentPlan } from "@/utils/expenses/installments/canEndInstallmentPlan";
import { isInstallment } from "@/utils/expenses/installments/isInstallment";
import { isFrozenMonth } from "@/utils/expenses/isFrozenMonth";
import { monthKey } from "@/utils/monthKey";
import type { Expense } from "@/types";

// Confirms before deleting an expense. A recurring expense with paid months gets the longer warning (its history
// leaves Activity and the totals, payments stay in balances) and the safer "Set end month" option. An installment plan
// with billed months gets its own alert (billed charges stay on the card) and "End plan instead" when it can end.
export function useDeleteExpense() {
  const { deleteExpense, paidCycles, getInstallmentSchedule, installmentLedger, endInstallmentPlan } = useExpenses();
  const { transactions, accounts } = useAccounts();
  const snackbar = useSnackbar();

  return function confirmDelete(
    expense: Expense,
    year: number,
    month: number,
    onDeleted?: () => void,
    onEnded?: () => void
  ) {
    const title = expenseTitle(expense);
    const isRegular = expense.recurrence === "one-off";
    const remove = {
      text: "Delete",
      style: "destructive" as const,
      onPress: async () => {
        try {
          await deleteExpense(expense.id);
          onDeleted?.();
        } catch (e) {
          console.error("Delete expense failed", e);
          Alert.alert("Delete failed", "Something went wrong. Please try again.");
        }
      },
    };
    if (isInstallment(expense)) {
      // Frozen = paid or part-paid. The plan ends at the last frozen month; later cycles stop.
      const cycles = getInstallmentSchedule(expense);
      const frozen = cycles.filter(({ year, month }) => isFrozenMonth(expense.id, year, month, installmentLedger));
      if (frozen.length >= 1) {
        const lastFrozenIndex = frozen[frozen.length - 1].index;
        const stopping = cycles.filter(({ index }) => index > lastFrozenIndex).length;
        const card = accounts.find((a) => a.id === expense.accountId)?.name;
        const billed = `Its ${frozen.length} billed ${frozen.length === 1 ? "month stays" : "months stay"}`;
        const stops =
          stopping > 0
            ? ` The ${stopping} ${stopping === 1 ? "month" : "months"} not billed yet ${stopping === 1 ? "stops" : "stop"}, and their held credit comes back.`
            : "";
        const endPlan = {
          text: "End plan instead",
          onPress: async () => {
            try {
              const { endYear, endMonth } = await endInstallmentPlan(expense.id);
              snackbar.show({ message: `Plan ended at ${dayjs(new Date(endYear, endMonth, 1)).format("MMMM YYYY")}` });
              onEnded?.();
            } catch (e) {
              logFailure(e, "End installment plan failed");
              alertFailure("Couldn't end the plan", e);
            }
          },
        };
        Alert.alert(
          `Delete "${title}"?`,
          `${billed} in ${card ? `${card}'s` : "the card's"} history and balance, and Activity loses the link to this plan.${stops}`,
          [
            { text: "Cancel", style: "cancel" },
            ...(canEndInstallmentPlan({ expense, ledger: installmentLedger }) ? [endPlan] : []),
            remove,
          ]
        );
        return;
      }
    }
    const payments = transactions.filter((t) => t.kind === "payment" && t.expenseId === expense.id);
    const paidMonths = isRegular
      ? 0
      : new Set([
          ...paidCycles.filter((c) => c.expenseId === expense.id).map((c) => monthKey(expense.id, c.year, c.month)),
          ...payments.flatMap((t) =>
            t.cycleYear != null && t.cycleMonth != null ? [monthKey(expense.id, t.cycleYear, t.cycleMonth)] : []
          ),
        ]).size;
    if (paidMonths === 0) {
      Alert.alert("Delete expense", `Remove "${title}"?`, [{ text: "Cancel", style: "cancel" }, remove]);
      return;
    }
    const hasPayments = payments.length > 0;
    const history = `Its ${paidMonths} paid ${paidMonths === 1 ? "month leaves" : "months leave"} Activity and the totals.`;
    const balances = hasPayments ? " The payments stay in your account balances." : "";
    Alert.alert(
      `Delete "${title}"?`,
      `${history}${balances}\n\nTo stop it and keep the history, set an end month instead.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Set end month",
          onPress: () =>
            router.push({ pathname: "/expense/add", params: { id: expense.id, year, month, endPrompt: "1" } }),
        },
        remove,
      ]
    );
  };
}
