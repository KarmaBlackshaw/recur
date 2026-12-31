import React, { useMemo, useRef, useState } from "react";
import { View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import dayjs from "dayjs";
import { AppButton } from "@/components/ui/AppButton";
import { AppMonthField } from "@/components/ui/AppMonthField";
import { AppTabs } from "@/components/ui/AppTabs";
import { AppText } from "@/components/ui/AppText";
import { PeriodNavigator } from "@/components/PeriodNavigator";
import { colors } from "@/constants/theme";
import type { TOption } from "@/types";
import { countLabel } from "@/utils/countLabel";
import { exportPeriodLabel } from "@/utils/spreadsheetExport/exportPeriodLabel";
import { exportPeriodOf } from "@/utils/spreadsheetExport/exportPeriodOf";
import { planSpreadsheetExport } from "@/utils/spreadsheetExport/planSpreadsheetExport";
import { saveSpreadsheet } from "@/utils/spreadsheetExport/saveSpreadsheet";
import type { TExportPeriod } from "@/utils/spreadsheetExport/types";
import { useSpreadsheetRows } from "@/utils/spreadsheetExport/useSpreadsheetRows";

type TExportKind = TExportPeriod["kind"];

interface TExportMessage {
  kind: "error" | "done";
  text: string;
}

const PERIOD_TABS: TOption<TExportKind>[] = [
  { label: "Month", value: "month" },
  { label: "Year", value: "year" },
  { label: "All time", value: "all" },
];

export function SpreadsheetExportContent() {
  const [tab, setTab] = useState<TExportKind>("month");
  const [monthIso, setMonthIso] = useState(() => dayjs().startOf("month").toISOString());
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [isExporting, setIsExporting] = useState(false);
  const [message, setMessage] = useState<TExportMessage | null>(null);
  const isInFlightRef = useRef(false);

  const period = useMemo(() => exportPeriodOf(tab, monthIso, year), [tab, monthIso, year]);

  const { rows, isLoading } = useSpreadsheetRows(period);
  const periodLabel = exportPeriodLabel(period);

  function selectTab(next: TExportKind) {
    setTab(next);
    setMessage(null);
  }

  function selectMonth(iso: string) {
    setMonthIso(iso);
    setMessage(null);
  }

  function selectYear(next: number) {
    setYear(next);
    setMessage(null);
  }

  async function handleExport() {
    if (isInFlightRef.current) {
      return;
    }
    isInFlightRef.current = true;
    setIsExporting(true);
    setMessage(null);
    try {
      const plan = planSpreadsheetExport(rows, period);
      if (plan.kind === "empty") {
        return;
      }
      await saveSpreadsheet(plan.fileName, plan.csv);
      setMessage({ kind: "done", text: `Exported ${countLabel(plan.count, "row", "rows")} to ${plan.fileName}` });
    } catch (error) {
      const text = error instanceof Error ? error.message : "Something went wrong.";
      setMessage({ kind: "error", text: `Couldn't export: ${text}` });
    } finally {
      isInFlightRef.current = false;
      setIsExporting(false);
    }
  }

  const emptyText = tab === "all" ? "Nothing to export yet." : `Nothing to export for ${periodLabel}. Pick another period.`;
  let countLine: React.ReactNode = null;
  if (!isLoading && rows.length > 0) {
    countLine = (
      <AppText variant="meta" testID="spreadsheet-export-count">
        {`${countLabel(rows.length, "row", "rows")} for ${periodLabel}`}
      </AppText>
    );
  } else if (!isLoading) {
    countLine = (
      <AppText variant="meta" testID="spreadsheet-export-empty">
        {emptyText}
      </AppText>
    );
  }

  return (
    <View className="px-4 pb-4 gap-3">
      <View testID="spreadsheet-export-period">
        <AppTabs tabs={PERIOD_TABS} value={tab} onChange={selectTab} />
      </View>

      <View className="min-h-[72px] justify-center">
        {tab === "month" ? (
          <View testID="spreadsheet-export-month">
            <AppMonthField label="Month" value={monthIso} onChange={selectMonth} />
          </View>
        ) : null}
        {tab === "year" ? (
          <View testID="spreadsheet-export-year">
            <PeriodNavigator unit="year" year={year} month={0} onChange={(nextYear) => selectYear(nextYear)} />
          </View>
        ) : null}
      </View>

      <View className="min-h-[40px] gap-1">
        {countLine}
        {message?.kind === "error" ? (
          <View className="flex-row items-start gap-1.5">
            <View className="mt-[2px]">
              <Feather name="alert-circle" size={12} color={colors.overdue} />
            </View>
            <AppText variant="meta" className="flex-1 text-overdue" testID="spreadsheet-export-error">
              {message.text}
            </AppText>
          </View>
        ) : null}
        {message?.kind === "done" ? (
          <AppText variant="meta" testID="spreadsheet-export-result">
            {message.text}
          </AppText>
        ) : null}
      </View>

      <AppButton
        label="Export CSV"
        testID="spreadsheet-export-submit"
        onPress={handleExport}
        disabled={isLoading || rows.length === 0}
        loading={isExporting}
      />
    </View>
  );
}
