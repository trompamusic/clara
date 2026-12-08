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

const originalFetch = global.fetch;
const root = "https://example.org/score";
const performance = "https://example.org/performance";
const timeline = "https://example.org/timeline";
const mei = "https://scores.example.org/score.mei";
const mo = "http://purl.org/ontology/mo/";
const tl = "http://purl.org/NET/c4dm/timeline.owl#";
const documents: Record<string, object> = {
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
const graphResponse = (document: object) =>
  new Response(JSON.stringify(document), {
    headers: { "Content-Type": "application/ld+json" },
  });
const response = (uri: string) => graphResponse(documents[uri]);

beforeEach(() => {
  jest.spyOn(console, "log").mockReturnValue(undefined);
  jest.spyOn(console, "warn").mockReturnValue(undefined);
  setRuntime({ toolkit: jest.fn(() => fakeToolkit()) });
});
afterEach(() => {
  global.fetch = originalFetch;
  setRuntime();
  jest.restoreAllMocks();
});

test("the page waits for discovered performance and timeline responses, then score rendering", async () => {
  const take = deferred<Response>();
  const times = deferred<Response>();
  const score = deferred<Response>();
  const fetchFn = jest.fn((uri: string) =>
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
  await act(async () => score.resolve(new Response("<mei/>")));
  await waitFor(() => expect(view.queryByRole("status")).toBeNull());
  expect(view.container.querySelector(".score > svg")).toBeVisible();
  expect(
    view.getByRole("option", { name: "Introduction" }),
  ).toBeInTheDocument();
});

test("cancelling a load aborts its requests and prevents later processing", async () => {
  const controller = new AbortController();
  const rootResponse = deferred<Response>();
  const fetchFn = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>(
    () => rootResponse.promise,
  );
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
  expect(fetchFn.mock.calls[0][1]?.signal?.aborted).toBe(true);
  onProgress.mockClear();
  await act(async () => {
    rootResponse.resolve(response(root));
  });
  expect(onProgress).not.toHaveBeenCalled();
  expect(fetchFn).toHaveBeenCalledTimes(1);
});

test("a failed root request ends the page load with an error", async () => {
  jest.spyOn(console, "error").mockReturnValue(undefined);
  const fetchFn = jest.fn(async () => new Response(null, { status: 503 }));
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
  const fetchFn = async () => graphResponse(scoreOnly);
  global.fetch = jest.fn(
    (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(new DOMException("Cancelled", "AbortError")),
        );
      }),
  );
  const result = loadPerformanceGraph({
    uri: root,
    params: {},
    fetch: fetchFn,
    signal: controller.signal,
    onProgress: jest.fn(),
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
  global.fetch = jest.fn(async () => new Response("<mei/>"));
  const { annotations } = await loadPerformanceGraph({
    uri: root,
    params: { extendObjectPrefix: [root] },
    fetch: async () => graphResponse(graph),
    signal: new AbortController().signal,
    onProgress: jest.fn(),
  });
  expect(annotations).toEqual([expect.objectContaining(annotation)]);
});

test("reopening a score after its last recording was removed clears the old rendition", async () => {
  const load = (fetchFn: typeof fetch) =>
    loadPerformanceGraph({
      uri: root,
      params: { extendObjectPrefix: ["https://example.org/"] },
      fetch: fetchFn,
      signal: new AbortController().signal,
      onProgress: jest.fn(),
    });
  global.fetch = jest.fn(async () => new Response("<mei/>"));
  const first = await load(async (uri) => response(String(uri)));
  expect(first.performances[0]["@id"]).toBe(performance);
  const second = await load(async () =>
    graphResponse({
      "@id": root,
      "@type": mo + "Score",
      [mo + "published_as"]: { "@id": mei },
    }),
  );
  expect(second.performances).toEqual([]);
});
