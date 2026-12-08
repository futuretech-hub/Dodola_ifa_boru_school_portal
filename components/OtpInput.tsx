"use client";

import { ClipboardEvent, KeyboardEvent, useEffect, useRef } from "react";

type OtpInputProps = {
  value: string;
  onChange: (value: string) => void;
  onComplete?: (value: string) => void;
  length?: number;
  disabled?: boolean;
  autoFocus?: boolean;
  ariaLabel?: string;
};

/**
 * Six separate boxes for a one-time code, matching the pattern people already
 * know from other sites: digits advance automatically, Backspace steps back,
 * arrow keys move, and a pasted code fills every box at once.
 *
 * A single value string is the source of truth, so the parent does not have to
 * care how many elements are rendered.
 */
export function OtpInput({
  value,
  onChange,
  onComplete,
  length = 6,
  disabled = false,
  autoFocus = false,
  ariaLabel = "Six-digit verification code",
}: OtpInputProps) {
  const inputs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = value.split("").slice(0, length);
  // Pad so every box always has a slot to render, filled or not.
  while (digits.length < length) digits.push("");

  useEffect(() => {
    if (autoFocus) inputs.current[0]?.focus();
  }, [autoFocus]);

  const commit = (next: string) => {
    const clean = next.replace(/\D/g, "").slice(0, length);
    onChange(clean);
    if (clean.length === length) onComplete?.(clean);
  };

  const focusBox = (index: number) => {
    const target = Math.max(0, Math.min(length - 1, index));
    inputs.current[target]?.focus();
    inputs.current[target]?.select();
  };

  const handleChange = (index: number, raw: string) => {
    const typed = raw.replace(/\D/g, "");
    if (!typed) return;

    // Typing over a filled box, or pasting into one: spread across boxes.
    if (typed.length > 1) {
      const next = (value.slice(0, index) + typed).slice(0, length);
      commit(next);
      focusBox(next.length);
      return;
    }

    const chars = value.split("");
    chars[index] = typed;
    const next = chars.join("").replace(/\D/g, "").slice(0, length);
    commit(next);

    if (index < length - 1) focusBox(index + 1);
  };

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Backspace") {
      event.preventDefault();
      if (digits[index]) {
        const chars = value.split("");
        chars[index] = "";
        commit(chars.join(""));
        return;
      }
      if (index > 0) {
        const chars = value.split("");
        chars[index - 1] = "";
        commit(chars.join(""));
        focusBox(index - 1);
      }
      return;
    }

    if (event.key === "ArrowLeft") {
      event.preventDefault();
      focusBox(index - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      focusBox(index + 1);
    } else if (event.key === "Delete") {
      event.preventDefault();
      const chars = value.split("");
      chars[index] = "";
      commit(chars.join(""));
    }
  };

  const handlePaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, length);
    if (!pasted) return;
    event.preventDefault();
    commit(pasted);
    focusBox(pasted.length);
  };

  return (
    <div className="otp-input" role="group" aria-label={ariaLabel}>
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(element) => {
            inputs.current[index] = element;
          }}
          className={`otp-box${digit ? " is-filled" : ""}`}
          type="text"
          inputMode="numeric"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          aria-label={`Digit ${index + 1} of ${length}`}
          maxLength={1}
          value={digit}
          disabled={disabled}
          onChange={(event) => handleChange(index, event.target.value)}
          onKeyDown={(event) => handleKeyDown(index, event)}
          onPaste={handlePaste}
          onFocus={(event) => event.target.select()}
        />
      ))}
    </div>
  );
}
