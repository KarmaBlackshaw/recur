import type { TSplitIssue } from "@/types";

export class SplitValidationError extends Error {
  readonly issues: TSplitIssue[];

  constructor(issues: TSplitIssue[]) {
    super(issues.map((issue) => issue.message).join("; "));
    this.name = "SplitValidationError";
    this.issues = issues;
  }
}
