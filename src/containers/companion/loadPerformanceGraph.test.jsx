/* eslint-env jest, node */
import React from "react";
import { act, render, waitFor } from "@testing-library/react";
import { Companion } from "./Companion";
import { deferred, fakeToolkit, setRuntime } from "../../score/testToolkit";
import { loadPerformanceGraph } from "./loadPerformanceGraph";

jest.mock("../../score/measureScorePage", () => ({
  measureScorePage: () => ({ notes: {}, barlines: [], visualOrder: [] }),
}));
jest.mock("./FeatureVis", () => () => null);
jest.mock("./MidiPlayer", () => ({ MidiPlayer: () => null }));
jest.mock("./AuthenticatedMediaPlayer", () => () => null);
// Use JSON-LD's browser build, as webpack does, instead of its Node HTTP loader.
jest.mock(
  require.resolve("jsonld", {
    paths: [require.resolve("meld-clients-core/package.json")],
  }),
  () =>
    jest.requireActual(
      require.resolve("jsonld/dist/jsonld.js", {
        paths: [require.resolve("meld-clients-core/package.json")],
      }),
    ),
);

const root = "https://example.org/score";
const performance = "https://example.org/performance";
const timeline = "https://example.org/timeline";
const mei = "https://scores.example.org/score.mei";
const mo = "http://purl.org/ontology/mo/";
const tl = "http://purl.org/NET/c4dm/timeline.owl#";
const documents = {
  [root]: {
    "@id": root,
    "@type": `${mo}Score`,
    [`${mo}published_as`]: { "@id": mei },
    "http://example.org/section": {
      "@id": root + "#intro",
      "@type": "http://www.linkedmusic.org/ontologies/segment/Segment",
      "http://www.w3.org/2000/01/rdf-schema#label": "Introduction",
    },
    "http://www.w3.org/2004/02/skos/core#related": { "@id": performance },
  },
  [performance]: {
    "@id": performance,
    "@type": `${mo}Performance`,
    "http://www.w3.org/2000/01/rdf-schema#label": "Practice",
    [`${mo}published_as`]: {
      "@id": "https://scores.example.org/unrelated.mei",
    },
    [`${mo}performance_of`]: { "@id": root },
    [`${mo}recorded_as`]: {
      "@id": `${performance}#signal`,
      [`${mo}available_as`]: { "@id": "https://media.example.org/take.mid" },
      [`${mo}time`]: {
        "@id": `${performance}#time`,
        [`${tl}onTimeLine`]: { "@id": timeline },
      },
    },
  },
  [timeline]: { "@id": timeline, "@type": `${tl}Timeline` },
};
const response = (uri) => ({
  ok: true,
  status: 200,
  headers: new Headers({ "Content-Type": "application/ld+json" }),
  json: async () => documents[uri],
});

beforeEach(() => {
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
  setRuntime({ toolkit: jest.fn(() => fakeToolkit()) });
});
afterEach(() => {
  setRuntime();
  jest.restoreAllMocks();
});

test("the page waits for discovered performance and timeline responses, then score rendering", async () => {
  const take = deferred();
  const times = deferred();
  const score = deferred();
  const fetchFn = jest.fn((uri) =>
    uri === performance
      ? take.promise
      : uri === timeline
        ? times.promise
        : Promise.resolve(response(uri)),
  );
  global.fetch = jest.fn(() => score.promise);
  const view = render(
    <Companion uri={root} userPOD="https://example.org/" fetch={fetchFn} />,
  );
  await waitFor(() =>
    expect(fetchFn).toHaveBeenCalledWith(performance, expect.anything()),
  );
  expect(view.getByRole("status")).toBeVisible();
  expect(view.getByRole("status")).toHaveTextContent(
    "Loaded 1 documents · 1 pending",
  );
  expect(view.container.querySelector(".score")).toBeNull();
  expect(global.fetch).not.toHaveBeenCalled();

  await act(async () => take.resolve(response(performance)));
  await waitFor(() =>
    expect(fetchFn).toHaveBeenCalledWith(timeline, expect.anything()),
  );
  expect(view.getByRole("status")).toBeVisible();
  expect(view.container.querySelector(".score")).toBeNull();

  await act(async () => times.resolve(response(timeline)));
  await waitFor(() =>
    expect(global.fetch).toHaveBeenCalledWith(mei, expect.anything()),
  );
  expect(view.getByRole("status")).toHaveTextContent("Downloading score");
  expect(view.container.querySelector(".score")).toBeNull();
  await act(async () =>
    score.resolve({ ok: true, text: async () => "<mei/>" }),
  );
  await waitFor(() => expect(view.queryByRole("status")).toBeNull());
  expect(view.container.querySelector(".score > svg")).toBeVisible();
  expect(
    view.getByRole("option", { name: "Introduction" }),
  ).toBeInTheDocument();
  expect(fetchFn).toHaveBeenCalledTimes(3);
});

test("cancelling a load aborts its requests and prevents later processing", async () => {
  const controller = new AbortController();
  const rootResponse = deferred();
  const fetchFn = jest.fn(() => rootResponse.promise);
  const onProgress = jest.fn();
  const result = loadPerformanceGraph({
    uri: root,
    params: {},
    fetch: fetchFn,
    signal: controller.signal,
    onProgress,
  });
  await waitFor(() => expect(fetchFn).toHaveBeenCalled());
  controller.abort();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  expect(fetchFn.mock.calls[0][1].signal.aborted).toBe(true);
  onProgress.mockClear();
  rootResponse.resolve(response(root));
  await act(async () => {});
  expect(onProgress).not.toHaveBeenCalled();
  expect(fetchFn).toHaveBeenCalledTimes(1);
});

test("a failed root request ends the page load with an error", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  const fetchFn = jest.fn(async () => ({ ok: false, status: 503 }));
  const view = render(
    <Companion uri={root} userPOD="https://example.org/" fetch={fetchFn} />,
  );
  await waitFor(() => expect(view.getByRole("alert")).toBeVisible());
  expect(view.getByRole("button", { name: "Reload" })).toBeVisible();
  expect(view.queryByRole("status")).toBeNull();
  expect(view.container.querySelector(".score")).toBeNull();
});

test("a score without performances downloads the framed score with the visit's abort signal", async () => {
  const controller = new AbortController();
  const scoreOnly = {
    "@id": root,
    "@type": mo + "Score",
    [mo + "published_as"]: { "@id": mei },
  };
  const fetchFn = async () => ({
    ...response(root),
    json: async () => scoreOnly,
  });
  global.fetch = jest.fn(
    (url, { signal }) =>
      new Promise((resolve, reject) => {
        signal.addEventListener("abort", () =>
          reject(new DOMException("Cancelled", "AbortError")),
        );
      }),
  );
  const result = loadPerformanceGraph({
    uri: root,
    params: {},
    fetch: fetchFn,
    signal: controller.signal,
    onProgress: () => {},
  });
  await waitFor(() =>
    expect(global.fetch).toHaveBeenCalledWith(
      mei,
      expect.objectContaining({ signal: controller.signal }),
    ),
  );
  controller.abort();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
});

test("keeps a single blank-node annotation in the framed results", async () => {
  const annotation = { "@type": "http://www.w3.org/ns/oa#Annotation" };
  const graph = {
    "@id": root,
    "@type": mo + "Score",
    [mo + "published_as"]: { "@id": mei },
    "https://example.org/annotation": annotation,
  };
  global.fetch = jest.fn(async () => ({
    ok: true,
    text: async () => "<mei/>",
  }));
  const { annotations } = await loadPerformanceGraph({
    uri: root,
    params: { extendObjectPrefix: [root] },
    fetch: async () => ({ ...response(root), json: async () => graph }),
    signal: new AbortController().signal,
    onProgress: () => {},
  });
  expect(annotations).toEqual([expect.objectContaining(annotation)]);
});

test("each visit downloads its own graph instead of reusing a previous traversal", async () => {
  const fetchFn = jest.fn(async (uri) => response(uri));
  const load = () =>
    loadPerformanceGraph({
      uri: root,
      params: { extendObjectPrefix: ["https://example.org/"] },
      fetch: fetchFn,
      signal: new AbortController().signal,
      onProgress: () => {},
    });
  global.fetch = jest.fn(async () => ({
    ok: true,
    text: async () => "<mei/>",
  }));
  await load();
  fetchFn.mockClear();
  const { performances } = await load();
  expect(fetchFn).toHaveBeenCalledTimes(3);
  expect(performances[0]["@id"]).toBe(performance);
});
