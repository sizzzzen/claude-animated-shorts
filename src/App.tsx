import React from "react";
import { Player } from "@remotion/player";
import { BridgeShort, BRIDGE_FRAMES } from "../templates/bridge/Bridge";

export function App() {
  return (
    <main
      style={{
        width: "100vw",
        height: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#0e1014",
        overflow: "hidden",
      }}
    >
      <Player
        component={BridgeShort}
        durationInFrames={BRIDGE_FRAMES}
        compositionWidth={1080}
        compositionHeight={1920}
        fps={30}
        controls
        loop
        clickToPlay
        spaceKeyToPlayOrPause
        style={{
          width: "min(calc(96vh * 9 / 16), 96vw)",
          height: "min(96vh, calc(96vw * 16 / 9))",
          borderRadius: 8,
          overflow: "hidden",
          boxShadow: "0 20px 60px rgba(0,0,0,0.6)",
        }}
      />
    </main>
  );
}

export default App;
