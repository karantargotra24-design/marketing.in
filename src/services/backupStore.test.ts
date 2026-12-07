import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/db/sql", () => ({ asSystem: vi.fn() }));
vi.mock("@/services/backup", () => ({ exportAgency: vi.fn() }));
import { BACKUP_FILE, fileBelongsTo } from "./backupStore";

const A = "b56803dd-f84f-4924-9d9b-6b74d77afb89", B = "754a0f1f-e852-4a14-8b53-30673eefa7fa";
const good = `growth-os-${A}-2026-12-07T10-15-00.json.gz`;

describe("stored backup file names", () => {
  it("accepts the exact stored shape for its own workspace", () => {
    expect(BACKUP_FILE.test(good)).toBe(true);
    expect(fileBelongsTo(good, A)).toBe(true);
  });
  it("refuses another workspace's file", () => expect(fileBelongsTo(good, B)).toBe(false));
  it("refuses path tricks and other files", () => {
    for (const n of [`../${good}`, `${good}/..`, `growth-os-${A}-2026-12-07T10-15-00.json.gz.tmp`, `.${good}.tmp`, "/etc/passwd", `growth-os-${A}-../../x.json.gz`, ""])
      expect(fileBelongsTo(n, A)).toBe(false);
  });
});
