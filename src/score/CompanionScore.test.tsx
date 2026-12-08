/* eslint-env jest */
import React from "react";
import { render } from "@testing-library/react";
import { Companion } from "../containers/companion/Companion";
import { loadPerformanceGraph } from "../containers/companion/loadPerformanceGraph";
import { fakeToolkit, setRuntime } from "./testToolkit";

jest.mock("../containers/companion/loadPerformanceGraph", () => ({
  loadPerformanceGraph: jest.fn(),
}));
jest.mock("../containers/companion/MidiPlayer", () => ({
  MidiPlayer: () => null,
}));
jest.mock("../containers/companion/AuthenticatedMediaPlayer", () => () => null);

beforeEach(() => {
  jest.mocked(loadPerformanceGraph).mockResolvedValue({
    segments: [],
    performances: [],
    instants: [],
    annotations: [],
    currentScore: "score.mei",
    mei: "<mei/>",
  });
});
afterEach(() => {
  setRuntime();
  jest.restoreAllMocks();
});

test("a missing score SVG shows the page error and releases the toolkit", async () => {
  jest.spyOn(console, "error").mockReturnValue(undefined);
  const toolkit = fakeToolkit();
  toolkit.renderToSVG.mockReturnValue("<div></div>");
  setRuntime({ toolkit: jest.fn(() => toolkit) });
  const view = render(<Companion uri="score" />);
  expect(await view.findByRole("alert")).toBeVisible();
  expect(toolkit.destroy).toHaveBeenCalledTimes(1);
});
