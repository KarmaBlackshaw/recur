export type TPaySheetKind = "pay" | "confirm";

export type TSheetTransferIn = { readonly pay: string | null; readonly confirm: string | null };

export const NO_SHEET_TRANSFER_IN: TSheetTransferIn = { pay: null, confirm: null };

export type TSheetTransferInEvent =
  | { type: "start"; sheet: TPaySheetKind; id: string }
  | { type: "payDismissed" }
  | { type: "askSettled"; captured: string | null }
  | { type: "drop" }
  | { type: "present" };

const setIds = ({ pay, confirm }: TSheetTransferIn): string[] => {
  const ids: string[] = [];
  if (pay !== null) {
    ids.push(pay);
  }
  if (confirm !== null) {
    ids.push(confirm);
  }
  return ids;
};

// Keeps the caller's object when no field changes, so a reducer hook can bail out.
const withIds = (state: TSheetTransferIn, pay: string | null, confirm: string | null): TSheetTransferIn => {
  if (state.pay === pay && state.confirm === confirm) {
    return state;
  }
  return { pay, confirm };
};

export function sheetTransferInAfter(
  state: TSheetTransferIn,
  event: TSheetTransferInEvent
): { next: TSheetTransferIn; forget: readonly string[] } {
  switch (event.type) {
    case "start":
      return {
        next: event.sheet === "pay" ? withIds(state, event.id, null) : withIds(state, null, event.id),
        forget: [],
      };
    case "payDismissed":
      return { next: withIds(state, null, state.confirm), forget: state.pay === null ? [] : [state.pay] };
    case "askSettled":
      return {
        next: state.confirm === event.captured ? withIds(state, state.pay, null) : state,
        forget: event.captured === null ? [] : [event.captured],
      };
    case "drop":
    case "present":
      return { next: state.pay === null && state.confirm === null ? state : NO_SHEET_TRANSFER_IN, forget: setIds(state) };
  }
}
