/* eslint-env jest */
import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react";
import { Companion } from "../containers/companion/Companion";
import { loadPerformanceGraph } from "../containers/companion/loadPerformanceGraph";
import * as geometry from "./measureScorePage";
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

test("clicking a chord seeks once using the union of its measured notes", () => {
  const view = new Companion({});
  view.setState = jest.fn();
  view.tick = jest.fn();
  const seekTo = jest.fn();
  view.player = { current: { seekTo } };
  const notes = {
    a: { id: "a", x: 10, y: 30, x2: 16, y2: 40 },
    b: { id: "b", x: 12, y: 20, x2: 18, y2: 29 },
  };
  const instant = { "http://purl.org/NET/c4dm/timeline.owl#at": "P1.5S" };
  const boxes = view.renderInstantBoxes(
    notes,
    { a: instant, b: instant },
    0.25,
  );
  expect(boxes).toHaveLength(1);
  expect(boxes[0].props.style).toMatchObject({
    left: 10,
    top: 20,
    width: 8,
    height: 20,
  });
  boxes[0].props.onClick();
  expect(seekTo).toHaveBeenCalledWith(1.75, "seconds");
});

test("turning a page in feature mode keeps the chart and its worker", async () => {
  const toolkit = fakeToolkit();
  setRuntime({ toolkit: jest.fn(() => toolkit) });
  const originalWorker = Object.getOwnPropertyDescriptor(window, "Worker");
  const worker = { postMessage: jest.fn(), terminate: jest.fn() };
  Object.defineProperty(window, "Worker", {
    configurable: true,
    value: jest.fn(() => worker),
  });
  // jsdom has no SVG layout. Give each page a distinct measured barline.
  jest.spyOn(geometry, "measureScorePage").mockImplementation((svg) => ({
    notes: {},
    visualOrder: [],
    barlines: [{ x: Number(svg.dataset.page) * 10 }],
  }));
  try {
    const view = render(<Companion uri="score" />);
    await waitFor(() =>
      expect(view.container.querySelector(".score > svg")).toBeVisible(),
    );
    fireEvent.keyDown(document, { which: 86 });
    const chart = view.container.querySelector("#errorRibbon")!;
    expect(chart.querySelector(".barLineAttr")).toHaveAttribute("x1", "10");
    fireEvent.keyDown(document, { which: 39 });
    expect(view.container.querySelector(".score > svg")).toHaveAttribute(
      "data-page",
      "2",
    );
    expect(view.container.querySelector("#errorRibbon")).toBe(chart);
    expect(chart.querySelector(".barLineAttr")).toHaveAttribute("x1", "20");
    expect(worker.postMessage).toHaveBeenCalledTimes(1);
    expect(worker.terminate).not.toHaveBeenCalled();
    view.unmount();
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(toolkit.destroy).toHaveBeenCalledTimes(1);
  } finally {
    if (originalWorker) Object.defineProperty(window, "Worker", originalWorker);
    else Reflect.deleteProperty(window, "Worker");
  }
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
