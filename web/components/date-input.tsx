"use client";

import { useEffect, useMemo, useRef, useState } from "react";

type DateInputProps = {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
};

function normalizeDate(value: string) {
  if (!value) {
    return null;
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return date;
}

function formatDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function buildMonthMatrix(year: number, monthIndex: number) {
  const first = new Date(year, monthIndex, 1);
  const firstWeekday = first.getDay() === 0 ? 7 : first.getDay();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const matrix: number[][] = [];
  let currentDay = 1;

  for (let row = 0; row < 6; row += 1) {
    const rowDays: number[] = [];

    for (let col = 1; col <= 7; col += 1) {
      if (row === 0 && col < firstWeekday) {
        rowDays.push(0);
      } else if (currentDay > daysInMonth) {
        rowDays.push(0);
      } else {
        rowDays.push(currentDay);
        currentDay += 1;
      }
    }

    matrix.push(rowDays);
  }

  return matrix;
}

export function DateInput(props: DateInputProps) {
  const { value, onChange, placeholder, disabled } = props;

  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const initialDate = useMemo(() => normalizeDate(value) ?? new Date(), [value]);

  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate.getMonth());

  const [internalValue, setInternalValue] = useState(value);

  useEffect(() => {
    setInternalValue(value);
  }, [value]);

  useEffect(() => {
    const nextBase = normalizeDate(value);

    if (nextBase) {
      setViewYear(nextBase.getFullYear());
      setViewMonth(nextBase.getMonth());
    }
  }, [value]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
    }

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [open]);

  const monthMatrix = useMemo(
    () => buildMonthMatrix(viewYear, viewMonth),
    [viewYear, viewMonth],
  );

  const monthLabel = useMemo(
    () => `${viewYear} 年 ${viewMonth + 1} 月`,
    [viewYear, viewMonth],
  );

  const selectedKey = internalValue || "";

  function handleSelectDay(day: number) {
    if (!day || disabled) {
      return;
    }

    const date = new Date(viewYear, viewMonth, day);
    const next = formatDate(date);

    setInternalValue(next);
    onChange(next);
    setOpen(false);
  }

  function handleToggleOpen() {
    if (disabled) {
      return;
    }

    setOpen((previous) => !previous);
  }

  function handleClear(event: React.MouseEvent) {
    event.stopPropagation();
    if (disabled) return;
    setInternalValue("");
    onChange("");
    setOpen(false);
  }

  function handlePrevMonth() {
    if (disabled) {
      return;
    }

    const nextMonth = viewMonth - 1;

    if (nextMonth < 0) {
      setViewYear((previous) => previous - 1);
      setViewMonth(11);
    } else {
      setViewMonth(nextMonth);
    }
  }

  function handleNextMonth() {
    if (disabled) {
      return;
    }

    const nextMonth = viewMonth + 1;

    if (nextMonth > 11) {
      setViewYear((previous) => previous + 1);
      setViewMonth(0);
    } else {
      setViewMonth(nextMonth);
    }
  }

  return (
    <div className="relative inline-block w-full text-xs" ref={containerRef}>
      <button
        type="button"
        className="flex w-full items-center justify-between rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-left text-sm text-zinc-50 outline-none ring-0 focus:border-emerald-500 group"
        onClick={handleToggleOpen}
        disabled={disabled}
      >
        <span className={internalValue ? "" : "text-zinc-500"}>
          {internalValue || placeholder || "请选择日期"}
        </span>
        <div className="flex items-center gap-2">
          {internalValue && !disabled && (
            <div
              role="button"
              tabIndex={0}
              className="hidden text-zinc-500 hover:text-zinc-300 group-hover:block"
              onClick={handleClear}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  handleClear(e as unknown as React.MouseEvent);
                }
              }}
            >
              ✕
            </div>
          )}
          <span className="text-[11px] text-zinc-500">▼</span>
        </div>
      </button>
      {open && (
        <div className="absolute z-40 mt-1 w-64 rounded-md border border-zinc-800 bg-zinc-950 p-3 shadow-lg">
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              className="rounded px-2 py-1 text-[11px] text-zinc-400 hover:bg-zinc-900"
              onClick={handlePrevMonth}
            >
              上一月
            </button>
            <div className="text-[11px] font-medium text-zinc-200">
              {monthLabel}
            </div>
            <button
              type="button"
              className="rounded px-2 py-1 text-[11px] text-zinc-400 hover:bg-zinc-900"
              onClick={handleNextMonth}
            >
              下一月
            </button>
          </div>
          <div className="mb-1 grid grid-cols-7 gap-1 text-[11px] text-zinc-500">
            <div className="text-center">
              一
            </div>
            <div className="text-center">
              二
            </div>
            <div className="text-center">
              三
            </div>
            <div className="text-center">
              四
            </div>
            <div className="text-center">
              五
            </div>
            <div className="text-center">
              六
            </div>
            <div className="text-center">
              日
            </div>
          </div>
          <div className="grid grid-cols-7 gap-1 text-[11px]">
            {monthMatrix.map((row, rowIndex) => (
              row.map((day, colIndex) => {
                const key = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                const isSelected = day !== 0 && key === selectedKey;

                return (
                  <button
                    type="button"
                    key={`${rowIndex}-${colIndex}`}
                    className={`h-7 rounded text-center ${
                      day === 0
                        ? "cursor-default text-transparent"
                        : isSelected
                          ? "bg-emerald-500 text-zinc-950"
                          : "text-zinc-200 hover:bg-zinc-900"
                    }`}
                    onClick={() => handleSelectDay(day)}
                    disabled={day === 0}
                  >
                    {day === 0 ? "-" : day}
                  </button>
                );
              })
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

