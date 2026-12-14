// Renderer smoke test, registered as its own root: `npx remotion render src/test_simple.tsx TestSimple <out.mp4>`.
// A minimal Three.js scene with one light and five cubes — kept because it isolates the renderer itself (including the
// @react-three/postprocessing composer) from the bridge world. `out/bridge/simple_test.mp4` is the baseline used to
// prove a renderer fix did not change output; see docs/BRIDGE_RENDER.md.
import React, { useMemo } from "react";
import { Composition, registerRoot } from "remotion";
import { ThreeCanvas } from "@remotion/three";
import * as THREE from "three";
import { useThree, useFrame } from "@react-three/fiber";

const FPS = 30;
const DURATION = 180; // 6 seconds

const SimpleScene: React.FC = () => {
  const { scene, camera } = useThree();
  
  const cubes = useMemo(() => {
    const group = new THREE.Group();
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ 
      color: 0x4ecdc4,
      roughness: 0.3,
      metalness: 0.1
    });
    
    for (let i = 0; i < 5; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set((i - 2) * 2.5, 0, 0);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    
    const light = new THREE.DirectionalLight(0xffffff, 2);
    light.position.set(5, 10, 5);
    light.castShadow = true;
    light.shadow.mapSize.set(2048, 2048);
    group.add(light);
    
    const ambient = new THREE.AmbientLight(0x404040, 0.5);
    group.add(ambient);
    
    return group;
  }, []);
  
  useFrame((_, delta) => {
    if (cubes) {
      cubes.rotation.y += delta * 0.3;
      cubes.children.forEach((child, i) => {
        if (child instanceof THREE.Mesh) {
          child.rotation.x += delta * (0.5 + i * 0.2);
          child.rotation.z += delta * (0.3 + i * 0.1);
        }
      });
    }
  });
  
  return <primitive object={cubes} />;
};

const Inner: React.FC = () => {
  return (
    <ThreeCanvas
      width={1080}
      height={1920}
      camera={{ position: [0, 3, 8], fov: 40 }}
      shadows
      gl={{ antialias: true, alpha: true }}
    >
      <SimpleScene />
    </ThreeCanvas>
  );
};

const TestSimple: React.FC = () => (
  <Composition
    id="TestSimple"
    component={Inner}
    durationInFrames={DURATION}
    fps={FPS}
    width={1080}
    height={1920}
  />
);

registerRoot(() => <TestSimple />);