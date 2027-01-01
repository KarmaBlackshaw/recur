import { OverdraftError } from "@/utils/accounts/OverdraftError";
import { BillPaymentError } from "@/utils/expenses/BillPaymentError";

// A refusal is the app saying no on purpose (overdraft, bill rule), not a failure worth logging as an error.
export function isPaymentRefusal(error: unknown): error is OverdraftError | BillPaymentError {
  return error instanceof OverdraftError || error instanceof BillPaymentError;
}
