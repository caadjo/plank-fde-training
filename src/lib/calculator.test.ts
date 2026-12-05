import { expect, it } from "vitest";
import { calculate } from "./calculator";

it.each([
  ["1234 * 5678", 7_006_652],
  ["2 + 3 * 4", 14],
  ["(2 + 3) * 4", 20],
  ["2 ^ 3 ^ 2", 512],
  ["-2 ^ 2 + 2 ^ -2", -3.75],
  ["20 / 5 % 3 - 1", 0],
  ["+.5 + 1e-3", 0.501],
])("evaluates %s", (expression, result) => {
  expect(calculate(expression)).toBe(result);
});

it.each([
  ["2 / (1 - 1)", /zero/],
  ["5 % 0", /zero/],
  ["(4 + 3", /parenthesis/],
  ["2 3", /Unexpected token/],
  ["2 +", /Expected a number/],
  ["2 ** 4", /Expected a number/],
  ["1e999", /finite/],
  ["sqrt(9)", /Unexpected character/],
  ["", /Expected a number/],
])("rejects %j", (expression, error) => {
  expect(() => calculate(expression)).toThrow(error);
});
