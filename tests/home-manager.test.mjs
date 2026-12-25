import { test } from "node:test";
import assert from "node:assert/strict";
import { localDate, reminderStatus, equipmentServiceCategory, EQUIPMENT_CATEGORIES } from "../src/lib/home-manager.ts";

test("due dates include today, 14 days, overdue and future dates", () => {
  const today = "2026-12-26";
  assert.equal(reminderStatus(null, today), "unset");
  assert.equal(reminderStatus("2026-12-25", today), "overdue");
  assert.equal(reminderStatus(today, today), "due-soon");
  assert.equal(reminderStatus("2027-01-09", today), "due-soon");
  assert.equal(reminderStatus("2027-01-10", today), "scheduled");
});
test("local date stays in YYYY-MM-DD format without UTC conversion", () => {
  assert.equal(localDate(new Date(2026, 11, 26, 0, 1)), "2026-12-26");
});
test("every equipment category maps to a supported provider search category", () => {
  for (const category of EQUIPMENT_CATEGORIES) assert.ok(equipmentServiceCategory[category]);
});
