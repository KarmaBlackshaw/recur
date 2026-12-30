interface TResolvePayPaymentIdInput {
  requestedId: string | undefined;
  paymentIds: readonly string[];
  isPaid: boolean;
}

export function resolvePayPaymentId({ requestedId, paymentIds, isPaid }: TResolvePayPaymentIdInput): string | undefined {
  if (requestedId !== undefined && paymentIds.includes(requestedId)) {
    return requestedId;
  }
  return isPaid ? paymentIds.at(-1) : undefined;
}
