"use client";
import { Moon, Sun } from "lucide-react";

export function ThemeToggle() {
  const toggle = () => {
    const dark = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", dark);
    document.cookie = `theme=${dark ? "dark" : "light"}; path=/; max-age=31536000; samesite=lax`;
  };
  return (
    <button type="button" onClick={toggle} aria-label="Toggle dark mode" className="grid size-9 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink">
      <Sun className="hidden size-[18px] dark:block" /><Moon className="size-[18px] dark:hidden" />
    </button>
  );
}
