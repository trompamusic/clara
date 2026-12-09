/// <reference types="react-scripts" />
declare module "midimessage";

interface Window {
  verovio?: {
    toolkit: new () => import("./score/ScoreRenderer").VerovioToolkit;
    module: {
      _vrvToolkit_constructor?: () => number;
      onRuntimeInitialized?: () => void;
    };
  };
}
