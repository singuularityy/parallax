import { describe, expect, it } from "vitest";
import {
  extractFeedScopes,
  filterFeedEntries,
  mediaChipLabel,
  redactFeedText,
} from "./message-feed.js";

describe("message-feed helpers", () => {
  it("formats media chips with bracketed Arabic defaults", () => {
    expect(mediaChipLabel({ kind: "image" })).toBe("[صورة]");
    expect(mediaChipLabel({ kind: "file", label: "PDF" })).toBe("[PDF]");
    expect(mediaChipLabel({ kind: "image", label: "[صورة]" })).toBe("[صورة]");
  });

  it("applies optional display redaction for emails, numbers, and secret values", () => {
    const raw = "تواصل على ops@example.org أو +966 50 123 4567 باستخدام tok_12345";
    const redacted = redactFeedText(raw, {
      enabled: true,
      secretValues: ["tok_12345"],
    });
    expect(redacted).not.toContain("ops@example.org");
    expect(redacted).not.toContain("123 4567");
    expect(redacted).not.toContain("tok_12345");
    expect(redactFeedText("رسالة عادية", { enabled: false })).toBe("رسالة عادية");
  });

  it("extracts distinct scopes and filters feed entries", () => {
    const entries = [
      { id: "1", timeLabel: "09:10", sender: "atlas", scope: "core", text: "summary" },
      { id: "2", timeLabel: "09:15", sender: "kepler", scope: "atlas-cluster", text: "note" },
      { id: "3", timeLabel: "09:20", sender: "cassini", scope: "atlas-cluster", text: "verified" },
    ];
    expect(extractFeedScopes(entries)).toEqual(["core", "atlas-cluster"]);
    expect(filterFeedEntries(entries, "atlas-cluster").map((e) => e.id)).toEqual(["2", "3"]);
    expect(filterFeedEntries(entries, null)).toHaveLength(3);
  });
});
