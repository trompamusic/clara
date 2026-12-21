import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { BrowserRouter } from "react-router-dom";
import Perform from "../Perform";
import { loadPerformanceGraph } from "./loadPerformanceGraph";
import { fakeToolkit, setRuntime } from "../../score/testToolkit";

jest.mock("@ldo/solid-react", () => ({ useSolidAuth: () => ({ fetch }) }));
jest.mock("../../util/hooks", () => ({
  useAuthentication: () => ({ isAuthenticated: true, webId: "user" }),
  useMainContainer: () => ({ mainContainerUri: "https://example.org/" }),
}));
jest.mock("../midi-recorder", () => () => null);
jest.mock("./MidiPlayer", () => ({ MidiPlayer: () => null }));
jest.mock("./loadPerformanceGraph", () => ({
  loadPerformanceGraph: jest.fn(),
}));
const mockSeekTo = jest.fn();
jest.mock("./AuthenticatedMediaPlayer", () => {
  const { useImperativeHandle } =
    jest.requireActual<typeof import("react")>("react");
  return function Player({
    src,
    onProgress,
    playerRef,
  }: {
    src: string;
    onProgress: (progress: { playedSeconds: number }) => void;
    playerRef: React.Ref<{ seekTo: typeof mockSeekTo }>;
  }) {
    useImperativeHandle(playerRef, () => ({ seekTo: mockSeekTo }));
    return (
      <audio
        aria-label="Recording"
        src={src}
        onTimeUpdate={(event) =>
          onProgress({ playedSeconds: event.currentTarget.currentTime })
        }
      />
    );
  };
});

const mo = "http://purl.org/ontology/mo/";
const tl = "http://purl.org/NET/c4dm/timeline.owl#";
function rendition(id: string) {
  return {
    "@id": id,
    "http://www.w3.org/2000/01/rdf-schema#label": id,
    "https://meld.linkedmusic.org/terms/offset": "0.25",
    [mo + "recorded_as"]: {
      [mo + "available_as"]: { "@id": id + ".mid" },
      [mo + "time"]: { [tl + "onTimeLine"]: { "@id": id + "-timeline" } },
    },
  };
}

function openScore(search: string) {
  window.history.replaceState(null, "", "/perform?score=score" + search);
  const toolkit = fakeToolkit();
  toolkit.renderToSVG.mockReturnValue(
    '<svg><g class="measure"><g class="note" id="a"/><g class="note" id="b"/></g></svg>',
  );
  setRuntime({ toolkit: jest.fn(() => toolkit) });
  jest.mocked(loadPerformanceGraph).mockResolvedValue({
    currentScore: "score.mei",
    mei: "<mei/>",
    segments: [],
    annotations: [],
    performances: [
      rendition("Missing"),
      rendition("Practice"),
      rendition("Partial"),
    ],
    instants: [
      {
        [tl + "onTimeLine"]: { "@id": "Practice-timeline" },
        [tl + "at"]: "P1.5S",
        "https://terms.trompamusic.eu/maps#velocity": "70",
        "http://purl.org/vocab/frbr/core#embodimentOf": [
          { "@id": "score.mei#a" },
          { "@id": "score.mei#b" },
        ],
      },
      {
        [tl + "onTimeLine"]: { "@id": "Partial-timeline" },
        [tl + "at"]: "P-1S",
        "http://purl.org/vocab/frbr/core#embodimentOf": [
          { "@id": "score.mei#a" },
        ],
      },
    ],
  });
  return render(
    <BrowserRouter>
      <Perform />
    </BrowserRouter>,
  );
}

// jsdom doesn't implement SVG layout.
beforeEach(() => {
  Object.assign(SVGElement.prototype, {
    getBBox(this: SVGElement) {
      return this.id === "a"
        ? { x: 10, y: 30, width: 6, height: 10 }
        : { x: 12, y: 20, width: 6, height: 9 };
    },
    getScreenCTM: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
  });
});

afterEach(() => {
  Reflect.deleteProperty(SVGElement.prototype, "getBBox");
  Reflect.deleteProperty(SVGElement.prototype, "getScreenCTM");
  setRuntime();
  window.history.replaceState(null, "", "/");
});

test("a rendition link opens its recording and clearing it removes the URL selection", async () => {
  openScore("&performance=Practice");
  expect(await screen.findByLabelText("Recording")).toHaveAttribute(
    "src",
    "Practice.mid",
  );
  const selector = screen.getByDisplayValue("Practice");
  const none = screen.getByRole<HTMLOptionElement>("option", { name: /None/ });
  fireEvent.change(selector, { target: { value: none.value } });
  expect(screen.queryByLabelText("Recording")).toBeNull();
  expect(new URLSearchParams(window.location.search).has("performance")).toBe(
    false,
  );
});

test("navigating to an unavailable rendition keeps the current recording", async () => {
  openScore("&performance=Practice");
  await screen.findByLabelText("Recording");
  window.history.pushState(null, "", "?score=score&performance=Missing");
  fireEvent(window, new PopStateEvent("popstate"));
  expect(await screen.findByRole("alert")).toHaveTextContent(/timeline/);
  expect(screen.getByLabelText("Recording")).toHaveAttribute(
    "src",
    "Practice.mid",
  );
});

test("a link to a missing timeline explains the problem and allows another rendition", async () => {
  openScore("&performance=Missing");
  expect(await screen.findByRole("alert")).toHaveTextContent(/timeline/);
  expect(screen.getByRole("option", { name: /Missing/ })).toBeDisabled();
  expect(screen.queryByLabelText("Recording")).toBeNull();
  const selector = screen.getByDisplayValue(/Select a rendition/);
  fireEvent.change(selector, {
    target: { value: "Practice" },
  });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByLabelText("Recording")).toHaveAttribute(
    "src",
    "Practice.mid",
  );
  expect(new URLSearchParams(window.location.search).get("performance")).toBe(
    "Practice",
  );
});

test("a rest leaves the last played chord highlighted", async () => {
  const view = openScore("&performance=Practice");
  const audio = await screen.findByLabelText("Recording");
  fireEvent.timeUpdate(audio, { target: { currentTime: 1.75 } });
  expect(view.container.querySelectorAll(".note.active")).toHaveLength(2);
  fireEvent.timeUpdate(audio, { target: { currentTime: 3 } });
  expect(view.container.querySelectorAll(".note.active")).toHaveLength(2);
});

test("one click target covers both chord notes and seeks once with the recording offset", async () => {
  openScore("&performance=Practice");
  await screen.findByLabelText("Recording");
  const chord = screen.getByTitle(/time: 1\.5 /);
  expect(chord).toHaveStyle({
    left: "10px",
    top: "20px",
    width: "8px",
    height: "20px",
  });
  fireEvent.click(chord);
  expect(mockSeekTo).toHaveBeenCalledTimes(1);
  expect(mockSeekTo).toHaveBeenCalledWith(1.75, "seconds");
});

test("switching recordings clears omitted notes from the previous performance", async () => {
  const view = openScore("&performance=Partial");
  const selector = await screen.findByDisplayValue("Partial");
  expect(view.container.querySelector("#a")).toHaveClass("deleted");
  fireEvent.change(selector, { target: { value: "Practice" } });
  expect(view.container.querySelector("#a")).not.toHaveClass("deleted");
});
