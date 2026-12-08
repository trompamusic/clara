/* global jest, beforeEach, afterEach, test, expect */
import { renderToStaticMarkup } from "react-dom/server";
import { Companion } from "./Companion";

jest.mock("../../score/ClaraScore", () => () => null);
jest.mock("../../score/PageControls", () => () => null);
jest.mock("./loadPerformanceGraph", () => ({}));
jest.mock("./FeatureVis", () => () => null);
jest.mock("./MidiPlayer", () => ({ MidiPlayer: () => null }));
jest.mock("./AuthenticatedMediaPlayer", () => () => null);

const timeline = "https://example.org/timeline";
const performance = {
  "@id": "https://example.org/performance",
  "http://www.w3.org/2000/01/rdf-schema#label": "Morning practice",
  "http://purl.org/ontology/mo/recorded_as": {
    "http://purl.org/ontology/mo/available_as": { "@id": "take.mid" },
    "http://purl.org/ontology/mo/time": {
      "http://purl.org/NET/c4dm/timeline.owl#onTimeLine": { "@id": timeline },
    },
  },
};

function companion() {
  const instance = new Companion({
    onPerformanceSelected: jest.fn(),
  });
  instance.setState = (update, callback) => {
    instance.state = { ...instance.state, ...update };
    callback?.();
  };
  instance.setState({ performances: [performance], load: { status: "ready" } });
  return instance;
}

beforeEach(() => jest.spyOn(console, "log").mockReturnValue(undefined));
afterEach(() => jest.restoreAllMocks());

test("missing timeline leaves the current selection intact and explains the failure", () => {
  const instance = companion();
  const previous = { "@id": "previous-performance" };
  instance.setState({
    selectedPerformance: previous,
    selectedVideo: "previous.mid",
  });

  instance.handlePerformanceSelected(performance["@id"]);

  expect(instance.state.selectedPerformance).toBe(previous);
  expect(instance.state.selectedVideo).toBe("previous.mid");
  expect(instance.state.performanceLoadError).toContain(
    "timeline couldn’t be loaded",
  );
  expect(instance.props.onPerformanceSelected).not.toHaveBeenCalled();
});

test("a rendition can be selected once its timeline is available", () => {
  const instance = companion();
  instance.handlePerformanceSelected(performance["@id"]);
  instance.setState({
    instantsByPerfTime: { [timeline]: [{}] },
    instantsByNoteId: { [timeline]: { note: {} } },
  });

  instance.handlePerformanceSelected(performance["@id"]);

  expect(instance.state.performanceLoadError).toBe("");
  expect(instance.state.selectedPerformance).toBe(performance);
  expect(instance.props.onPerformanceSelected).toHaveBeenCalledWith(
    performance["@id"],
  );
});

test("a playback tick during a rest leaves the last highlight alone", () => {
  const instance = companion();
  instance.setState({
    selectedPerformance: performance,
    currentlyActiveNoteIds: ["last-note"],
    instantsByPerfTime: { [timeline]: [] },
  });
  instance.setState = jest.fn();
  instance.tick(1.5);
  expect(instance.setState).not.toHaveBeenCalled();
});

test("deleted-note highlighting tolerates a missing timeline", () => {
  const instance = companion();
  instance.setState({ selectedPerformance: performance });
  document.body.innerHTML = '<span class="note deleted"></span>';

  expect(() => instance.highlightDeletedNotes()).not.toThrow();
  expect(document.querySelector(".note")).not.toHaveClass("deleted");
  document.body.innerHTML = "";
});

function renditionOption(instance: Companion) {
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(instance.render());
  return container.querySelector<HTMLOptionElement>(
    `option[value="${performance["@id"]}"]`,
  )!;
}

test("renditions without timeline data are disabled when the page is ready", () => {
  const instance = companion();
  let option = renditionOption(instance);
  expect(option.disabled).toBe(true);
  expect(option.textContent).toBe("Morning practice — unavailable");

  instance.setState({
    instantsByPerfTime: { [timeline]: [{}] },
    instantsByNoteId: { [timeline]: { note: {} } },
  });
  option = renditionOption(instance);
  expect(option.disabled).toBe(false);
  expect(option.textContent).toBe("Morning practice");
});

test("URL selection reports a missing timeline once", () => {
  const instance = companion();
  instance.props.selectedPerformance = performance["@id"];
  instance.applyInitialPerformanceSelection();
  expect(instance.state.performanceLoadError).toContain(
    "timeline couldn’t be loaded",
  );
  instance.setState = jest.fn(instance.setState);
  instance.applyInitialPerformanceSelection();
  expect(instance.setState).not.toHaveBeenCalled();
});
