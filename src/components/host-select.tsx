"use client";

import { Check, ChevronDown, TriangleAlert, X } from "lucide-react";
import { useCallback, useId, useMemo, useRef, useState } from "react";
import { cn } from "cn";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useMessages } from "@/messages/client";
import {
  HOST_FILTER_UNSERVED,
  HOST_FILTER_VALID,
  type HostOption,
} from "@/modules/access-log/hosts";

/**
 * Host filter: a searchable list that only renders the rows in view, so a log
 * with thousands of host names still opens instantly, and that marks names
 * Caddy has no site for (bot traffic such as `sitemap.example.com` answering
 * the catch-all) in the warning color.
 */
export function HostSelect({
  value,
  options,
  onChange,
  id,
}: {
  value: string | null;
  options: HostOption[];
  onChange: (host: string | null) => void;
  id?: string;
}) {
  const { t } = useMessages();
  const h = t.hosts;
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [active, setActive] = useState(0);
  /** Mirrors `active`, so two keys in the same tick cannot pick a stale row. */
  const activeRef = useRef(0);
  const [scrollTop, setScrollTop] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  /** Row to scroll to once the list is mounted (the current host on opening). */
  const pendingScroll = useRef(0);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const listId = useId();

  const matched = useMemo(() => {
    const query = search.trim().toLowerCase();
    return query === ""
      ? options
      : options.filter((option) => option.host.toLowerCase().includes(query));
  }, [options, search]);

  const valid = options.filter((option) => option.configured).length;
  const missing = options.length - valid;

  // The groups above the names: everything, only the names Caddy serves, and
  // (when there are any) only the ones it does not.
  const groups = useMemo<Row[]>(() => {
    const rows: Row[] = [
      { value: null, label: h.all, configured: true, count: options.length },
      {
        value: HOST_FILTER_VALID,
        label: h.valid,
        configured: true,
        count: valid,
      },
    ];
    if (missing > 0) {
      rows.push({
        value: HOST_FILTER_UNSERVED,
        label: h.unserved,
        configured: true,
        count: missing,
      });
    }
    return rows;
  }, [h.all, h.valid, h.unserved, options.length, valid, missing]);

  // While filtering, the groups are not matches and would only swallow the
  // Enter key; they return with the empty search.
  const rows = useMemo<Row[]>(
    () => [
      ...(search.trim() === "" ? groups : []),
      ...matched.map((option) => ({
        value: option.host,
        label: option.host,
        configured: option.configured,
      })),
    ],
    [groups, matched, search],
  );

  // What the trigger says. A filter from the URL may name a host without
  // traffic in the range: show it, but claim nothing about its site.
  const selected = useMemo(() => {
    if (value === null) return { label: h.all, configured: true };
    if (value === HOST_FILTER_VALID)
      return { label: h.valid, configured: true };
    if (value === HOST_FILTER_UNSERVED) {
      return { label: h.unserved, configured: true };
    }
    return {
      label: value,
      configured:
        options.find((option) => option.host === value)?.configured ?? true,
    };
  }, [value, options, h.all, h.valid, h.unserved]);

  // The window on the list: a fixed row height keeps the math browser-cheap.
  const listHeight = Math.min(VISIBLE_ROWS, rows.length) * ROW_HEIGHT;
  const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const last = Math.min(
    rows.length,
    Math.ceil((scrollTop + listHeight) / ROW_HEIGHT) + OVERSCAN,
  );

  const reveal = useCallback((index: number) => {
    const list = listRef.current;
    if (!list) return;
    const top = index * ROW_HEIGHT;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (top + ROW_HEIGHT > list.scrollTop + list.clientHeight) {
      list.scrollTop = top + ROW_HEIGHT - list.clientHeight;
    }
  }, []);

  const choose = (next: string | null) => {
    setOpen(false);
    if (next !== value) onChange(next);
  };

  const setActiveRow = (index: number) => {
    activeRef.current = index;
    setActive(index);
  };

  const move = (next: number) => {
    const index = Math.min(rows.length - 1, Math.max(0, next));
    setActiveRow(index);
    reveal(index);
  };

  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (!next) return;
    const index =
      value === null
        ? 0
        : options.findIndex((option) => option.host === value) + 1;
    setSearch("");
    setScrollTop(0);
    setActiveRow(index);
    pendingScroll.current = index;
  };

  /** The list mounts with the popover: bring the current host into view. */
  const attachList = useCallback((element: HTMLDivElement | null) => {
    listRef.current = element;
    if (!element) return;
    const top = pendingScroll.current * ROW_HEIGHT;
    if (top + ROW_HEIGHT > element.clientHeight) {
      element.scrollTop = top + ROW_HEIGHT - element.clientHeight;
    }
  }, []);

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        move(active + 1);
        break;
      case "ArrowUp":
        event.preventDefault();
        move(active - 1);
        break;
      case "Home":
        event.preventDefault();
        move(0);
        break;
      case "End":
        event.preventDefault();
        move(rows.length - 1);
        break;
      case "Enter": {
        event.preventDefault();
        const row = rows[activeRef.current];
        if (row) choose(row.value);
        break;
      }
    }
  };

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          className="field inline-flex h-11 max-w-full min-w-[17rem] items-center gap-2 px-3.5 text-sm md:h-10"
        >
          <span className="sr-only">{h.label}</span>
          <span
            className={cn(
              "truncate",
              !selected.configured &&
                "text-(--viz-warning-ink,var(--ember-ink))",
            )}
          >
            {selected.label}
          </span>
          <ChevronDown
            className="ml-auto size-4 shrink-0 text-muted-foreground"
            aria-hidden
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-(--radix-popover-trigger-width) min-w-[17rem] max-w-[calc(100vw-1.5rem)] p-1.5"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          searchRef.current?.focus();
        }}
      >
        <div className="relative">
          <input
            ref={searchRef}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setActiveRow(0);
              setScrollTop(0);
              if (listRef.current) listRef.current.scrollTop = 0;
            }}
            onKeyDown={onKeyDown}
            type="text"
            role="combobox"
            aria-label={h.search}
            aria-expanded={open}
            aria-controls={`${listId}-list`}
            aria-activedescendant={
              rows[active] ? `${listId}-option-${active}` : undefined
            }
            aria-autocomplete="list"
            placeholder={h.search}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className="field h-9 w-full px-3 text-sm"
          />
          {value === null ? null : (
            <button
              type="button"
              onClick={() => choose(null)}
              aria-label={h.clear}
              className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-r-md text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>
        <div
          ref={attachList}
          id={`${listId}-list`}
          role="listbox"
          aria-label={h.label}
          onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
          style={{ height: listHeight }}
          className="mt-1.5 overflow-y-auto overscroll-contain"
        >
          <div
            style={{ height: rows.length * ROW_HEIGHT }}
            className="relative w-full"
          >
            {rows.slice(first, last).map((row, offset) => {
              const index = first + offset;
              const isSelected = row.value === value;
              return (
                <div
                  key={row.value ?? "all"}
                  id={`${listId}-option-${index}`}
                  role="option"
                  aria-selected={isSelected}
                  title={row.label}
                  aria-label={
                    row.configured ? undefined : `${row.label} — ${h.missing}`
                  }
                  onMouseMove={() => setActiveRow(index)}
                  onClick={() => choose(row.value)}
                  style={{ top: index * ROW_HEIGHT, height: ROW_HEIGHT }}
                  className={cn(
                    "absolute inset-x-0 flex cursor-default items-center gap-2 rounded-lg px-2.5 text-sm select-none",
                    index === active
                      ? "bg-accent text-accent-foreground"
                      : "text-foreground",
                  )}
                >
                  <span
                    className={cn(
                      "truncate",
                      !row.configured &&
                        "text-(--viz-warning-ink,var(--ember-ink))",
                    )}
                  >
                    {row.label}
                  </span>
                  {row.configured ? null : (
                    <TriangleAlert
                      className="size-3.5 shrink-0 text-(--viz-warning-ink,var(--ember-ink))"
                      aria-hidden
                    />
                  )}
                  {isSelected ? (
                    <Check className="ml-auto size-4 shrink-0" aria-hidden />
                  ) : row.count !== undefined && row.count > 0 ? (
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                      {row.count}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
        {matched.length === 0 && search.trim() !== "" ? (
          <p className="px-2.5 py-2 text-sm text-muted-foreground">{h.none}</p>
        ) : null}
        {missing > 0 ? (
          <p className="mt-1 flex items-center gap-1.5 border-t border-border/60 px-2.5 pt-2 pb-1 text-xs text-muted-foreground">
            <TriangleAlert
              className="size-3.5 shrink-0 text-(--viz-warning-ink,var(--ember-ink))"
              aria-hidden
            />
            {h.missingCount(missing, options.length)}
          </p>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

interface Row {
  /** `null` is "all hosts"; `@valid`/`@unserved` the group rows. */
  value: string | null;
  label: string;
  /** Whether a site serves the row's hosts; the group rows own nothing. */
  configured: boolean;
  /** Hosts the row stands for, shown on the group rows. */
  count?: number;
}

/** Row height in px: the list virtualizes on it, so it has to be exact. */
const ROW_HEIGHT = 36;
/** Rows in the scroll area before it scrolls. */
const VISIBLE_ROWS = 8;
/** Rows rendered beyond the viewport so fast scrolling shows no gaps. */
const OVERSCAN = 6;
