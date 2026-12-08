import { waitForVerovio } from "./waitForVerovio";

test("overlapping visits wait for the same Verovio initialization", async () => {
  const module = { onRuntimeInitialized: () => {} };
  Object.defineProperty(window, "verovio", {
    configurable: true,
    value: { module },
  });
  const first = waitForVerovio();
  expect(waitForVerovio()).toBe(first);
  module.onRuntimeInitialized();
  await first;
});
