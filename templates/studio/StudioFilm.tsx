// StudioFilm: the dashboard's render target. Everything about the film comes from the library documents in `props`
// (location, characters, script), so the same composition renders any script, and the Player in the dashboard shows
// exactly what the CLI will render. Engine, post chain and look are shared with the hand-authored packs.
import React, { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { AbsoluteFill, Audio, continueRender, delayRender, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { ThreeCanvas } from "@remotion/three";
import { useThree } from "@react-three/fiber";
import { BlendFunction, BloomEffect, ToneMappingEffect, ToneMappingMode } from "postprocessing";
import { BridgePost } from "./post";
import { World, loadKit } from "./world";
import { InkPass, noInkFallback } from "./ink";
import { LensBlur, GrainEffect } from "./lensblur";
import { GradeEffect, GRADES, GRADE_STRENGTH, gradeFor } from "./grade";
import { Kit } from "./build";
import { makeTimeline } from "./story";
import type { FilmProps } from "./spec";

/** frames the script renders to: three equal shots at 30 fps */
export const studioFrames = (props: FilmProps) => Math.round(props.script.seconds * 30);

const makeBloom = () => {
  const b = new BloomEffect({ blendFunction: BlendFunction.ADD, intensity: 0.5, luminanceThreshold: 1.0, luminanceSmoothing: 0.2, mipmapBlur: true, levels: 6, radius: 0.6 });
  const mip = b.mipmapBlurPass;
  const setSize = mip.setSize.bind(mip);
  mip.setSize = (w: number, h: number) => setSize(Math.round((1920 * w) / Math.max(h, 1)), 1920);
  return b;
};

const fwd = new THREE.Vector3(), fpt = new THREE.Vector3();

const useKit = () => {
  const [kit, setKit] = useState<Kit | null>(null);
  const [handle] = useState(() => delayRender("studio kit"));
  useEffect(() => { loadKit().then((k) => { setKit(k); continueRender(handle); }); }, [handle]);
  return kit;
};

const Inner: React.FC<{ props: FilmProps; f: number; kit: Kit }> = ({ props, f, kit }) => {
  const { camera, scene } = useThree();
  const key = JSON.stringify(props);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const tl = useMemo(() => makeTimeline(props), [key]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const world = useMemo(() => new World(props, kit), [key, kit]);
  const fx = useMemo(() => ({
    ink: new InkPass(scene, camera as THREE.PerspectiveCamera),
    lens: new LensBlur({ maxCoC: 24, nearScale: 1.2 }),
    bloom: makeBloom(),
    tone: new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL }),
    grade: new GradeEffect(GRADES.golden, GRADE_STRENGTH.golden),
    grain: new GrainEffect({ amount: 0.025, cellPx: 1.5 }),
  }), [camera, scene]);
  useEffect(() => () => fx.ink.dispose(), [fx]);
  const chain = useMemo(() => [fx.ink, fx.lens.pre, fx.lens.main, fx.bloom, fx.tone, fx.grade, fx.grain], [fx]);
  const cam = camera as THREE.PerspectiveCamera;
  const look = world.update(f, cam, scene);
  noInkFallback(world.root);
  const d = tl.dofAt(f);
  cam.getWorldDirection(fwd);
  if (d.focus) fpt.set(...d.focus(f)); else fpt.copy(look);
  fx.lens.focus = Math.max(0.3, fpt.sub(cam.position).dot(fwd));
  fx.lens.cInf = d.cInf;
  const shot = Math.min(3, Math.floor(f / tl.shotLen) + 1);
  gradeFor(fx.grade, tl.shots[shot - 1].light);
  fx.grain.seed = f;
  return (
    <>
      <primitive object={world.root} dispose={null} />
      <BridgePost nodes={chain} multisampling={4} />
    </>
  );
};

export const ShotView: React.FC<{ props: FilmProps; f: number; kit: Kit }> = ({ props, f, kit }) => {
  const { width, height } = useVideoConfig();
  return (
    <AbsoluteFill>
      <ThreeCanvas width={width} height={height} shadows gl={{ antialias: false, stencil: false, powerPreference: "high-performance", toneMappingExposure: 1.0 }}
        camera={{ fov: 40, near: 0.2, far: 8000 }}>
        <Inner props={props} f={f} kit={kit} />
      </ThreeCanvas>
    </AbsoluteFill>
  );
};

export const StudioFilm: React.FC<FilmProps> = (props) => {
  const f = useCurrentFrame();
  const kit = useKit();
  if (!kit) return null;
  return (
    <AbsoluteFill style={{ background: props.location.waktu === "pagi" ? "#ffe0b8" : "#ffcf94" }}>
      {props.audio ? <Audio src={staticFile(props.audio)} /> : null}
      <ShotView props={props} f={f} kit={kit} />
    </AbsoluteFill>
  );
};
