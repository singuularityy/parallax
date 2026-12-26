import { describe, expect, it } from "vitest";
import {
  atlasCardFromText,
  hermesCardFromText,
  parseAgentCard,
  parseAtlasCard,
  parseHermesCard,
} from "./agent-card";

describe("agent card fences", () => {
  it("checks Hermes summaries and preserves the delivery rule", () => {
    const source = JSON.stringify({
      title: "رسالة مندوب",
      source: "WhatsApp",
      importance: "high",
      summary: "وصل المندوب",
      reply: "سأكون عندك",
      deliveryRule: "الدور الأرضي شقة يمين",
    });
    expect(parseHermesCard("hermes", source)?.deliveryRule).toBe("الدور الأرضي شقة يمين");
    expect(hermesCardFromText(`قبل البطاقة\n\`\`\`hermes\n${source}\n\`\`\``)?.source).toBe(
      "WhatsApp",
    );
    expect(parseHermesCard("hermes", "{} ")).toBeNull();
  });

  it("checks Atlas fit and date fields", () => {
    const source = JSON.stringify({
      title: "برنامج",
      organization: "جهة",
      deadline: "2027-01-02",
      track: "هندسة",
      fit: 92,
      summary: "فرصة",
    });
    expect(atlasCardFromText(`\`\`\`atlas\n${source}\n\`\`\``)).toMatchObject({
      fit: 92,
      organization: "جهة",
    });
    expect(
      parseAtlasCard(
        "atlas",
        JSON.stringify({ title: "x", organization: "y", track: "z", fit: 101 }),
      ),
    ).toBeNull();
  });
});

it("keeps actions from a new producer and refuses ambiguous or incomplete targets", () => {
  const card = {
    title: "Note",
    summary: "Review",
    actions: [{ actionType: "bookmark" }, { actionType: "approval", draft: "Ready" }],
  };
  const parse = (value: unknown) => parseAgentCard("agent-action", JSON.stringify(value));
  expect(parse(card)).toEqual(card);
  expect(parse({ ...card, actions: [...card.actions, ...card.actions] })).toBeNull();
  expect(
    parse({
      ...card,
      actions: [{ actionType: "approval", draft: "Ready", to: "test@example.org" }],
    }),
  ).toBeNull();
  expect(parse({ ...card, actions: [{ actionType: "shell" }] })).toBeNull();
});
