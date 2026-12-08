#!/usr/bin/env node
/**
 * Self-test for the six-box OTP input rules.
 *
 *   npm run test:otp
 *
 * The component's behaviour is derived from these rules: digits advance the
 * caret, paste spreads across boxes, non-digits are ignored, and Backspace
 * clears then steps back. Testing the rules here keeps them honest without a
 * browser.
 */

const LENGTH = 6;

/** Mirrors `commit` + the single/multi character branches of `handleChange`. */
function typeAt(value, rawTyped, index) {
  const typed = rawTyped.replace(/\D/g, "");
  if (!typed) return value;
  if (typed.length > 1) return (value.slice(0, index) + typed).slice(0, LENGTH);
  const chars = value.split("");
  chars[index] = typed;
  return chars.join("").replace(/\D/g, "").slice(0, LENGTH);
}

/** Mirrors the Backspace branch of `handleKeyDown`. */
function backspaceAt(value, index) {
  if (value[index]) {
    const chars = value.split("");
    chars[index] = "";
    return { value: chars.join(""), focus: index };
  }
  if (index > 0) {
    const chars = value.split("");
    chars[index - 1] = "";
    return { value: chars.join(""), focus: index - 1 };
  }
  return { value, focus: index };
}

let passed = 0;
let failed = 0;
const check = (name, condition) => {
  if (condition) {
    passed += 1;
    console.log(`  passed  ${name}`);
  } else {
    failed += 1;
    console.log(`  FAILED  ${name}`);
  }
};

console.log("\nTyping");
check("one digit lands in its box", typeAt("", "1", 0) === "1");
check(
  "digits typed in order build the code",
  ["1", "2", "3", "4", "5", "6"].reduce((value, digit, index) => typeAt(value, digit, index), "") === "123456",
);
check("typing into a later box keeps earlier digits", typeAt("123", "9", 3) === "1239");
check("letters are ignored", typeAt("", "abc", 0) === "");
check("symbols are ignored", typeAt("", "!@#", 0) === "");

console.log("\nPasting");
check("a six-digit paste fills every box", typeAt("", "123456", 0) === "123456");
check("a formatted paste is stripped of separators", typeAt("", "12 34-56", 0) === "123456");
check("an over-long paste is truncated to six", typeAt("", "1234567890", 0) === "123456");
check("a paste into a later box prepends what exists", typeAt("12", "3456", 2) === "123456");

console.log("\nBackspace");
const filled = backspaceAt("123", 2);
check("clears a filled box first", filled.value === "12" && filled.focus === 2);
const empties = backspaceAt("123", 3);
check("on an empty box it steps back and clears", empties.value === "12" && empties.focus === 2);
const atStart = backspaceAt("", 0);
check("at the first box it does nothing", atStart.value === "" && atStart.focus === 0);

console.log("\nCompletion");
check("the sixth digit completes the code", typeAt("12345", "6", 5).length === LENGTH);
check("five digits do not complete", typeAt("1234", "5", 4).length !== LENGTH);
check("input never exceeds six", typeAt("123456", "7", 5).length === LENGTH);

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed === 0 ? 0 : 1);
