import dayjs from "dayjs";
import { OVERPAYMENT_CATEGORY } from "@/constants/categories";
import { OTHER_PAYMENT_INCOME } from "@/constants/loans";
import { formatAmount } from "@/utils/formatAmount";
import { formatFullDate } from "@/utils/dates/formatFullDate";
import { removedIncome } from "@/utils/loans/removedIncome";
import type { TExcessEdit, TPaymentEditPlan } from "@/utils/loans/planPaymentEdit";
import type { AccountTransaction } from "@/types";

export interface TPaymentEditNotice {
  tone: "negative" | "accent";
  title: string;
  subtitle: string;
}

// What a payment edit does to Overpayment income, for the edit form: removals first, then the own income's move.
// Nothing to say when all of it stays.
export function paymentEditNotices({ plan, borrower, accountNameOf }: {
  plan: TPaymentEditPlan;
  borrower: string | undefined;
  accountNameOf: (id: string) => string;
}): TPaymentEditNotice[] {
  const removal = (removed: AccountTransaction[], isOwn: boolean): TPaymentEditNotice[] => {
    if (removed.length === 0) {
      return [];
    }
    const { total, accounts } = removedIncome({ removed, accountNameOf });
    const source = isOwn ? "it" : OTHER_PAYMENT_INCOME;
    return [
      {
        tone: "negative",
        title: `Removes ${formatAmount(total)} ${OVERPAYMENT_CATEGORY} income`,
        subtitle: `${borrower ?? "They"} will owe again, so ${source} comes out of ${accounts}`,
      },
    ];
  };
  const move = ({ excess, accountId, createdAt }: Extract<TExcessEdit, { kind: "update" }>): TPaymentEditNotice => {
    const accountChanged = accountId !== excess.accountId;
    const dateChanged = !dayjs(createdAt).isSame(excess.createdAt, "day");
    return {
      tone: "accent",
      title: `Moves ${formatAmount(excess.amount)} ${OVERPAYMENT_CATEGORY} income`,
      subtitle: [
        accountChanged && `Into ${accountNameOf(accountId)}`,
        dateChanged && `Dated ${formatFullDate(createdAt)}`,
      ]
        .filter((part) => part !== false)
        .join(" · "),
    };
  };

  const { excess: edit, alsoDeleted } = plan;
  switch (edit.kind) {
    case "none":
    case "keep":
      return removal(alsoDeleted, false);
    case "delete":
      return removal([edit.excess, ...alsoDeleted], true);
    case "update":
      return [...removal(alsoDeleted, false), move(edit)];
    default: {
      const unhandled: never = edit;
      return unhandled;
    }
  }
}
