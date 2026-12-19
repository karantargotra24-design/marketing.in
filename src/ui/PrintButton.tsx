"use client";
import { Printer } from "lucide-react";
import { btn } from "./kit";
export function PrintButton() {
  return <button type="button" onClick={() => window.print()} className={btn("primary")}><Printer className="size-4" />Print / save PDF</button>;
}
