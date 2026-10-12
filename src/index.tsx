import "./runawayEffects";
import "./rateLimitFetch";

const verovioModule = window.verovio.module;

// MELD creates toolkits when its modules are imported.
if (verovioModule._vrvToolkit_constructor) {
  void import("./bootstrap");
} else {
  verovioModule.onRuntimeInitialized = () => {
    void import("./bootstrap");
  };
}
