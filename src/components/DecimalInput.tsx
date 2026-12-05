import { useEffect, useState } from 'react';

interface DecimalInputProps {
  value: number | null | undefined;
  onCommit: (num: number | null) => void;
  /** Value committed on blur if the user leaves the box completely empty. Defaults to null. */
  emptyFallback?: number | null;
  /** Allow negative values (e.g. mAOD elevations below datum). Defaults to false. */
  allowNegative?: boolean;
  min?: number;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
  disabled?: boolean;
}

function formatNumericValue(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '';
  }
  return String(value);
}

function parseDecimalDraft(raw: string, allowNegative: boolean): number | null {
  const normalized = raw.trim().replace(/,/g, '.');
  if (
    normalized === '' ||
    normalized === '-' ||
    normalized === '+' ||
    normalized === '.' ||
    normalized === '-.' ||
    normalized === '+.'
  ) {
    return null;
  }
  const num = Number(normalized);
  if (!Number.isFinite(num)) return null;
  if (!allowNegative && num < 0) return null;
  return num;
}

/**
 * Mobile- and desktop-friendly numeric input that preserves an empty draft while
 * the user deletes "0" or types intermediate decimals (e.g. "0.", "-5."),
 * instead of snapping back to "0" mid-edit.
 */
export function DecimalInput({
  value,
  onCommit,
  emptyFallback = null,
  allowNegative = false,
  min,
  placeholder,
  className = '',
  ariaLabel,
  disabled = false,
}: DecimalInputProps) {
  const [draft, setDraft] = useState<string>(() => formatNumericValue(value));
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!isFocused) {
      setDraft(formatNumericValue(value));
    }
  }, [value, isFocused]);

  return (
    <input
      type="text"
      inputMode="decimal"
      value={draft}
      disabled={disabled}
      aria-label={ariaLabel}
      placeholder={placeholder}
      onFocus={() => setIsFocused(true)}
      onChange={(e) => {
        const raw = e.target.value;
        // Allow digits, optional single leading minus (if allowNegative), and '.' or ','
        const cleaned = raw.replace(/[^0-9.,-]/g, '');
        setDraft(cleaned);

        if (cleaned.trim() === '') {
          if (emptyFallback === null) {
            onCommit(null);
          }
          return;
        }

        const parsed = parseDecimalDraft(cleaned, allowNegative);
        if (parsed !== null) {
          if (min !== undefined && parsed < min) {
            return;
          }
          onCommit(parsed);
        }
      }}
      onBlur={() => {
        setIsFocused(false);
        const trimmed = draft.trim();
        if (trimmed === '') {
          onCommit(emptyFallback);
          setDraft(formatNumericValue(emptyFallback));
          return;
        }
        const parsed = parseDecimalDraft(trimmed, allowNegative);
        if (parsed !== null) {
          const finalVal = min !== undefined ? Math.max(min, parsed) : parsed;
          onCommit(finalVal);
          setDraft(formatNumericValue(finalVal));
        } else {
          setDraft(formatNumericValue(value));
        }
      }}
      className={className}
    />
  );
}
