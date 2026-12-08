import React from "react";

export default function ClaraScore({
  mode,
  uri,
  svg,
}: {
  uri: string;
  svg: string;
  mode: "pageView" | "featureVis";
}) {
  return (
    <div id={uri} className={`scorepane ${mode}`}>
      <div
        className="score"
        dangerouslySetInnerHTML={{
          __html: svg,
        }}
      />
    </div>
  );
}
