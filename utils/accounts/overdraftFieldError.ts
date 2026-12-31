// Which `error` value a form field gets. An overdraft returns `true` (the coral
// border only): the ShortfallCallout carries the message, so the text never shows twice.
export function overdraftFieldError({
  fieldError,
  overdraftMessage,
  isShown,
}: {
  fieldError: string | undefined;
  overdraftMessage: string | undefined;
  isShown: boolean;
}): string | true | undefined {
  if (overdraftMessage && fieldError === overdraftMessage) {
    return true;
  }
  return isShown ? fieldError : undefined;
}
