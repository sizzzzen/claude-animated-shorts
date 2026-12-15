import React from "react";
import { Composition, registerRoot } from "remotion";
import { BridgeShort, BRIDGE_FRAMES } from "../templates/bridge/Bridge";
import { BridgeRecut, RECUT_FRAMES } from "../templates/bridge/recut";
import { BridgeTeaser, TEASER_FRAMES } from "../templates/bridge/teaser";
import { WhistleShort, WHISTLE_FRAMES } from "../templates/whistle/Whistle";
import { KampungShort, KAMPUNG_FRAMES } from "../templates/kampung/Kampung";
import { StudioFilm, studioFrames } from "../templates/studio/StudioFilm";
import { filmProps } from "../templates/studio/seed";
import type { FilmProps } from "../templates/studio/spec";

const STUDIO_DEFAULT = filmProps("contoh-sawah");
const STUDIO_PASAR = filmProps("contoh-pasar");

// The same world and edit at three framings. The camera keeps its vertical fov (Three.js fov is vertical), so a wider
// frame reveals more of the town either side of the bridge instead of cropping the portrait composition. Every
// pixel-sized post parameter scales with output height, so ink, DOF, glow and grain keep their relative size.
const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="BridgeShort"
        component={BridgeShort}
        durationInFrames={BRIDGE_FRAMES}
        fps={30}
        width={1080}
        height={1920}
      />
      <Composition
        id="BridgeRecut"
        component={BridgeRecut}
        durationInFrames={RECUT_FRAMES}
        fps={30}
        width={1080}
        height={1920}
      />
      <Composition
        id="BridgeRecutWide"
        component={BridgeRecut}
        durationInFrames={RECUT_FRAMES}
        fps={30}
        width={1920}
        height={1080}
      />
      <Composition
        id="BridgeRecutSquare"
        component={BridgeRecut}
        durationInFrames={RECUT_FRAMES}
        fps={30}
        width={1080}
        height={1080}
      />
      <Composition
        id="BridgeTeaser"
        component={BridgeTeaser}
        durationInFrames={TEASER_FRAMES}
        fps={30}
        width={1080}
        height={1920}
      />
      <Composition
        id="FirstWhistle"
        component={WhistleShort}
        durationInFrames={WHISTLE_FRAMES}
        fps={30}
        width={1080}
        height={1920}
      />
      <Composition
        id="LayangSawah"
        component={KampungShort}
        durationInFrames={KAMPUNG_FRAMES}
        fps={30}
        width={1080}
        height={1920}
      />
      {/* the studio: any script from the library renders through one data-driven composition */}
      <Composition
        id="StudioFilm"
        component={StudioFilm}
        defaultProps={STUDIO_DEFAULT}
        durationInFrames={studioFrames(STUDIO_DEFAULT)}
        fps={30}
        width={1080}
        height={1920}
        calculateMetadata={({ props }) => ({ durationInFrames: studioFrames(props as unknown as FilmProps) })}
      />
      <Composition
        id="StudioPasar"
        component={StudioFilm}
        defaultProps={STUDIO_PASAR}
        durationInFrames={studioFrames(STUDIO_PASAR)}
        fps={30}
        width={1080}
        height={1920}
        calculateMetadata={({ props }) => ({ durationInFrames: studioFrames(props as unknown as FilmProps) })}
      />
    </>
  );
};

registerRoot(RemotionRoot);
