import { useMemo } from "react";
import { useSolidAuth } from "@ldo/solid-react";
import { Api } from "./api";

export function useClaraApi() {
  const { session, fetch } = useSolidAuth();
  const sessionFetch = session.isLoggedIn ? fetch : undefined;
  return useMemo(() => new Api(sessionFetch), [sessionFetch]);
}
