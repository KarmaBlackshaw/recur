import { isPaymentRefusal } from "@/utils/accounts/isPaymentRefusal";

export function logFailure(error: unknown, message?: string) {
  if (isPaymentRefusal(error)) {
    return;
  }
  if (message === undefined) {
    console.error(error);
    return;
  }
  console.error(message, error);
}
