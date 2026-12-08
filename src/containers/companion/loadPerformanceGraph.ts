import { applyMiddleware, combineReducers, createStore } from "redux";
import thunk, { type ThunkMiddleware } from "redux-thunk";
import {
  createGraphReducer,
  type FramedNode,
} from "meld-clients-core/lib/reducers/reducer_graph";
import traversalPool, {
  type TraversalParams,
} from "meld-clients-core/lib/reducers/reducer_traversalPool";
import sessionControl from "meld-clients-core/lib/reducers/reducer_sessionControl";
import {
  registerTraversal,
  traverse,
  setFetchFunction,
  setTraversalObjectives,
  checkTraversalObjectives,
} from "meld-clients-core/lib/actions/index";

const objectives = [
  "http://purl.org/ontology/mo/Performance",
  "http://www.linkedmusic.org/ontologies/segment/Segment",
  "http://purl.org/NET/c4dm/timeline.owl#Instant",
  "http://www.w3.org/ns/oa#Annotation",
  "http://purl.org/ontology/mo/Score",
].map((type) => ({ "@type": type }));

type TraversalProgress =
  | { status: "traversing"; loaded: number; pending: number }
  | { status: "processing" | "downloadingScore" };

export type PageLoad =
  | TraversalProgress
  | { status: "score" }
  | { status: "error"; error: unknown };

// Each page load owns its graph. React receives only complete framed results.
export async function loadPerformanceGraph({
  uri,
  params,
  fetch: fetchFn,
  signal,
  onProgress,
}: {
  uri: string;
  params: TraversalParams;
  fetch: typeof fetch;
  signal: AbortSignal;
  onProgress: (progress: TraversalProgress) => void;
}) {
  const reducer = combineReducers({
    graph: createGraphReducer({ computeOutcomesHash: false }),
    traversalPool,
    sessionControl,
  });
  const store = createStore(
    reducer,
    applyMiddleware(thunk as ThunkMiddleware<ReturnType<typeof reducer>>),
  );
  const outcomes = await new Promise<FramedNode[]>((resolve, reject) => {
    let settled = false;
    let scheduled = false;
    let processing = false;
    let frame: number;
    let unsubscribe: (() => void) | undefined;
    const finish = (settle: () => void) => {
      if (settled) return;
      settled = true;
      unsubscribe?.();
      cancelAnimationFrame(frame);
      signal.removeEventListener("abort", abort);
      settle();
    };
    const fail = (error: unknown) => finish(() => reject(error));
    const abort = () =>
      fail(new DOMException("Page load cancelled", "AbortError"));
    const pump = () => {
      scheduled = false;
      if (settled) return;
      try {
        let state = store.getState();
        if (processing) {
          if (state.graph.allObjectivesApplied) {
            const outcomes = state.graph.outcomes;
            if (
              outcomes.length !== objectives.length ||
              !Array.from(outcomes).every(
                (outcome) => outcome && typeof outcome === "object",
              )
            ) {
              throw new Error("Performance processing failed");
            }
            finish(() => resolve(outcomes));
          }
          return;
        }
        while (
          state.traversalPool.running < 10 &&
          Object.keys(state.traversalPool.pool).length
        ) {
          const next = Object.keys(state.traversalPool.pool)[0];
          store.dispatch(traverse(next, state.traversalPool.pool[next]));
          state = store.getState();
        }
        const pending =
          state.traversalPool.running +
          Object.keys(state.traversalPool.pool).length;
        onProgress({
          status: "traversing",
          loaded: state.graph.graphDocs.length,
          pending,
        });
        if (pending) return;
        if (!state.graph.graph.length)
          throw new Error("Traversal returned no score data");
        processing = true;
        onProgress({ status: "processing" });
        // Paint the processing state before JSON-LD framing occupies the thread.
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => {
            try {
              store.dispatch(
                checkTraversalObjectives(
                  state.graph.graph,
                  state.graph.objectives,
                ),
              );
            } catch (error) {
              fail(error);
            }
          });
        });
      } catch (error) {
        fail(error);
      }
    };
    const schedule = () => {
      if (settled || scheduled) return;
      scheduled = true;
      // Meld publishes a document before registering its outgoing links. Inspect
      // the queue only after that entire synchronous dispatch chain finishes.
      Promise.resolve().then(pump);
    };
    if (signal.aborted) {
      abort();
      return;
    }
    signal.addEventListener("abort", abort, { once: true });
    store.dispatch(
      setFetchFunction(async (input, init) => {
        if (signal.aborted)
          throw new DOMException("Page load cancelled", "AbortError");
        const response = await fetchFn(input, { ...init, signal });
        if (!response.ok && response.status !== 304)
          throw new Error(`HTTP ${response.status}: ${input}`);
        return response;
      }),
    );
    store.dispatch(setTraversalObjectives(objectives));
    unsubscribe = store.subscribe(schedule);
    store.dispatch(registerTraversal(uri, params));
  });
  const nodes = (frame: FramedNode) =>
    frame["@graph"] ?? (frame["@type"] ? [frame] : []);
  const [performances, segments, instants, annotations, scores] =
    outcomes.map(nodes);
  const relatedScore =
    performances[0]?.["http://purl.org/ontology/mo/performance_of"];
  const score = performances.length
    ? Array.isArray(relatedScore)
      ? relatedScore[0]
      : relatedScore
    : scores[0];
  const currentScore =
    score?.["http://purl.org/ontology/mo/published_as"]?.["@id"];
  if (!currentScore) throw new Error("Traversal returned no published score");
  onProgress({ status: "downloadingScore" });
  const response = await fetch(currentScore, { mode: "cors", signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${currentScore}`);
  return {
    segments,
    instants,
    annotations,
    performances,
    currentScore,
    mei: await response.text(),
  };
}
