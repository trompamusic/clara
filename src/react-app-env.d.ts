/// <reference types="react-scripts" />
declare module "meld-clients-core/lib/reducers";
declare module "midimessage";

interface Window {
  verovio: {
    module: {
      _vrvToolkit_constructor?: () => number;
      onRuntimeInitialized?: () => void;
    };
  };
}
