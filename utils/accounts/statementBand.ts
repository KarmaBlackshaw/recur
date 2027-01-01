import dayjs from "dayjs";
import { colors } from "@/constants/theme";
import type { FeatherIconName } from "@/types";
import type { CardStatementCycle } from "@/utils/accounts/groupCardStatements";
import { countLabel } from "@/utils/countLabel";
import { formatAmount } from "@/utils/formatAmount";

export interface StatementBand {
  label: string; // "Dec 16 – Jan 15"
  caption: string; // "February bill"
  subtitle: string;
  subtitleTone: "neutral" | "positive" | "negative";
  icon: FeatherIconName;
  accent: string; // a colour from constants/theme
  total: number;
  rightCaption?: string;
  isCollapsedByDefault: boolean; // closed && bill.isPaid
  canOpenBill: boolean; // !isCurrentOpen
}

const EPSILON = 0.005;

export function statementBand(cycle: CardStatementCycle, paidOn: Date | null, today: Date): StatementBand {
  const { bill, isCurrentOpen } = cycle;
  const shared = {
    label: `${dayjs(cycle.startDate).format("MMM D")} – ${dayjs(cycle.cutoff).format("MMM D")}`,
    caption: `${dayjs(new Date(cycle.year, cycle.month, 1)).format("MMMM")} bill`,
    canOpenBill: !isCurrentOpen,
  };

  if (isCurrentOpen) {
    return {
      ...shared,
      subtitle: `Cuts off ${dayjs(cycle.cutoff).format("MMM D")}`,
      subtitleTone: "neutral",
      icon: "clock",
      accent: colors.textSecondary,
      total: cycle.chargesTotal,
      rightCaption: "So far",
      isCollapsedByDefault: false,
    };
  }

  if (bill.amount === 0) {
    return {
      ...shared,
      subtitle: "Nothing due",
      subtitleTone: "neutral",
      icon: "credit-card",
      accent: colors.textSecondary,
      total: bill.amount,
      isCollapsedByDefault: bill.isPaid,
    };
  }

  if (bill.isPaid) {
    return {
      ...shared,
      subtitle: paidOn === null ? "Paid" : `Paid ${dayjs(paidOn).format("MMM D")}`,
      subtitleTone: "positive",
      icon: "check-circle",
      accent: colors.paid,
      total: bill.amount,
      isCollapsedByDefault: true,
    };
  }

  let rightCaption: string | undefined;
  if (!bill.isEstimate && Math.abs(bill.estimate - bill.amount) >= EPSILON) {
    rightCaption = `Typed · est. ${formatAmount(bill.estimate)}`;
  } else if (cycle.carriedIn > 0) {
    rightCaption = `${formatAmount(cycle.carriedIn)} carried in`;
  }

  const daysToDue = dayjs(cycle.dueDate).startOf("day").diff(dayjs(today).startOf("day"), "day");
  const paidSoFar = bill.paid > 0 ? `${formatAmount(bill.paid)} paid` : null;
  if (cycle.isOverdue) {
    const daysLate = `${countLabel(-daysToDue, "day", "days")} late`;
    return {
      ...shared,
      subtitle: paidSoFar === null ? daysLate : `${paidSoFar} · ${daysLate}`,
      subtitleTone: "negative",
      icon: "alert-triangle",
      accent: colors.overdue,
      total: bill.amount,
      rightCaption,
      isCollapsedByDefault: false,
    };
  }

  // Past due but outside the overdue lookback (so not flagged overdue): the date alone, never a negative "in N days".
  const dueOn = dayjs(cycle.dueDate).format("MMM D");
  const dueIn = daysToDue === 0 ? "today" : `in ${countLabel(daysToDue, "day", "days")}`;
  const isPastDue = daysToDue < 0;
  let subtitle: string;
  if (paidSoFar === null) {
    subtitle = isPastDue ? `Due ${dueOn}` : `Due ${dueOn} · ${dueIn}`;
  } else {
    subtitle = `${paidSoFar} · due ${isPastDue ? dueOn : dueIn}`;
  }
  return {
    ...shared,
    subtitle,
    subtitleTone: "neutral",
    icon: "credit-card",
    accent: colors.secondary,
    total: bill.amount,
    rightCaption,
    isCollapsedByDefault: false,
  };
}
