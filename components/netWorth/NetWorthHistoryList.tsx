import React, { useMemo, useRef, useState } from "react";
import { FlatList, View } from "react-native";
import { NetWorthPointHero } from "@/components/netWorth/NetWorthPointHero";
import { AppLineChart } from "@/components/ui/AppLineChart";
import { AppListRow, type RowTone } from "@/components/ui/AppListRow";
import { HIDDEN_AMOUNT } from "@/constants/accounts";
import { colors } from "@/constants/theme";
import type { TNetWorthPoint, TNetWorthRange } from "@/types";
import { netWorthChange, pointOverline } from "@/utils/netWorth/netWorthLabels";
import { netWorthRows, type TNetWorthRow } from "@/utils/netWorth/netWorthRows";
import { netWorthTicks } from "@/utils/netWorth/netWorthTicks";
import { roundMoney } from "@/utils/netWorth/roundMoney";
import { windowPoints } from "@/utils/netWorth/windowPoints";
import { signedAmount } from "@/utils/signedAmount";
import { signedNet } from "@/utils/stats/netReadout";

const LINE_PLOT_HEIGHT = 140;

interface NetWorthHistoryListProps {
  points: TNetWorthPoint[];
  range: TNetWorthRange;
  isAmountHidden: boolean;
}

function rowCaption(delta: number | null, isAmountHidden: boolean): string | undefined {
  if (isAmountHidden) {
    return undefined;
  }
  if (delta == null) {
    return "First month";
  }
  return signedNet(delta);
}

function captionToneOf(delta: number | null): RowTone {
  if (delta == null || delta === 0) {
    return "muted";
  }
  if (delta > 0) {
    return "positive";
  }
  return "accent";
}

export function NetWorthHistoryList({
  points,
  range,
  isAmountHidden,
}: NetWorthHistoryListProps): React.JSX.Element {
  const listRef = useRef<FlatList<TNetWorthRow>>(null);
  const [chartWidth, setChartWidth] = useState(0);
  const windowed = useMemo(() => windowPoints(points, range), [points, range]);
  const rows = useMemo(() => netWorthRows(points, windowed), [points, windowed]);
  const last = windowed[windowed.length - 1];
  const scope = `${range}:${windowed.length}:${last.key}`;
  const [selection, setSelection] = useState<{ scope: string; index: number }>();
  if (selection != null && selection.scope !== scope) {
    setSelection(undefined);
  }
  const selectedIndex = selection?.scope === scope ? selection.index : undefined;
  const selected = (selectedIndex == null ? undefined : windowed[selectedIndex]) ?? last;

  function onSelect(index: number | undefined) {
    setSelection(index == null ? undefined : { scope, index });
  }

  function selectRow(index: number) {
    onSelect(index === selectedIndex ? undefined : index);
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }

  return (
    <FlatList
      ref={listRef}
      data={rows}
      keyExtractor={({ key }) => key}
      extraData={isAmountHidden}
      contentContainerClassName="pb-5"
      ListHeaderComponent={
        <View className="pt-3 pb-2">
          <NetWorthPointHero
            overline={pointOverline(selected)}
            point={selected}
            change={netWorthChange(windowed, selectedIndex ?? windowed.length - 1)}
            isAmountHidden={isAmountHidden}
          />
          <View className="mx-5 mt-3" onLayout={({ nativeEvent: { layout } }) => setChartWidth(layout.width)}>
            {chartWidth > 0 ? (
              <AppLineChart
                values={windowed.map(({ net }) => net)}
                slots={windowed.length}
                width={chartWidth}
                height={LINE_PLOT_HEIGHT}
                lineColor={colors.text}
                aboveColor={colors.paid}
                belowColor={colors.secondary}
                baseline={windowed[0].net}
                ticks={netWorthTicks(windowed, range)}
                endLabel={isAmountHidden ? undefined : signedNet(roundMoney(last.net - windowed[0].net))}
                selectedIndex={selectedIndex}
                onSelect={onSelect}
                testID="net-worth-chart"
              />
            ) : null}
          </View>
        </View>
      }
      renderItem={({ item }) => {
        const amount = isAmountHidden ? HIDDEN_AMOUNT : signedAmount(item.net);
        return (
          <AppListRow
            icon="calendar"
            title={item.title}
            meta={item.meta}
            amount={amount}
            amountTone={item.net < 0 ? "negative" : "neutral"}
            caption={rowCaption(item.delta, isAmountHidden)}
            captionTone={captionToneOf(item.delta)}
            onPress={() => selectRow(item.index)}
            accessibilityLabel={`${item.title}, ${amount}`}
          />
        );
      }}
    />
  );
}
