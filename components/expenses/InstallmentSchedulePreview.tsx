import React from "react";
import { View } from "react-native";
import dayjs from "dayjs";
import { AppDetailRow } from "@/components/ui/AppDetailRow";
import { AppText } from "@/components/ui/AppText";
import { formatAmount } from "@/utils/formatAmount";
import type { InstallmentPreview } from "@/utils/expenses/installments/installmentPreview";

interface InstallmentSchedulePreviewProps {
  preview: InstallmentPreview;
  cardName: string;
  isMidPlan: boolean;
}

type PreviewLine = InstallmentPreview["lines"][number];
type MonthRef = PreviewLine["from"];

function monthName({ year, month }: MonthRef, withYear: boolean): string {
  return dayjs().year(year).month(month).date(1).format(withYear ? "MMMM YYYY" : "MMMM");
}

function lineLabel({ from, to }: PreviewLine): string {
  if (!to || (to.year === from.year && to.month === from.month)) {
    return monthName(from, true);
  }
  return `${monthName(from, from.year !== to.year)} – ${monthName(to, true)}`;
}

function creditImpactText(cardName: string, holdChange: number): string {
  if (holdChange > 0) {
    return `Available credit on ${cardName} drops by ${formatAmount(holdChange)} now.`;
  }
  if (holdChange < 0) {
    return `Available credit on ${cardName} rises by ${formatAmount(Math.abs(holdChange))} now.`;
  }
  return `Available credit on ${cardName} doesn't change.`;
}

export function InstallmentSchedulePreview({ preview, cardName, isMidPlan }: InstallmentSchedulePreviewProps) {
  if (preview.lines.length === 0) {
    return null;
  }

  return (
    <View>
      <View testID="installment-preview" className="rounded-2xl bg-surface border border-border px-4 py-2">
        {isMidPlan && preview.billed && (
          <AppDetailRow
            label={`Billed so far (${preview.billed.count} ${preview.billed.count === 1 ? "month" : "months"})`}
            value={formatAmount(preview.billed.amount)}
          />
        )}
        {preview.lines.map((line) => (
          <AppDetailRow
            key={`${line.from.year}-${line.from.month}`}
            label={lineLabel(line)}
            value={`${formatAmount(line.amount)}${line.isEach ? " each" : ""}`}
          />
        ))}
        <View className="my-1 border-t border-border" />
        <AppDetailRow label="Total" value={formatAmount(preview.total)} isBold />
      </View>
      <AppText testID="installment-credit-impact" variant="meta" className="mt-2">
        {creditImpactText(cardName, preview.holdChange)}
      </AppText>
    </View>
  );
}
