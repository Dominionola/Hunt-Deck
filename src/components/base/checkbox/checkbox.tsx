"use client";

import { forwardRef } from "react";
import { cx } from "@/utils/cx";
import type { CheckboxSize } from "./checkbox-glyph";
import { CheckboxGlyph } from "./checkbox-glyph";

export interface CheckboxProps {
  /** The checked state (controlled) */
  checked?: boolean;
  /** The initial checked state (uncontrolled) */
  defaultChecked?: boolean;
  /** Called when the checked state changes */
  onCheckedChange?: (checked: boolean) => void;
  /** Disables the checkbox */
  disabled?: boolean;
  /** Size variant */
  size?: CheckboxSize;
  /** Label text */
  label?: string;
  /** Unique identifier */
  id?: string;
  /** Name for form submission */
  name?: string;
  /** Required field */
  required?: boolean;
  /** Value for form submission */
  value?: string;
  /** Error state */
  isInvalid?: boolean;
  /** Description/help text */
  description?: string;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  (
    {
      checked,
      defaultChecked = false,
      onCheckedChange,
      disabled = false,
      size = "md",
      label,
      id,
      name,
      required = false,
      value = "on",
      isInvalid = false,
      description,
    },
    ref
  ) => {
    const isControlled = checked !== undefined;
    const [uncontrolledChecked, setUncontrolledChecked] = useState(defaultChecked);
    const currentChecked = isControlled ? checked : uncontrolledChecked;

    const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
      const newChecked = event.target.checked;
      if (!isControlled) {
        setUncontrolledChecked(newChecked);
      }
      onCheckedChange?.(newChecked);
    };

    const inputId = id || `checkbox-${Math.random().toString(36).slice(2, 9)}`;
    const descriptionId = description ? `${inputId}-desc` : undefined;

    return (
      <label
        className={cx(
          "inline-flex items-start gap-2 cursor-pointer select-none",
          disabled && "opacity-50 pointer-events-none"
        )}
      >
        <input
          ref={ref}
          type="checkbox"
          id={inputId}
          name={name}
          checked={currentChecked}
          defaultChecked={isControlled ? undefined : defaultChecked}
          onChange={handleChange}
          disabled={disabled}
          required={required}
          value={value}
          className="sr-only"
          aria-invalid={isInvalid}
          aria-describedby={descriptionId}
        />
        <CheckboxGlyph
          state={{
            isSelected: currentChecked,
            isIndeterminate: false,
            isFocusVisible: false, // We don't track focus visible here, the input handles it
            isDisabled: disabled,
            isHovered: false,
          }}
          size={size}
        />
        {(label || description) && (
          <div className="flex flex-col">
            {label && (
              <span
                className={cx(
                  "text-body-medium leading-tight",
                  size === "sm" && "text-body-2-medium",
                  isInvalid ? "text-text-error-primary" : "text-text-primary"
                )}
              >
                {label}
              </span>
            )}
            {description && (
              <p
                id={descriptionId}
                className="mt-0.5 text-caption-1-regular text-text-secondary"
              >
                {description}
              </p>
            )}
          </div>
        )}
      </label>
    );
  }
);

Checkbox.displayName = "Checkbox";

import { useState } from "react";