// Which state the shortfall callout is in. An overdraft on the field wins over a receipt:
// with a source it is "covered" (the callout carries a button), otherwise "deadEnd" (no button).
// Outside an overdraft the callout shows the receipt if there is one, else it stays hidden.
export type TShortfallCalloutState = "hidden" | "covered" | "deadEnd" | "receipt";

export function shortfallCalloutState({
  isFieldOverdraft,
  sourceId,
  isArchived,
  hasReceipt,
}: {
  isFieldOverdraft: boolean;
  sourceId: string | undefined;
  isArchived: boolean;
  hasReceipt: boolean;
}): TShortfallCalloutState {
  if (isFieldOverdraft) {
    if (sourceId && !isArchived) {
      return "covered";
    }
    return "deadEnd";
  }
  if (hasReceipt) {
    return "receipt";
  }
  return "hidden";
}
