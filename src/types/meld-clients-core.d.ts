declare module "meld-clients-core/lib/actions";

declare module "meld-clients-core/lib/reducers/reducer_graph" {
  export interface FramedNode {
    "@id"?: string;
    "@type"?: string | string[];
    "@graph"?: FramedNode[];
    "http://purl.org/ontology/mo/performance_of"?: FramedNode | FramedNode[];
    "http://purl.org/ontology/mo/published_as"?: { "@id": string };
    [property: string]: unknown;
  }

  export function createGraphReducer(options: {
    computeOutcomesHash: boolean;
  }): import("redux").Reducer<{
    graph: FramedNode[];
    graphDocs: string[];
    objectives: { "@type": string }[];
    allObjectivesApplied: boolean;
    outcomes: FramedNode[];
  }>;
}

declare module "meld-clients-core/lib/reducers/reducer_traversalPool" {
  export interface TraversalParams {
    numHops?: number;
    extendObjectPrefix?: string[];
    ignoreObjectPrefix?: string[];
  }

  const reducer: import("redux").Reducer<{
    running: number;
    pool: Record<string, TraversalParams>;
  }>;
  export default reducer;
}

declare module "meld-clients-core/lib/reducers/reducer_sessionControl" {
  const reducer: import("redux").Reducer<{
    fetchFunction: typeof fetch | null;
  }>;
  export default reducer;
}

declare module "meld-clients-core/lib/actions/index" {
  import type { FramedNode } from "meld-clients-core/lib/reducers/reducer_graph";
  import type { TraversalParams } from "meld-clients-core/lib/reducers/reducer_traversalPool";
  import type { AnyAction } from "redux";
  import type { ThunkAction } from "redux-thunk";

  type Thunk = ThunkAction<void, unknown, unknown, AnyAction>;
  export function registerTraversal(
    uri: string,
    params: TraversalParams,
  ): AnyAction;
  export function traverse(uri: string, params: TraversalParams): Thunk;
  export function setFetchFunction(fetchFn: typeof fetch): AnyAction;
  export function setTraversalObjectives(
    objectives: { "@type": string }[],
  ): AnyAction;
  export function checkTraversalObjectives(
    graph: FramedNode[],
    objectives: { "@type": string }[],
  ): Thunk | AnyAction;
}
