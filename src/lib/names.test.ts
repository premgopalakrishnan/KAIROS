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
import { lineFor } from "./lines";
test("shop names never land in a fixed line", () => {
  const L = [["a","Car or other EMI","fixed"],["b","Home loan or rent","fixed"],["c","Entertainment and other","living"],["d","Health","living"]].map(([id,name,bucket]) => ({ id, name, bucket })) as never[];
  expect((lineFor(parseLine("Maurya Cigerette Shop","2026-12-05").category, L) as {name:string}|null)?.name).toBe("Entertainment and other");
  expect((lineFor("EMI", L) as {name:string}|null)?.name).toBe("Car or other EMI");
});
test("short words don't hide inside longer ones", () => {
  const c = (s: string) => parseLine(s, "2026-12-05").category;
  expect(c("Chocolates 100")).toBe("Food & Dining");
  expect(c("Ola ride 250")).toBe("Transport");
  expect(c("auto 80")).toBe("Transport");
  expect(c("business lunch 900")).toBe("Food & Dining");
});
