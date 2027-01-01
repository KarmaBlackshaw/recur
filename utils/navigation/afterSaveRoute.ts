import { HOME_ORIGIN } from "@/constants/formOrigin";

export type TActivityLanding = { year: string; month: string; period: "month"; reset: string };

export type TAfterSave =
  | { kind: "back" }
  | { kind: "activity"; href: { pathname: "/expenses"; params: TActivityLanding } };

export type TAfterSaveInput = {
  from: string | undefined;
  isEditing: boolean;
  isRecurring: boolean;
  date: string;
  token: string;
};

export function afterSaveRoute({ from, isEditing, isRecurring, date, token }: TAfterSaveInput): TAfterSave {
  if (from !== HOME_ORIGIN || isEditing || isRecurring) {
    return { kind: "back" };
  }
  const day = new Date(date);
  return {
    kind: "activity",
    href: {
      pathname: "/expenses",
      params: { year: String(day.getFullYear()), month: String(day.getMonth()), period: "month", reset: token },
    },
  };
}
