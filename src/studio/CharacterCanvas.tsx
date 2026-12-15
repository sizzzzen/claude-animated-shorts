// The character sheet preview: exactly the drawing the film's cast uses (toon.ts bodyFront, same Outfit + seed), so
// what the dashboard shows here is the person that walks into every script that casts the document.
import React, { useEffect, useRef } from "react";
import { Pen, bodyFront } from "../../templates/studio/toon";
import type { Expr, Outfit } from "../../templates/studio/toon";

type Props = {
  outfit: Outfit;
  seed: number;
  /** canvas angle the key light comes from; the films sit around -110° .. -135° for a front-facing card */
  light?: number;
  expr?: Expr;
  /** CSS size; the drawing is supersampled 2x for crisp ink */
  width: number;
  height: number;
  style?: React.CSSProperties;
};

export const CharacterCanvas: React.FC<Props> = ({ outfit, seed, light = -2.05, expr = "smile", width, height, style }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const key = JSON.stringify(outfit);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const k = 2;
    cv.width = 600 * k; cv.height = 1000 * k;
    const g = cv.getContext("2d");
    if (!g) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, cv.width, cv.height);
    g.setTransform(k, 0, 0, k, 0, 0);
    bodyFront(new Pen(g), outfit, { mode: "stand", expr, seed, light, facing: 0, blink: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, seed, light, expr]);
  return <canvas ref={ref} style={{ width, height, display: "block", ...style }} />;
};
