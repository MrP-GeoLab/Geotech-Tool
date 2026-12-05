import { useEffect, useRef } from 'react';

interface AutoResizeTextareaProps {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  className?: string;
  minHeightPx?: number;
  ariaLabel?: string;
}

export function AutoResizeTextarea({
  value,
  onChange,
  placeholder,
  className = '',
  minHeightPx = 40,
  ariaLabel,
}: AutoResizeTextareaProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(minHeightPx, el.scrollHeight)}px`;
  }, [value, minHeightPx]);

  return (
    <textarea
      ref={textareaRef}
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={ariaLabel}
      className={`overflow-hidden resize-y leading-snug py-2 ${className}`}
    />
  );
}
