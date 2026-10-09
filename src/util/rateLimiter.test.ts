import { setImmediate } from "timers";
import { createRateLimiter, FetchLike } from "./rateLimiter";

const POD = "https://user.solidcommunity.net/score";
const ISSUER = "https://solidcommunity.net/discovery";
const GITHUB = "https://raw.githubusercontent.com/score";
const CLARA = "/api/add";
const ok = new Response();
const limited = (after?: string) =>
  new Response(null, {
    status: 429,
    headers: after ? { "Retry-After": after } : {},
  });

let send: jest.MockedFunction<FetchLike>;
let fetch: FetchLike;
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ["setImmediate"] });
  jest.setSystemTime(0);
  send = jest.fn().mockResolvedValue(ok);
  fetch = createRateLimiter(send);
});
afterEach(() => jest.useRealTimers());

async function advance(ms: number) {
  await new Promise<void>((resolve) => setImmediate(resolve));
  jest.advanceTimersByTime(ms);
  await new Promise<void>((resolve) => setImmediate(resolve));
}

test("all signed reads start immediately when the pod has no active cooldown", async () => {
  const headers = { DPoP: "proof" };
  const reads = Array.from({ length: 50 }, () => fetch(POD, { headers }));
  expect(send).toHaveBeenCalledTimes(50);
  await Promise.all(reads);
});

test("a signed POST retries a 429 with its original proof and returns a subsequent 401", async () => {
  send.mockResolvedValueOnce(limited("2"));
  send.mockResolvedValueOnce(new Response(null, { status: 401 }));
  const options = { method: "POST", body: "score", headers: { DPoP: "proof" } };
  const post = fetch(CLARA, options);
  await advance(2000);
  expect((await post).status).toBe(401);
  expect(send.mock.calls).toEqual([
    [CLARA, options],
    [CLARA, options],
  ]);
});

test("solidcommunity.net discovery retries a CORS failure after the measured block duration", async () => {
  send.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const discovery = fetch(ISSUER);
  await advance(9999);
  expect(send).toHaveBeenCalledTimes(1);
  await advance(1);
  expect(await discovery).toBe(ok);
});

test("a POST network error on a solidcommunity.net pod pauses the provider and returns the failure", async () => {
  send.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await expect(fetch(POD, { method: "POST" })).rejects.toThrow(
    "Failed to fetch",
  );
  const read = fetch(ISSUER);
  expect(send).toHaveBeenCalledTimes(1);
  await advance(10000);
  await read;
  expect(send).toHaveBeenCalledTimes(2);
});

test("a non-CORS request to solidcommunity.net passes its network error through", async () => {
  send.mockRejectedValueOnce(new TypeError("offline"));
  await expect(fetch(POD, { mode: "no-cors" })).rejects.toThrow("offline");
  expect(await fetch(POD)).toBe(ok);
});

test("a network error on another host passes through without a cooldown", async () => {
  const other = "https://notsolidcommunity.net/score";
  send.mockRejectedValueOnce(new TypeError("offline"));
  await expect(fetch(other)).rejects.toThrow("offline");
  expect(await fetch(other)).toBe(ok);
});

test("a visible 429 pauses only its host and honors an HTTP-date", async () => {
  send.mockResolvedValueOnce(limited(new Date(5000).toUTCString()));
  const retry = fetch(GITHUB);
  await advance(0);
  const second = fetch(GITHUB);
  expect(await fetch(CLARA)).toBe(ok);
  await advance(4999);
  expect(send).toHaveBeenCalledTimes(2);
  await advance(1);
  await Promise.all([retry, second]);
  expect(send).toHaveBeenCalledTimes(4);
});

test("a long Retry-After returns the 429 and an aborted waiter never sends", async () => {
  send.mockResolvedValueOnce(limited("180"));
  expect((await fetch(GITHUB)).status).toBe(429);
  const controller = new AbortController();
  const read = fetch(new Request(GITHUB, { signal: controller.signal }));
  controller.abort();
  await expect(read).rejects.toMatchObject({ name: "AbortError" });
  await advance(180000);
  expect(send).toHaveBeenCalledTimes(1);
});

test("a retried POST Request sends its body on both attempts", async () => {
  const bodies: string[] = [];
  send.mockImplementation(async (input) => {
    bodies.push(await (input as Request).text());
    return bodies.length === 1 ? limited("0") : ok;
  });
  const request = new Request(CLARA, { method: "POST", body: "score" });
  await fetch(request);
  expect(send.mock.calls[0][0]).toBe(request);
  expect(request.bodyUsed).toBe(true);
  expect(bodies).toEqual(["score", "score"]);
});

test("a malformed numeric Retry-After uses the host's backoff", async () => {
  jest.setSystemTime(new Date("2026-01-01T00:00:00Z"));
  send.mockResolvedValueOnce(limited("1.5"));
  const read = fetch(GITHUB);
  await advance(999);
  expect(send).toHaveBeenCalledTimes(1);
  await advance(1);
  expect(await read).toBe(ok);
});

test("429s without Retry-After back off and stop after three retries", async () => {
  send.mockResolvedValue(limited());
  const read = fetch(GITHUB);
  for (const delay of [1000, 2000, 4000]) await advance(delay);
  expect((await read).status).toBe(429);
  expect(send).toHaveBeenCalledTimes(4);
});
