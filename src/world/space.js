// Design space ↔ world space.
// Design space = normalized screen coordinates of the 16:9 reference (x right, y down).
// The camera rests at the origin looking down −Z with a vertical FOV of CAMERA.fov,
// so a design point (sx, sy) at depth D maps to a unique world point. Every layer
// authored in design space therefore lines up with the reference at rest, and gains
// real parallax as soon as the camera moves.
import { CAMERA, REF } from '../config.js';

export const A0 = 16 / 9;
export const TAN = Math.tan(((CAMERA.fov * Math.PI) / 180) / 2);

export function designToWorld(sx, sy, D, out = [0, 0, 0]) {
  const hh = D * TAN;
  out[0] = (sx - 0.5) * 2 * hh * A0;
  out[1] = (0.5 - sy) * 2 * hh;
  out[2] = -D;
  return out;
}

/** Size of `px` reference pixels (reference is REF.h px tall) in world units at depth D. */
export function pxToWorld(px, D) {
  return (px / REF.h) * 2 * D * TAN;
}

/** Design-space height (fraction of screen height) → world units at depth D. */
export function hToWorld(h, D) {
  return h * 2 * D * TAN;
}
