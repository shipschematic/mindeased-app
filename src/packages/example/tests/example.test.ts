import { greet } from "../index";

function assertEqual(actual: string, expected: string): void {
  if (actual !== expected) {
    throw new Error(`Expected "${expected}", got "${actual}"`);
  }
}

assertEqual(greet("World"), "Hello, World!");
