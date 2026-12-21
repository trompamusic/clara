import { waitForVerovio } from "./waitForVerovio";

test("overlapping visits wait for the same Verovio initialization", async () => {
  const module = { onRuntimeInitialized: jest.fn() };
  Object.defineProperty(window, "verovio", {
    configurable: true,
    value: { module },
  });
  try {
    const ready = jest.fn();
    const first = waitForVerovio().then(ready);
    const second = waitForVerovio().then(ready);
    await Promise.resolve();
    expect(ready).not.toHaveBeenCalled();
    module.onRuntimeInitialized();
    await Promise.all([first, second]);
  } finally {
    Reflect.deleteProperty(window, "verovio");
  }
});
