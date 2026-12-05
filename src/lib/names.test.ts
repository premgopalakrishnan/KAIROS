import { parseLine } from "./parse";
import { test, expect } from "vitest";
test("names", () => {
  const c = (s: string) => parseLine(s, "2026-12-05").category;
  expect(c("Maurya Cigerette Shop")).toBe("Entertainment");
  expect(c("Sri Balaji Medical")).toBe("Health");
  expect(c("Iyengar Bakery")).toBe("Food & Dining");
  expect(c("Fresh Mart")).toBe("Groceries");
  expect(c("Raj Textile Shop")).toBe("Shopping");
  expect(c("250 auto cash")).toBe("Transport");
});
