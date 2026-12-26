import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ParallaxCard } from "./parallax-card.web";

describe("ParallaxCard", () => {
  it("renders each typed card variant", () => {
    const roster = renderToStaticMarkup(<ParallaxCard variant="roster" />);
    expect(roster).toContain("nexus");
    expect(roster).toContain("atlas-cluster");

    const schedule = renderToStaticMarkup(
      <ParallaxCard
        variant="schedule"
        payload={{ title: "schedule marker", days: [], upcoming: [] }}
      />,
    );
    expect(schedule).toContain("schedule marker");

    const feed = renderToStaticMarkup(
      <ParallaxCard
        variant="feed"
        payload={{
          title: "feed marker",
          entries: [
            {
              id: "entry-1",
              timeLabel: "09:15",
              sender: "atlas",
              scope: "core",
              text: "verified note",
            },
          ],
        }}
      />,
    );
    expect(feed).toContain("feed marker");
    expect(feed).toContain("verified note");
  });
});
