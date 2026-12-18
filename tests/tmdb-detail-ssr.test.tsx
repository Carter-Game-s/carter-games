import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { TmdbDetail } from "@/components/media/tmdb-detail";

const languageDescriptor = Object.getOwnPropertyDescriptor(
  window.navigator,
  "language",
);

afterEach(() => {
  if (languageDescriptor)
    Object.defineProperty(window.navigator, "language", languageDescriptor);
  else delete (window.navigator as { language?: string }).language;
});

describe("TMDB detail server rendering", () => {
  it("falls back to US when the runtime exposes no browser locale", () => {
    Object.defineProperty(window.navigator, "language", {
      configurable: true,
      value: undefined,
    });

    const markup = renderToString(
      createElement(TmdbDetail, {
        kind: "tv",
        id: 2190,
        initial: {
          id: 2190,
          name: "South Park",
          first_air_date: "1997-08-13",
        },
      }),
    );

    expect(markup).toContain("South Park");
  });
});
