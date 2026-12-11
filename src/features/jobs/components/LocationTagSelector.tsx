"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { RiAddLine, RiCloseLine, RiMapPinLine } from "@remixicon/react";
import { Chip } from "@/components/base/badges/chip";
import { cx } from "@/utils/cx";

interface LocationOption {
  label: string;
  group: string;
  type: "region" | "country" | "state" | "city";
}

interface LocationTagSelectorProps {
  selectedLocations: string[];
  onChange: (next: string[]) => void;
  maxTags?: number;
}

export function LocationTagSelector({
  selectedLocations,
  onChange,
  maxTags = 10,
}: LocationTagSelectorProps) {
  const [inputValue, setInputValue] = useState("");
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [options, setOptions] = useState<LocationOption[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setIsSearching(true);
      void (async () => {
        try {
          const res = await fetch(
            `/api/locations/search?q=${encodeURIComponent(inputValue.trim())}&limit=12`,
            { signal: controller.signal }
          );
          if (!res.ok) return;
          const data = (await res.json()) as { results?: LocationOption[] };
          if (!controller.signal.aborted && Array.isArray(data.results)) {
            setOptions(data.results);
          }
        } catch {
          // Ignore aborted requests; custom tag entry remains available
        } finally {
          if (!controller.signal.aborted) {
            setIsSearching(false);
          }
        }
      })();
    }, inputValue.trim() ? 120 : 0);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [inputValue, open]);

  const selectedLower = useMemo(
    () => new Set(selectedLocations.map((loc) => loc.toLowerCase())),
    [selectedLocations]
  );

  const suggestions = useMemo(
    () => options.filter((opt) => !selectedLower.has(opt.label.toLowerCase())),
    [options, selectedLower]
  );

  const trimmedInput = inputValue.trim();
  const canAddCustom =
    trimmedInput.length >= 2 &&
    !selectedLower.has(trimmedInput.toLowerCase()) &&
    !suggestions.some((opt) => opt.label.toLowerCase() === trimmedInput.toLowerCase());

  const addTag = (raw: string) => {
    const cleaned = raw.trim();
    if (!cleaned || selectedLocations.length >= maxTags) return;
    if (selectedLower.has(cleaned.toLowerCase())) {
      setInputValue("");
      setOpen(false);
      return;
    }
    onChange([...selectedLocations, cleaned]);
    setInputValue("");
    setHighlightedIndex(0);
    setOpen(false);
  };

  const removeTag = (target: string) => {
    onChange(selectedLocations.filter((loc) => loc !== target));
  };

  const totalOptions = suggestions.length + (canAddCustom ? 1 : 0);

  return (
    <div ref={containerRef} className="relative flex min-w-0 flex-col gap-1.5">
      <label
        htmlFor="location-tag-search"
        className="text-caption-1-semibold text-text-secondary"
      >
        Locations &amp; regions
      </label>

      <div className="relative">
        <RiMapPinLine
          className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-foreground-icon-secondary"
          aria-hidden="true"
        />
        <input
          id="location-tag-search"
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls="location-tag-listbox"
          placeholder={
            selectedLocations.length >= maxTags
              ? `Maximum ${maxTags} locations selected`
              : "Search any city, state, country, or region…"
          }
          disabled={selectedLocations.length >= maxTags}
          value={inputValue}
          maxLength={100}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setInputValue(e.target.value);
            setHighlightedIndex(0);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              if (totalOptions > 0) {
                setHighlightedIndex((prev) => (prev + 1) % totalOptions);
              }
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              if (totalOptions > 0) {
                setHighlightedIndex((prev) => (prev - 1 + totalOptions) % totalOptions);
              }
            } else if (e.key === "Enter") {
              if (!open && trimmedInput.length >= 2) {
                e.preventDefault();
                addTag(trimmedInput);
                return;
              }
              if (open && totalOptions > 0) {
                e.preventDefault();
                if (highlightedIndex < suggestions.length) {
                  addTag(suggestions[highlightedIndex].label);
                } else if (canAddCustom) {
                  addTag(trimmedInput);
                }
              }
            } else if (e.key === "Escape") {
              setOpen(false);
            } else if (
              e.key === "Backspace" &&
              inputValue.length === 0 &&
              selectedLocations.length > 0
            ) {
              removeTag(selectedLocations[selectedLocations.length - 1]);
            }
          }}
          className="min-h-11 w-full rounded-xl border border-border-button-default bg-background-primary-default ps-9 pe-3 text-body-regular text-text-primary placeholder:text-text-placeholder focus:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring disabled:opacity-60"
        />

        {open && (totalOptions > 0 || isSearching) && (
          <div
            id="location-tag-listbox"
            role="listbox"
            aria-label="Global location suggestions"
            className="absolute z-40 mt-1.5 max-h-64 w-full overflow-y-auto rounded-2xl border border-border-button-default bg-background-primary-default p-1.5 shadow-lg"
          >
            {isSearching && totalOptions === 0 && (
              <p className="px-3 py-2 text-body-2-regular text-text-tertiary">
                Searching global locations…
              </p>
            )}

            {suggestions.map((opt, idx) => {
              const active = idx === highlightedIndex;
              return (
                <button
                  key={`${opt.type}-${opt.label}`}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onClick={() => addTag(opt.label)}
                  className={cx(
                    "flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-start text-body-2-regular transition-colors",
                    active
                      ? "bg-background-secondary-hover text-text-primary"
                      : "text-text-primary hover:bg-background-secondary-hover"
                  )}
                >
                  <span className="truncate font-medium">{opt.label}</span>
                  <span className="shrink-0 text-caption-1-regular text-text-tertiary">
                    {opt.group}
                  </span>
                </button>
              );
            })}

            {canAddCustom && (
              <button
                type="button"
                role="option"
                aria-selected={highlightedIndex === suggestions.length}
                onMouseEnter={() => setHighlightedIndex(suggestions.length)}
                onClick={() => addTag(trimmedInput)}
                className={cx(
                  "flex w-full items-center gap-2 rounded-xl px-3 py-2 text-start text-body-2-regular transition-colors",
                  highlightedIndex === suggestions.length
                    ? "bg-background-secondary-hover text-text-primary"
                    : "text-text-secondary hover:bg-background-secondary-hover"
                )}
              >
                <RiAddLine className="size-4 shrink-0 text-foreground-icon-secondary" />
                <span className="truncate">
                  Add &ldquo;{trimmedInput}&rdquo;
                </span>
              </button>
            )}
          </div>
        )}
      </div>

      {selectedLocations.length > 0 && (
        <div className="mt-1 flex flex-wrap items-center gap-1.5" aria-label="Selected location tags">
          {selectedLocations.map((loc) => (
            <Chip key={loc} variant="caption" color="soft" className="gap-1 pe-1.5">
              <span>{loc}</span>
              <button
                type="button"
                aria-label={`Remove location ${loc}`}
                onClick={() => removeTag(loc)}
                className="inline-flex size-5 items-center justify-center rounded-full text-text-tertiary transition-colors hover:bg-background-secondary-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
              >
                <RiCloseLine className="size-3.5" />
              </button>
            </Chip>
          ))}
          {selectedLocations.length > 1 && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="px-1.5 py-0.5 text-caption-1-semibold text-text-tertiary transition-colors hover:text-text-primary"
            >
              Clear all
            </button>
          )}
        </div>
      )}
    </div>
  );
}
