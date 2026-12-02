import assert from "node:assert/strict";
import { formatDateAgo } from "../utils/dates/formatDateAgo.ts";

const today = "2026-12-02";
assert.equal(formatDateAgo("2026-12-02T18:30:00", today), "Today · Dec 2, 2026");
assert.equal(formatDateAgo("2026-12-01", today), "Dec 1, 2026 · 1 day ago");
assert.equal(formatDateAgo("2026-11-20", today), "Nov 20, 2026 · 12 days ago");
assert.equal(formatDateAgo("2026-11-02", today), "Nov 2, 2026 · 1 month ago");
assert.equal(formatDateAgo("2026-09-03", today), "Sep 3, 2026 · 2 months ago");
assert.equal(formatDateAgo("2025-12-02", today), "Dec 2, 2025 · 1 year ago");
assert.equal(formatDateAgo("2023-06-01", today), "Jun 1, 2023 · 3 years ago");
assert.equal(formatDateAgo("2026-12-05", today), "Dec 5, 2026");

console.log("date-ago-check ok");
