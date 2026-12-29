"use client";

import * as React from "react";
import { Icon } from "../icons";
import { normalizeSearchText } from "~/shared/persian";
import { cn } from "./cn";
import { controlClass } from "./field";
import { Portal, useDismissable, useFloatingPosition } from "./overlay";

export type ComboboxOption =
  | string
  | {
      value: string;
      label: string;
    };

export interface ComboboxProps {
  options: readonly ComboboxOption[];
  value?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  emptyText?: string;
  className?: string;
  id?: string;
  /** Hidden input with the picked value, for a plain <form>. */
  name?: string;
  disabled?: boolean;
  required?: boolean;
  /** Only values from `options`: on blur, free text snaps to a matching option or reverts. */
  strict?: boolean;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}

type NormalizedOption = { value: string; label: string };

/** Arabic ي/ك, alef-madda, ZWNJ, spaces and Persian/Arabic digits don't break a match:
 *  «علي اباد» finds «علی‌آباد» and «158» finds «صندلی ۱۵۸». */
function fold(value: string) {
  return normalizeSearchText(value).replace(/\s+/g, "");
}

/** Number of original characters covered by a folded prefix, for highlighting. */
function foldedPrefixLength(label: string, foldedQuery: string) {
  if (!foldedQuery) return 0;
  let folded = "";
  let index = 0;
  for (const ch of label) {
    folded += fold(ch);
    index += ch.length;
    if (folded.length >= foldedQuery.length) break;
  }
  return index;
}

function normalize(options: readonly ComboboxOption[]): NormalizedOption[] {
  return options.map((option) =>
    typeof option === "string" ? { value: option, label: option } : option,
  );
}

/**
 * کمبوباکس (adapted from vibefarsi.ir/components/combobox). An input with
 * live suggestions: typing filters by prefix first, then by substring; arrow
 * keys move, Enter picks, Escape closes. Works inside modals through the
 * shared overlay portal.
 */
export function Combobox({
  options,
  value = "",
  onChange,
  placeholder = "جست‌وجو…",
  emptyText = "چیزی پیدا نشد",
  className,
  id,
  name,
  disabled,
  required,
  strict,
  ...aria
}: ComboboxProps) {
  const items = React.useMemo(() => normalize(options), [options]);
  const selected = items.find((option) => option.value === value);
  const display = selected?.label ?? "";
  const [query, setQuery] = React.useState(display);
  const [synced, setSynced] = React.useState({ value, display });
  const [open, setOpen] = React.useState(false);
  const [index, setIndex] = React.useState(0);
  const [inline, setInline] = React.useState(false);
  const listId = React.useId();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);

  // On phones the list opens in flow right under the input instead of in a
  // fixed portal: the on-screen keyboard resizes the visual viewport after the
  // first tap, which left a fixed panel floating at its pre-keyboard position
  // until the next interaction.
  React.useEffect(() => {
    const query = window.matchMedia("(max-width: 639px)");
    const sync = () => setInline(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  // The parent changed the value (reset, opened modal, swapped member): show it.
  if (value !== synced.value || display !== synced.display) {
    setSynced({ value, display });
    setQuery(display);
  }

  const q = query.trim();
  const foldedQuery = fold(q);
  const filtered = React.useMemo(() => {
    if (!foldedQuery || q === display) return items;
    const folded = items.map((option) => fold(option.label));
    const starts: NormalizedOption[] = [];
    const contains: NormalizedOption[] = [];
    items.forEach((option, index) => {
      const label = folded[index];
      if (label.startsWith(foldedQuery)) starts.push(option);
      else if (label.includes(foldedQuery)) contains.push(option);
    });
    return [...starts, ...contains];
  }, [items, q, display, foldedQuery]);

  React.useEffect(() => {
    if (!open) return;
    const active = panelRef.current?.querySelector<HTMLElement>(
      `[data-index="${index}"]`,
    );
    active?.scrollIntoView({ block: "nearest" });
  }, [open, index]);

  function pick(option: NormalizedOption) {
    setQuery(option.label);
    onChange?.(option.value);
    setOpen(false);
    setIndex(0);
  }

  function commit() {
    setOpen(false);
    if (!strict) return;
    if (query === display) return;
    const f = fold(query.trim());
    const exact = f
      ? items.find(
          (option) => fold(option.label) === f || fold(option.value) === f,
        )
      : undefined;
    if (exact) {
      pick(exact);
    } else if (!f && value) {
      setQuery("");
      onChange?.("");
    } else {
      setQuery(display);
    }
  }

  const commitRef = React.useRef(commit);
  commitRef.current = commit;

  const close = React.useCallback(() => {
    setOpen(false);
    commitRef.current();
  }, []);

  useDismissable({
    open,
    onClose: close,
    triggerRef: rootRef,
    floatingRef: panelRef,
  });
  const position = useFloatingPosition({
    open: open && !inline,
    triggerRef: rootRef,
    floatingRef: panelRef,
    align: "start",
    offset: 4,
    matchWidth: true,
    estimatedHeight: 224,
  });

  const activeId =
    open && filtered[index] ? `${listId}-option-${index}` : undefined;

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <div className="relative">
        <input
          ref={inputRef}
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeId}
          {...aria}
          aria-required={required || undefined}
          disabled={disabled}
          required={required}
          autoComplete="off"
          value={query}
          placeholder={placeholder}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            setIndex(0);
          }}
          onClick={() => {
            if (!disabled) setOpen(true);
          }}
          onFocus={(event) => {
            // Focusing the field (for example when a modal opens) must not
            // pop the options open on its own; click, typing or arrow keys do.
            if (query === display) event.currentTarget.select();
          }}
          onBlur={() => commit()}
          onKeyDown={(event) => {
            if (disabled) return;
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setOpen(true);
              setIndex((current) =>
                Math.min(Math.max(filtered.length - 1, 0), current + 1),
              );
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setOpen(true);
              setIndex((current) => Math.max(0, current - 1));
            } else if (event.key === "Enter" && open && filtered[index]) {
              event.preventDefault();
              pick(filtered[index]);
            } else if (event.key === "Escape" && open) {
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
              setQuery(display);
            } else if (event.key === "Tab") {
              commit();
            }
          }}
          className={cn(controlClass, "pe-9")}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label="نمایش گزینه‌ها"
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (disabled) return;
            if (document.activeElement !== inputRef.current) {
              inputRef.current?.focus();
            } else {
              setOpen((current) => !current);
            }
          }}
          className="absolute inset-y-0 end-0 flex w-9 items-center justify-center text-ink-500 transition-colors hover:text-ink-800 disabled:pointer-events-none disabled:opacity-50"
        >
          <Icon
            name="chevron-down"
            className={cn("h-4 w-4 transition-transform", open && "rotate-180")}
          />
        </button>
      </div>
      {name ? <input type="hidden" name={name} value={value} /> : null}
      {open
        ? (() => {
            const list = (
              <ul
                id={listId}
                role="listbox"
                aria-label={aria["aria-label"] ?? "پیشنهادها"}
                className="max-h-56 w-full overflow-auto overscroll-contain rounded-xl border border-ink-200 bg-popover p-1 text-xs leading-6 text-popover-foreground shadow-pop"
              >
                {filtered.length === 0 ? (
                  <li className="px-2.5 py-2 text-ink-500">{emptyText}</li>
                ) : (
                  filtered.map((option, optionIndex) => {
                    const active = optionIndex === index;
                    const selectedOption = option.value === value;
                    const optionFolded = fold(option.label);
                    const prefixMatch =
                      Boolean(foldedQuery) &&
                      q !== display &&
                      optionFolded.startsWith(foldedQuery);
                    const prefixLength = prefixMatch
                      ? foldedPrefixLength(option.label, foldedQuery)
                      : 0;
                    return (
                      <li
                        key={option.value}
                        id={`${listId}-option-${optionIndex}`}
                        role="option"
                        data-index={optionIndex}
                        aria-selected={selectedOption}
                        onMouseDown={(event) => {
                          event.preventDefault();
                          pick(option);
                        }}
                        onMouseEnter={() => setIndex(optionIndex)}
                        className={cn(
                          "flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 transition-colors",
                          active && "bg-ink-100",
                          selectedOption && "font-semibold text-brand-800",
                        )}
                      >
                        <span className="min-w-0 break-words">
                          {prefixMatch ? (
                            <>
                              <span className="font-semibold">
                                {option.label.slice(0, prefixLength)}
                              </span>
                              {option.label.slice(prefixLength)}
                            </>
                          ) : (
                            option.label
                          )}
                        </span>
                        {selectedOption ? (
                          <Icon name="check" className="h-3.5 w-3.5 shrink-0" />
                        ) : null}
                      </li>
                    );
                  })
                )}
              </ul>
            );
            if (inline) {
              return (
                <div ref={panelRef} className="relative z-20 mt-1">
                  {list}
                </div>
              );
            }
            return (
              <Portal>
                <div
                  ref={panelRef}
                  style={
                    position ?? { position: "fixed", top: -9999, left: -9999 }
                  }
                  className="z-tooltip"
                >
                  {list}
                </div>
              </Portal>
            );
          })()
        : null}
    </div>
  );
}
