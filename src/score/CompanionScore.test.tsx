/* eslint-env jest */
import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { Companion } from "../containers/companion/Companion";
import FeatureVis from "../containers/companion/FeatureVis";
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

const tl = "http://purl.org/NET/c4dm/timeline.owl#";
const embodiment = "http://purl.org/vocab/frbr/core#embodimentOf";
const played = {
  [tl + "at"]: "P1S",
  [embodiment]: { "@id": "#note-1" },
};
const extra = {
  [tl + "at"]: "P1.5S",
  [embodiment]: { "@id": "https://terms.trompamusic.eu/maps#inserted_G4" },
};

beforeEach(() => {
  jest.mocked(loadPerformanceGraph).mockResolvedValue({
    segments: [],
    performances: [],
    instants: [played, extra].map((instant) => ({
      ...instant,
      [tl + "onTimeLine"]: { "@id": "practice" },
    })),
    annotations: [],
    currentScore: "score.mei",
    mei: "<mei/>",
  });
});
const originalWorker = Object.getOwnPropertyDescriptor(window, "Worker");
afterEach(() => {
  if (originalWorker) Object.defineProperty(window, "Worker", originalWorker);
  else Reflect.deleteProperty(window, "Worker");
  setRuntime();
  jest.restoreAllMocks();
});

function installWorker() {
  const worker = {
    postMessage: jest.fn(),
    terminate: jest.fn(),
    onmessage: null as null | ((event: MessageEvent) => void),
  };
  Object.defineProperty(window, "Worker", {
    configurable: true,
    value: jest.fn(() => worker),
  });
  return worker;
}

test("a late worker result cannot erase the current recording's extra note", () => {
  const worker = installWorker();
  const toolkit = fakeToolkit();
  const committedPage = {
    score: { mei: toolkit.getMEI(), timemap: toolkit.renderToTimemap() },
    geometry: {
      notes: { "note-1": { id: "note-1", x: 10, x2: 16 } },
      visualOrder: ["note-1"],
      barlines: [],
    },
  };
  const chart = (timeline: string) => (
    <FeatureVis
      committedPage={committedPage}
      instantsByNoteId={{ [timeline]: { "note-1": played } }}
      instantsByPerfTime={{ [timeline]: [played, extra] }}
      performanceErrors={{ [timeline]: { inserted: [extra] } }}
      performedElements={{}}
    />
  );
  const view = render(chart("first"));
  view.rerender(chart("second"));
  const [[first], [second]] = worker.postMessage.mock.calls;
  const reply = (requestId: number, result: object) =>
    act(() => {
      worker.onmessage?.(
        new MessageEvent("message", { data: { requestId, result } }),
      );
    });
  reply(second.requestId, { second: [{ qstamp: 0, instant: extra }] });
  expect(
    view.container.querySelector("#errorRibbon .inserted"),
  ).toBeInTheDocument();
  reply(first.requestId, { first: [{ qstamp: 0, instant: extra }] });
  expect(
    view.container.querySelector("#errorRibbon .inserted"),
  ).toBeInTheDocument();
});

test("turning a page updates the ribbon without repeating performance calculations", async () => {
  const toolkit = fakeToolkit();
  setRuntime({ toolkit: jest.fn(() => toolkit) });
  const worker = installWorker();
  // jsdom has no SVG layout. Give each page a distinct measured barline.
  jest.spyOn(geometry, "measureScorePage").mockImplementation((svg) => ({
    notes: {},
    visualOrder: [],
    barlines: [{ x: Number(svg.dataset.page) * 10 }],
  }));
  const view = render(<Companion uri="score" />);
  await waitFor(() =>
    expect(view.container.querySelector(".score > svg")).toBeVisible(),
  );
  fireEvent.keyDown(document, { which: 86 });
  const barline = () =>
    view.container.querySelector("#errorRibbon .barLineAttr");
  expect(barline()).toHaveAttribute("x1", "10");
  expect(worker.postMessage).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(document, { which: 39 });
  expect(view.container.querySelector(".score > svg")).toHaveAttribute(
    "data-page",
    "2",
  );
  expect(barline()).toHaveAttribute("x1", "20");
  expect(worker.postMessage).toHaveBeenCalledTimes(1);
  expect(worker.terminate).not.toHaveBeenCalled();
  view.unmount();
  expect(worker.terminate).toHaveBeenCalledTimes(1);
  expect(toolkit.destroy).toHaveBeenCalledTimes(1);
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
