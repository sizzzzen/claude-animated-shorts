import React from "react";
import { Composition, registerRoot } from "remotion";
import { BridgeShort, BRIDGE_FRAMES } from "../templates/bridge/Bridge";
import { BridgeRecut, RECUT_FRAMES } from "../templates/bridge/recut";
import { BridgeTeaser, TEASER_FRAMES } from "../templates/bridge/teaser";
import { WhistleShort, WHISTLE_FRAMES } from "../templates/whistle/Whistle";
import { KampungShort, KAMPUNG_FRAMES } from "../templates/kampung/Kampung";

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
    </>
  );
};

registerRoot(RemotionRoot);
