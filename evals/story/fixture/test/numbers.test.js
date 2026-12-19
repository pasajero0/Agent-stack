import assert from "node:assert/strict";
import { test } from "node:test";
import { sum } from "../src/numbers.js";

test("sum adds the numbers of a list", () => {
  assert.equal(sum([1, 2, 3]), 6);
});

test("sum of an empty list is 0", () => {
  assert.equal(sum([]), 0);
});
