// Deterministic replacement for <EffectComposer> from @react-three/postprocessing.
//
// Why this exists: that wrapper allocates its `postprocessing` composer inside a passive effect, but
// @remotion/three advances a frame from a passive effect of its own that is mounted *before* the
// composition's children. The composer takes R3F's render priority (so R3F stops drawing by itself)
// while its `useFrame` callback still sees `composerState === null`, so the first advanced frame of
// every canvas is never drawn: a `remotion still` (always a fresh mount, one advance) came out as the
// plain AbsoluteFill background, and every crossfade canvas was blank on its first frame.
//
// Here the composer and its pass chain are built during render / layout effects, which are all done
// before the first advance, so frame 0 of every canvas draws through the full chain.
//
// The pass grouping copies @react-three/postprocessing's `buildPasses(..., mergeMode: "auto")`:
// consecutive Effects share one EffectPass unless a convolution effect would be merged with another
// convolution / MAIN_UV effect (those need their own buffer).
import React, { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { Effect, EffectAttribute, EffectComposer, EffectPass, Pass, RenderPass } from "postprocessing";

const isConvolution = (e: Effect) => (e.getAttributes() & EffectAttribute.CONVOLUTION) !== 0;

const buildChain = (camera: THREE.Camera, nodes: (Effect | Pass | null)[]) => {
  const list = nodes.filter((n): n is Effect | Pass => n !== null);
  const passes: Pass[] = [];
  for (let i = 0; i < list.length; i++) {
    const node = list[i];
    if (node instanceof Pass) { passes.push(node); continue; }
    const effects: Effect[] = [node];
    let conv = isConvolution(node);
    for (let next = list[i + 1]; next instanceof Effect; next = list[i + 1]) {
      const nextConv = isConvolution(next);
      if (conv && nextConv) break;
      effects.push(next);
      conv = conv || nextConv;
      i++;
    }
    passes.push(new EffectPass(camera, ...effects));
  }
  return passes;
};

export type BridgePostProps = {
  /** ordered chain: `Pass` instances are inserted as-is, `Effect`s are grouped into EffectPasses */
  nodes: (Effect | Pass | null)[];
  multisampling?: number;
};

export const BridgePost: React.FC<BridgePostProps> = ({ nodes, multisampling = 4 }) => {
  const { gl, scene, camera } = useThree();
  const size = useRef({ width: -1, height: -1 });

  // created during render: exists before @remotion/three's first advance()
  const composer = useMemo(
    () => new EffectComposer(gl, { multisampling, frameBufferType: THREE.HalfFloatType }),
    [gl, multisampling],
  );

  useLayoutEffect(() => {
    composer.addPass(new RenderPass(scene, camera));
    const chain = buildChain(camera, nodes);
    for (const pass of chain) composer.addPass(pass);
    const s = gl.getSize(new THREE.Vector2());
    composer.setSize(s.width, s.height);
    size.current = { width: s.width, height: s.height };
    // the tone mapping lives in the chain (ToneMappingEffect), the renderer must not apply it twice
    const toneMapping = gl.toneMapping;
    gl.toneMapping = THREE.NoToneMapping;
    return () => {
      gl.toneMapping = toneMapping;
      for (const pass of [...composer.passes]) composer.removePass(pass);
      for (const pass of chain) pass.dispose();
      composer.dispose();
    };
  }, [composer, gl, scene, camera, nodes]);

  // priority > 0: R3F hands the frame over to the composer instead of drawing the raw scene
  useFrame((state, delta) => {
    const s = state.size;
    if (s.width !== size.current.width || s.height !== size.current.height) {
      composer.setSize(s.width, s.height);
      size.current = { width: s.width, height: s.height };
    }
    composer.render(delta);
  }, 1);

  return null;
};
