import React, { useEffect, useMemo, useRef } from "react";
import { Alert, SectionList, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import Feather from "@expo/vector-icons/Feather";
import dayjs from "dayjs";
import { groupBy, orderBy } from "@/utils/collections";
import { useAccounts } from "@/context/AccountContext";
import { useExpenses } from "@/context/ExpenseContext";
import { usePayFlow } from "@/context/PayFlowContext";
import { useLoans } from "@/context/LoanContext";
import { AppText } from "@/components/ui/AppText";
import { AppLabel } from "@/components/ui/AppLabel";
import { AppFormHeader } from "@/components/ui/AppFormHeader";
import { AppDetailRow } from "@/components/ui/AppDetailRow";
import { openExpense } from "@/utils/expenses/openExpense";
import { TransactionRow } from "@/components/accounts/TransactionRow";
import { AdjustBalanceSheet, type AdjustBalanceSheetRef } from "@/components/accounts/AdjustBalanceSheet";
import { AccountCard } from "@/components/accounts/AccountCard";
import { TransferSheet, type TransferSheetRef } from "@/components/accounts/TransferSheet";
import { CASH_ACCOUNT_ID } from "@/constants/accounts";
import { colors } from "@/constants/theme";
import { isBillTbd } from "@/utils/cardBills";
import { nextOccurrence } from "@/utils/dateHelpers";
import { payBillTarget } from "@/utils/accounts/payBillTarget";
import { dueBillFor } from "@/utils/accounts/dueBillFor";
import { isBillOverdue } from "@/utils/accounts/isBillOverdue";
import { formatAmount } from "@/utils/formatAmount";
import { reminderLabel } from "@/utils/reminders";
import { useRefreshControl } from "@/utils/useRefreshControl";
import { useToday } from "@/utils/useToday";
import { alertFailure } from "@/utils/accounts/alertFailure";
import { useRevertTransfer } from "@/utils/accounts/useRevertTransfer";
import { useRevertLoan } from "@/utils/loans/useRevertLoan";
import { loanIncomeRoute } from "@/utils/loans/loanIncomeRoute";
import type { SwipeAction } from "@/components/ui/SwipeableRow";
import {
  ACCOUNT_TYPE_LABEL,
  type Account,
  type AccountTransaction,
  type CardBill,
  type FeatherIconName,
} from "@/types";

function ActionButton({ icon, label, onPress, disabled, testID }: {
  icon: FeatherIconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
}) {
  return (
    <TouchableOpacity
      testID={testID}
      className={`flex-1 min-h-[56px] rounded-xl bg-primary/15 items-center justify-center gap-1 ${disabled ? "opacity-40" : ""}`}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
    >
      <Feather name={icon} size={18} color={colors.secondary} />
      <AppText variant="body-bold" className="text-xs text-secondary">{label}</AppText>
    </TouchableOpacity>
  );
}

function billState(bill: CardBill) {
  if (isBillTbd(bill)) {
    return "TBD";
  }
  if (bill.isPaid && bill.amount > 0) {
    return "Paid";
  }
  return bill.paid > 0 ? `${formatAmount(bill.remaining)} left` : formatAmount(bill.remaining);
}

function CreditDetails({ account, balance, dueBill, today, onDueBillPress }: {
  account: Account;
  balance: number;
  dueBill?: CardBill;
  today: Date;
  onDueBillPress: () => void;
}) {
  const available = account.creditLimit != null ? account.creditLimit - balance : null;
  const isActive = account.archivedAt == null;
  const dueOn = dueBill?.dueDate ?? (account.dueDay != null ? nextOccurrence(account.dueDay, today) : undefined);
  const dueDate = dueOn ? dayjs(dueOn).format("MMM D") : "";

  return (
    <View className="mx-5 mb-4 rounded-2xl px-4 py-2 bg-surface border border-border">
      {account.creditLimit != null && <AppDetailRow label="Limit" value={formatAmount(account.creditLimit)} />}
      {available != null && (
        <AppDetailRow
          label={available < 0 ? "Over limit by" : "Available"}
          value={formatAmount(Math.abs(available))}
          tone={available < 0 ? "negative" : "neutral"}
        />
      )}
      {account.statementDay != null && isActive && (
        <AppDetailRow label="Next cut-off" value={dayjs(nextOccurrence(account.statementDay, today)).format("MMM D")} />
      )}
      {account.dueDay != null && isActive && (
        // Opens the bill from here too, so one set from Home (even to ₱0, which hides it there) stays editable.
        <AppDetailRow
          label="Payment due"
          value={dueBill ? `${dueDate} · ${billState(dueBill)}` : dueDate}
          tone={dueBill && isBillOverdue(dueBill, today) ? "negative" : undefined}
          onPress={dueBill ? onDueBillPress : undefined}
          testID="card-details-payment-due"
        />
      )}
      {account.statementDay != null && account.dueDay != null && isActive && (
        <AppDetailRow label="Reminder" value={reminderLabel(account.reminderDaysBefore)} />
      )}
    </View>
  );
}

export default function AccountDetailScreen() {
  const { id, action } = useLocalSearchParams<{ id: string; action?: "adjust" | "transfer" }>();
  const accounts = useAccounts();
  const loans = useLoans();
  const { expenses } = useExpenses();
  const refreshControl = useRefreshControl();
  const account = accounts.accounts.find((a) => a.id === id);
  const isArchived = account?.archivedAt != null;
  const isCredit = account?.type === "credit";
  const adjustRef = useRef<AdjustBalanceSheetRef>(null);
  const transferSheetRef = useRef<TransferSheetRef>(null);
  const { openCardBillSheet } = usePayFlow();
  const today = useToday();
  const revertTransfer = useRevertTransfer();
  const revertLoan = useRevertLoan();
  const hasPresentedAction = useRef(false);
  const canTransfer =
    !isArchived && accounts.activeAccounts.length > 1 && accounts.activeAccounts.some((a) => a.type !== "credit");
  const isTransferBlocked = !isArchived && !canTransfer;

  const payTarget = useMemo(
    () => (account ? payBillTarget({ account, getCardBills: accounts.getCardBills, today }) : undefined),
    [accounts.getCardBills, account, today]
  );
  const dueBill = useMemo(
    () => (account ? dueBillFor({ account, getCardBills: accounts.getCardBills, today }) : undefined),
    [accounts.getCardBills, account, today]
  );

  function openPayOrTransfer() {
    if (!account) {
      return;
    }
    if (payTarget) {
      openCardBillSheet(payTarget);
      return;
    }
    // With nothing owed, a card is paid ahead through the Transfer screen, which reads "Pay <card> bill" for a card.
    router.push({ pathname: "/transfer", params: { accountId: account.id } });
  }

  const sections = useMemo(() => {
    const own = orderBy(
      accounts.ledger.filter((t) => t.accountId === id),
      "createdAt",
      "desc"
    );
    return Object.entries(groupBy(own, (t) => dayjs(t.createdAt).format("YYYY-MM-DD"))).map(([key, data]) => ({
      key,
      date: dayjs(key).toDate(),
      data,
    }));
  }, [accounts.ledger, id]);

  const reversalOf = useMemo(() => {
    const map = new Map<string, AccountTransaction>();
    for (const transaction of accounts.ledger) {
      if (transaction.kind === "reversal" && transaction.reversesId != null) {
        map.set(transaction.reversesId, transaction);
      }
    }
    return map;
  }, [accounts.ledger]);
  const byId = useMemo(() => new Map(accounts.ledger.map((t) => [t.id, t])), [accounts.ledger]);
  const billPaymentIds = useMemo(() => {
    const cardIds = new Set(accounts.accounts.filter((a) => a.type === "credit").map((a) => a.id));
    const ids = new Set<string>();
    for (const transaction of accounts.ledger) {
      if (transaction.kind === "transfer" && transaction.transferId != null && cardIds.has(transaction.accountId)) {
        ids.add(transaction.transferId);
      }
    }
    return ids;
  }, [accounts.ledger, accounts.accounts]);

  useEffect(() => {
    if (!account || hasPresentedAction.current) {
      return;
    }
    hasPresentedAction.current = true;
    if (action === "adjust" && !isArchived) {
      adjustRef.current?.present();
    }
    if (action === "transfer" && canTransfer) {
      openPayOrTransfer();
    }
  }, [account, action, canTransfer, isArchived]);

  async function handleUnarchive() {
    if (!account) {
      return;
    }
    try {
      await accounts.unarchiveAccount(account.id);
    } catch (e) {
      console.error("Unarchive account failed", e);
      Alert.alert("Unarchive failed", "Something went wrong. Please try again.");
    }
  }

  function confirmDelete(title: string, message: string, remove: () => Promise<void>) {
    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            await remove();
          } catch (e) {
            console.error("Delete transaction failed", e);
            alertFailure("Delete failed", e);
          }
        },
      },
    ]);
  }

  function isInertRow(transaction: AccountTransaction) {
    return transaction.kind === "reversal" || reversalOf.has(transaction.id);
  }

  function originalFor(transaction: AccountTransaction) {
    if (transaction.reversesId == null) {
      return undefined;
    }
    return byId.get(transaction.reversesId);
  }

  function deleteAction(title: string, message: string, remove: () => Promise<void>): SwipeAction {
    return {
      label: "Delete",
      icon: "trash-2",
      tone: "negative",
      onPress: () => confirmDelete(title, message, remove),
    };
  }

  function loanRouteOf(transaction: AccountTransaction) {
    return loanIncomeRoute({ transaction, repayments: loans.repayments });
  }

  // Tapping a row opens what it came from: the transfer, the income, the bill or the loan.
  function openHandlerFor(transaction: AccountTransaction): (() => void) | undefined {
    if (isInertRow(transaction)) {
      return undefined;
    }
    const { transferId, loanId, expenseId } = transaction;
    if (transferId && (transaction.kind === "transfer" || transaction.kind === "fee" || transaction.kind === "income")) {
      return () => transferSheetRef.current?.present(transaction);
    }
    const route = loanRouteOf(transaction);
    if (route != null) {
      return () => router.push(route);
    }
    if (transaction.kind === "income") {
      return () => router.push({ pathname: "/income/add", params: { id: transaction.id } });
    }
    if (transaction.kind === "payment") {
      const expense = expenseId != null ? expenses.find((e) => e.id === expenseId) : undefined;
      if (!expense) {
        return undefined;
      }
      const createdAt = dayjs(transaction.createdAt);
      return () =>
        openExpense(expense, transaction.cycleYear ?? createdAt.year(), transaction.cycleMonth ?? createdAt.month());
    }
    if (loanId && (transaction.kind === "loan_out" || transaction.kind === "loan_in")) {
      return () => router.push({ pathname: "/loan/[id]", params: { id: loanId } });
    }
    return undefined;
  }

  function rightActionFor(transaction: AccountTransaction): SwipeAction | undefined {
    if (isInertRow(transaction)) {
      return undefined;
    }
    const { transferId } = transaction;
    if (transferId) {
      return { label: "Revert", icon: "rotate-ccw", tone: "negative", onPress: () => revertTransfer(transferId) };
    }
    if (transaction.kind === "income") {
      if (loanRouteOf(transaction) != null) {
        return undefined;
      }
      return deleteAction("Delete income?", "This removes it and updates the account balance.", () =>
        accounts.deleteIncome(transaction.id)
      );
    }
    if (transaction.kind === "loan_in") {
      return { label: "Revert", icon: "rotate-ccw", tone: "negative", onPress: () => revertLoan(transaction) };
    }
    return undefined;
  }

  if (!account) {
    return <SafeAreaView className="flex-1 bg-background" />;
  }

  return (
    <SafeAreaView className="flex-1 bg-background">
      <AppFormHeader
        title={account.name}
        subtitle={isArchived ? `${ACCOUNT_TYPE_LABEL[account.type]} · Archived` : ACCOUNT_TYPE_LABEL[account.type]}
      />

      <SectionList
        sections={sections}
        keyExtractor={(t) => t.id}
        stickySectionHeadersEnabled={false}
        contentContainerClassName="pb-12"
        refreshControl={refreshControl}
        ListHeaderComponent={
          <>
            <View className="flex-row px-5 mb-4">
              <AccountCard account={account} isStatic />
            </View>
            {account.type === "credit" && (
              <CreditDetails
                account={account}
                balance={accounts.getBalance(account.id)}
                dueBill={dueBill}
                today={today}
                onDueBillPress={() => dueBill && openCardBillSheet(dueBill)}
              />
            )}
            {isArchived && (
              <AppText variant="meta" className="px-5 mb-3">
                Archived: it no longer shows up when you pick an account, and it has no bills or interest. Its
                history stays here.
              </AppText>
            )}
            <View className={`flex-row gap-3 px-5 ${isTransferBlocked ? "mb-2" : "mb-4"}`}>
              {isArchived ? (
                <ActionButton icon="rotate-ccw" label="Unarchive" onPress={handleUnarchive} />
              ) : (
                <>
                  <ActionButton icon="sliders" label="Adjust" onPress={() => adjustRef.current?.present()} />
                  <ActionButton
                    icon={isCredit ? "credit-card" : "repeat"}
                    label={isCredit ? "Pay bill" : "Transfer"}
                    onPress={openPayOrTransfer}
                    disabled={!canTransfer}
                    testID={isCredit ? "pay-bill-button" : undefined}
                  />
                </>
              )}
              {account.id !== CASH_ACCOUNT_ID && (
                <ActionButton
                  icon="edit-2"
                  label="Edit"
                  onPress={() => router.push({ pathname: "/account/edit", params: { id: account.id } })}
                />
              )}
            </View>
            {isTransferBlocked && (
              <AppText variant="meta" className="px-5 mb-3">
                {isCredit
                  ? "Add a bank or cash account to pay this card from."
                  : "Add another account to move money between them."}
              </AppText>
            )}
            <AppLabel className="px-5">Transactions</AppLabel>
          </>
        }
        renderSectionHeader={({ section }) => (
          <AppText variant="meta" className="px-5 pt-4 pb-1 text-textMuted" accessibilityRole="header">
            {dayjs(section.date).format("ddd, MMM D, YYYY")}
          </AppText>
        )}
        renderItem={({ item }) => (
          <TransactionRow
            transaction={item}
            accountType={account.type}
            isBillPayment={item.transferId != null && billPaymentIds.has(item.transferId)}
            reversal={reversalOf.get(item.id)}
            original={originalFor(item)}
            onPress={openHandlerFor(item)}
            rightAction={rightActionFor(item)}
          />
        )}
        ListEmptyComponent={
          <View className="items-center pt-10 px-8 gap-2">
            <Feather name="list" size={40} color={colors.textMuted} />
            <AppText variant="meta" className="text-center">
              No transactions yet. Payments, transfers and adjustments show up here.
            </AppText>
          </View>
        }
      />

      <AdjustBalanceSheet ref={adjustRef} account={account} />
      <TransferSheet ref={transferSheetRef} />
    </SafeAreaView>
  );
}
