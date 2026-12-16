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
import { makeTimeline, shotsAt } from "./story";
import type { DialogLine, DialogTone, FilmProps } from "./spec";

/** frames the script renders to: three equal shots at 30 fps */
export const studioFrames = (props: FilmProps) => Math.round(props.script.seconds * 30);

/** approximate spoken speed per tone (chars/s) for the acted voices; captions follow the speech, not a narrator pace */
const CAPTION_CPS: Record<DialogTone, number> = {
  biasa: 11.5, jual: 16, kesal: 16, usil: 32, takut: 28, kaget: 14,
};

/** fallback caption length when the scorer has not measured the line yet: about the speech length, capped by the next line */
export const captionDur = (text: string, tone: DialogTone = "biasa") =>
  Math.min(4.2, Math.max(0.9, 0.2 + text.length / (CAPTION_CPS[tone] ?? 12)));

/** the line on screen at film time t (dialog sorted by start; a line gives way to the next one);
 *  the scorer's measured `dur` wins, with a 0.12 s tail so the bubble leaves just after the voice ends */
export const captionAt = (props: FilmProps, t: number): { line: DialogLine; name: string; end: number } | null => {
  const lines = [...(props.script.dialog ?? [])].filter((l) => l.text.trim()).sort((a, b) => a.at - b.at);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const next = lines[i + 1];
    const held = typeof l.dur === "number" && l.dur > 0 ? l.dur + 0.12 : captionDur(l.text, l.tone);
    const end = Math.min(l.at + held, (next ? next.at : props.script.seconds) - 0.01, props.script.seconds);
    if (t >= l.at && t < end && end > l.at) {
      const name = props.characters.find((c) => c.id === l.characterId)?.name ?? l.characterId;
      return { line: l, name, end };
    }
  }
  return null;
};

const Caption: React.FC<{ cap: { line: DialogLine; name: string; end: number }; t: number }> = ({ cap, t }) => {
  const lt = t - cap.line.at;
  const remain = cap.end - t;
  const pop = Math.min(1, Math.max(0, lt / 0.16));
  const back = 1 + 2.2 * Math.pow(pop - 1, 3) + 1.2 * Math.pow(pop - 1, 2);   // ease-out with a little overshoot
  const alpha = Math.min(1, lt / 0.05) * Math.min(1, remain / 0.09);
  return (
    <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", paddingBottom: 250, pointerEvents: "none" }}>
      <div style={{
        maxWidth: 930, display: "flex", flexDirection: "column", alignItems: "center",
        opacity: Math.max(0, Math.min(1, alpha)),
        transform: `translateY(${(1 - pop) * 20}px) scale(${0.88 + 0.12 * back})`,
        transformOrigin: "50% 100%",
      }}>
        <div style={{
          background: "#2a1c12", color: "#ffe6a8", borderRadius: 999, padding: "5px 24px 7px",
          fontSize: 29, fontWeight: 900, letterSpacing: 1.4, textTransform: "uppercase",
          marginBottom: 10, boxShadow: "0 4px 0 rgba(42,28,18,0.22)",
          fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        }}>{cap.name}</div>
        <div style={{
          background: "#fff7e3", border: "5px solid #2a1c12", borderRadius: 30,
          padding: "18px 38px 22px", color: "#2a1c12", fontSize: 50, fontWeight: 900, lineHeight: 1.16,
          textAlign: "center", textWrap: "balance",
          boxShadow: "0 10px 0 rgba(42,28,18,0.38), 0 20px 36px rgba(0,0,0,0.30)",
          fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        }}>{cap.line.text}</div>
      </div>
    </AbsoluteFill>
  );
};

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
  const shot = Math.min(tl.shots.length, shotsAt(tl, f));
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
  const t = f / 30;
  const cap = captionAt(props, t);
  // the comedy freeze-frame: from freezeAt on, the picture holds the last pose while captions + audio run on
  const fz = props.script.freezeAt !== undefined ? Math.round(props.script.freezeAt * 30) : null;
  const rf = fz !== null && f >= fz ? fz : f;
  // background behind the render (seen only on load): the active shot's own set and time of day
  const tl = makeTimeline(props);
  const shot = tl.shots[Math.max(0, Math.min(tl.shots.length - 1, shotsAt(tl, rf) - 1))] ?? tl.shots[0];
  const loc = [props.location, ...(props.locations ?? [])].find((l) => l.id === shot?.locationId) ?? props.location;
  return (
    <AbsoluteFill style={{ background: loc.waktu === "pagi" ? "#ffe0b8" : "#ffcf94" }}>
      {props.audio ? <Audio src={staticFile(props.audio)} /> : null}
      <ShotView props={props} f={rf} kit={kit} />
      {cap ? <Caption cap={cap} t={t} /> : null}
    </AbsoluteFill>
  );
};
