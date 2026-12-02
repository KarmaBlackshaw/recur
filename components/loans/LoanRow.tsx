import React from "react";
import { AppListRow } from "@/components/ui/AppListRow";
import { formatAmount } from "@/utils/formatAmount";
import { formatDateAgo } from "@/utils/dates/formatDateAgo";
import { formatLoanInterest } from "@/utils/loans/formatLoanInterest";
import { useAccounts } from "@/context/AccountContext";
import { EXISTING_LOAN } from "@/constants/loans";
import type { TLoanSummary } from "@/utils/loans/summarizeLoan";
import type { Loan } from "@/types";

interface Props {
  loan: Loan;
  summary: TLoanSummary;
  today: string;
  // Defaults to the note, else the borrower. Lists scoped to one borrower title rows by note or amount instead.
  title?: string;
  onPress: () => void;
}

export function LoanRow({ loan, summary, today, title = loan.note || loan.borrower, onPress }: Props) {
  const { nameOf } = useAccounts();
  const { borrower, lentAt, interest } = loan;
  const { isSettled, balance, paidTotal, settledAt } = summary;
  const dateAgo = formatDateAgo(isSettled ? (settledAt ?? lentAt) : lentAt, today);
  const lentFrom = loan.accountId == null ? EXISTING_LOAN : nameOf(loan.accountId);
  const meta = isSettled ? "Settled" : `${lentFrom} · ${formatLoanInterest(interest)}`;
  const amount = formatAmount(isSettled ? paidTotal : balance);
  const name = title === borrower ? borrower : `${borrower}, ${title}`;
  const label = isSettled
    ? `${name}, settled, paid ${amount}, settled ${dateAgo}`
    : `${name}, owes ${amount}, lent ${dateAgo}`;

  return (
    <AppListRow
      icon="user"
      iconTone="accent"
      title={title}
      meta={meta}
      amount={amount}
      amountTone={isSettled ? "positive" : "neutral"}
      caption={dateAgo}
      onPress={onPress}
      accessibilityLabel={label}
      accessibilityHint="Opens loan details"
    />
  );
}
