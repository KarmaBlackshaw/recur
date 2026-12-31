import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { SchedulableTriggerInputTypes } from 'expo-notifications';
import dayjs from 'dayjs';
import { range, sumBy } from '@/utils/collections';
import { getDueDateForMonth, hasCycleIn } from '@/utils/dateHelpers';
import { expenseTitle } from '@/utils/expenseHelpers';
import { isEmptyInstallmentCycle } from '@/utils/expenses/installments/isEmptyInstallmentCycle';
import { billReminderLead, planReminders, reminderLead } from '@/utils/reminders';
import { requestNotificationPermission } from '@/utils/systemScreens';
import type { Account, CardBill, Expense, Status } from '@/types';

// The bill a reminder is about, so tapping it (or its Mark paid action) can open that bill.
export interface ReminderTarget {
  expenseId: string;
  year: number;
  month: number;
}

export interface Reminder {
  title: string;
  amount: number | null;
  dueDate: Date;
  // Days before the due date of the earlier reminder; null for none. The due day always reminds.
  daysBefore: number | null;
  target?: ReminderTarget;
}

// Single-bill reminders carry a "Mark paid" action that opens the bill's Pay sheet.
export const BILL_DUE_CATEGORY = 'bill-due';
export const MARK_PAID_ACTION = 'mark-paid';

// Reminders are scheduled a year ahead so they keep arriving even when the app isn't opened for a while;
// every launch reschedules them with current amounts.
const REMINDER_MONTHS_AHEAD = 12;
// iOS keeps at most 64 pending local notifications per app, so only the soonest ones are scheduled.
const MAX_SCHEDULED = 60;
// expo-notifications has no web module for permissions, categories or scheduling, so reminders are a no-op there.
const SUPPORTED = Platform.OS !== 'web';

function upcomingMonths(now: Date): dayjs.Dayjs[] {
  const start = dayjs(now).startOf('month');
  return range(REMINDER_MONTHS_AHEAD).map((i) => start.add(i, 'month'));
}

export async function requestPermissions(): Promise<boolean> {
  if (!SUPPORTED) {
    return false;
  }
  const { status } = await requestNotificationPermission();
  return status === 'granted';
}

export async function cancelAllNotifications(): Promise<void> {
  if (!SUPPORTED) {
    return;
  }
  await Notifications.cancelAllScheduledNotificationsAsync();
}

export async function registerNotificationCategories(): Promise<void> {
  if (!SUPPORTED) {
    return;
  }
  await Notifications.setNotificationCategoryAsync(BILL_DUE_CATEGORY, [
    { identifier: MARK_PAID_ACTION, buttonTitle: 'Mark paid', options: { opensAppToForeground: true } },
  ]);
}

function peso(amount: number): string {
  return '₱' + amount.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function dueLabel(daysBefore: number): string {
  if (daysBefore <= 0) {
    return 'today';
  }
  if (daysBefore === 1) {
    return 'tomorrow';
  }
  return `in ${daysBefore} days`;
}

// "Netflix", "Netflix and Spotify", "Netflix, Spotify and 2 more".
function namesOf(titles: string[]): string {
  if (titles.length <= 2) {
    return titles.join(' and ');
  }
  return `${titles.slice(0, 2).join(', ')} and ${titles.length - 2} more`;
}

// Content for a set of bills that all fire together. `label` is the "due …" phrase (dev test passes 'soon').
export function buildSummaryContent(
  group: { title: string; amount: number | null }[],
  label: string
): { title: string; body?: string } {
  const withAmount = group.filter((r) => r.amount != null);
  const total = sumBy(withAmount, (r) => r.amount ?? 0);
  if (group.length === 1) {
    return { title: `${group[0].title} due ${label}`, body: withAmount.length ? peso(total) : undefined };
  }
  return {
    title: `${namesOf(group.map((r) => r.title))} due ${label}`,
    body: withAmount.length ? `${peso(total)} total` : undefined,
  };
}

export function getExpenseReminders(
  expenses: Expense[],
  getMonthStatus: (id: string, year: number, month: number) => Status,
  getDisplayAmount: (expense: Expense, year: number, month: number) => number | null,
  cardOf: (accountId: string | null | undefined) => Account | undefined,
  now: Date
): Reminder[] {
  const months = upcomingMonths(now);
  const reminders: Reminder[] = [];
  for (const expense of expenses) {
    const daysBefore = billReminderLead(expense, cardOf(expense.accountId));
    const isOneOff = expense.recurrence === 'one-off';
    const cycles = isOneOff ? [months[0]] : months;
    for (const cycle of cycles) {
      const year = cycle.year();
      const month = cycle.month();
      if (!isOneOff && !hasCycleIn(expense, year, month)) {
        continue;
      }
      if (getMonthStatus(expense.id, year, month) !== 'unpaid') {
        continue;
      }
      const amount = getDisplayAmount(expense, year, month);
      if (isEmptyInstallmentCycle(expense, amount)) {
        continue;
      }
      reminders.push({
        title: expenseTitle(expense),
        amount,
        dueDate: getDueDateForMonth(expense.dueDay, year, month),
        daysBefore,
        target: isOneOff ? undefined : { expenseId: expense.id, year, month },
      });
    }
  }
  return reminders;
}

export function getUnpaidBillReminders(
  getCardBills: (year: number, month: number) => CardBill[],
  now: Date
): Reminder[] {
  // Statements not cut yet are estimated from the card's balance as of now.
  const reminders: Reminder[] = [];
  for (const bill of upcomingMonths(now).flatMap((month) => getCardBills(month.year(), month.month()))) {
    if (bill.isPaid || bill.remaining <= 0) {
      continue;
    }
    reminders.push({
      title: `${bill.account.name} bill`,
      amount: bill.remaining,
      dueDate: bill.dueDate,
      daysBefore: reminderLead(bill.account.reminderDaysBefore),
    });
  }
  return reminders;
}

export async function scheduleAllNotifications(reminders: Reminder[], reminderTime: string): Promise<void> {
  if (!SUPPORTED) {
    return;
  }
  try {
    await cancelAllNotifications();
    for (const fire of planReminders(reminders, reminderTime, new Date(), MAX_SCHEDULED)) {
      const single = fire.reminders.length === 1 ? fire.reminders[0] : null;
      await Notifications.scheduleNotificationAsync({
        content: {
          ...buildSummaryContent(fire.reminders, dueLabel(fire.daysBefore)),
          data: single?.target ? { ...single.target } : {},
          categoryIdentifier: single?.target ? BILL_DUE_CATEGORY : undefined,
        },
        trigger: { type: SchedulableTriggerInputTypes.DATE, date: fire.fireAt },
      });
    }
  } catch (err) {
    console.error('[notifications] scheduleAllNotifications error:', err);
  }
}
