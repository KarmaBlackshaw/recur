const SHEET_ORDER = ["pay", "confirm", "cardBill"] as const;

export type TPaySheetKind = (typeof SHEET_ORDER)[number];

// Sheets that close themselves (their onDismiss), unlike Confirm, which settles through askSettled.
export type TFormSheetKind = Exclude<TPaySheetKind, "confirm">;

export type TSheetTransferIn = { readonly [K in TPaySheetKind]: string | null };

export const NO_SHEET_TRANSFER_IN: TSheetTransferIn = { pay: null, confirm: null, cardBill: null };

export type TSheetTransferInEvent =
  | { type: "start"; sheet: TPaySheetKind; id: string }
  | { type: "dismissed"; sheet: TFormSheetKind }
  | { type: "askSettled"; captured: string | null }
  | { type: "drop" }
  | { type: "present" };

// Every set id, in SHEET_ORDER (that is the order the caller forgets them in).
const setIds = (state: TSheetTransferIn): string[] =>
  SHEET_ORDER.map((sheet) => state[sheet]).filter((id): id is string => id !== null);

// Only `sheet` holds an id.
const only = (sheet: TPaySheetKind, id: string): TSheetTransferIn => ({
  pay: sheet === "pay" ? id : null,
  confirm: sheet === "confirm" ? id : null,
  cardBill: sheet === "cardBill" ? id : null,
});

// Applies a patch (an absent field keeps its value). Keeps the caller's object when no field changes, so a reducer hook can bail out.
const withIds = (state: TSheetTransferIn, patch: Partial<TSheetTransferIn>): TSheetTransferIn => {
  const pay = patch.pay === undefined ? state.pay : patch.pay;
  const confirm = patch.confirm === undefined ? state.confirm : patch.confirm;
  const cardBill = patch.cardBill === undefined ? state.cardBill : patch.cardBill;
  if (state.pay === pay && state.confirm === confirm && state.cardBill === cardBill) {
    return state;
  }
  return { pay, confirm, cardBill };
};

export function sheetTransferInAfter(
  state: TSheetTransferIn,
  event: TSheetTransferInEvent
): { next: TSheetTransferIn; forget: readonly string[] } {
  switch (event.type) {
    case "start":
      return { next: withIds(state, only(event.sheet, event.id)), forget: [] };
    case "dismissed": {
      const held = state[event.sheet];
      return {
        next: withIds(state, event.sheet === "pay" ? { pay: null } : { cardBill: null }),
        forget: held === null ? [] : [held],
      };
    }
    case "askSettled":
      return {
        next: state.confirm === event.captured ? withIds(state, { confirm: null }) : state,
        forget: event.captured === null ? [] : [event.captured],
      };
    case "drop":
    case "present": {
      const forget = setIds(state);
      return { next: forget.length === 0 ? state : NO_SHEET_TRANSFER_IN, forget };
    }
  }
}
