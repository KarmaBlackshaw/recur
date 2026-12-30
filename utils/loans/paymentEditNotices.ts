import dayjs from "dayjs";
import { OVERPAYMENT_CATEGORY } from "@/constants/categories";
import { uniq } from "@/utils/collections";
import { formatAmount } from "@/utils/formatAmount";
import { formatFullDate } from "@/utils/dates/formatFullDate";
import { round } from "@/utils/round";
import type { TExcessEdit, TPaymentEditPlan } from "@/utils/loans/planPaymentEdit";
import type { AccountTransaction } from "@/types";

export interface TPaymentEditNotice {
  tone: "negative" | "accent";
  title: string;
  subtitle: string;
}

// "A", "A and B", "A, B and C".
const joinNames = (names: string[]) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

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
    const total = round(removed.reduce((sum, { amount }) => sum + amount, 0), 2);
    const names = joinNames(uniq(removed.map(({ accountId }) => accountNameOf(accountId))));
    const source = isOwn ? "it" : "income from another payment";
    return [
      {
        tone: "negative",
        title: `Removes ${formatAmount(total)} ${OVERPAYMENT_CATEGORY} income`,
        subtitle: `${borrower ?? "They"} will owe again, so ${source} comes out of ${names}`,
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
