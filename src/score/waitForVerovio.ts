let ready: Promise<void> | undefined;

export function waitForVerovio(): Promise<void> {
  const module = window.verovio?.module;
  if (!module)
    return Promise.reject(new Error("Verovio runtime is unavailable"));
  if (module._vrvToolkit_constructor) return Promise.resolve();
  return (ready ??= new Promise((resolve) => {
    module.onRuntimeInitialized = resolve;
  }));
}
