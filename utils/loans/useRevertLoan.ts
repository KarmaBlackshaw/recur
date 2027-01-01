import { Alert } from "react-native";
import { useAccounts } from "@/context/AccountContext";
import { useLoans } from "@/context/LoanContext";
import { alertFailure } from "@/utils/accounts/alertFailure";
import { logFailure } from "@/utils/accounts/logFailure";
import { revertLoanMessage } from "@/utils/loans/revertLoanMessage";
import { revertPaymentMessage } from "@/utils/loans/revertPaymentMessage";
import type { AccountTransaction } from "@/types";

export function useRevertLoan() {
  const loans = useLoans();
  const { nameOf } = useAccounts();

  return (txn: AccountTransaction, runAction: (revert: () => Promise<void>) => void = (revert) => revert()) => {
    const loan = loans.loans.find(({ id }) => id === txn.loanId);
    if (!loan) {
      return;
    }
    const isPayment = txn.kind === "loan_in";
    let message: string;
    if (isPayment) {
      const plan = loans.paymentRemovalPlan(txn.id);
      message = revertPaymentMessage({
        payment: txn,
        excess: plan.excess,
        others: plan.others,
        borrower: loan.borrower,
        accountNameOf: nameOf,
      });
    } else {
      message = revertLoanMessage({
        loan,
        paymentCount: loans.paymentsOf(loan.id).length,
        incomeCount: loans.incomeOf(loan.id).length,
        accountNameOf: nameOf,
      });
    }

    const revert = async () => {
      try {
        if (isPayment) {
          await loans.revertPayment(txn.id);
        } else {
          await loans.revertLoan(loan.id);
        }
      } catch (e) {
        logFailure(e, isPayment ? "Revert payment failed" : "Revert loan failed");
        alertFailure("Revert failed", e);
      }
    };

    Alert.alert(isPayment ? "Revert payment?" : "Revert loan?", message, [
      { text: "Cancel", style: "cancel" },
      { text: "Revert", style: "destructive", onPress: () => runAction(revert) },
    ]);
  };
}
