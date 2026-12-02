/** Small vector helpers shared by the section modules. Pure. */

export function dot(a: Float64Array, b: Float64Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
}

/** Scales `v` to unit length in place (a zero vector stays zero) and returns it. */
export function normalise(v: Float64Array): Float64Array {
  const l = Math.sqrt(dot(v, v));
  if (l > 0) for (let i = 0; i < v.length; i++) v[i]! /= l;
  return v;
}

/** Normalised sum of the members' vectors. */
export function centroidOf(vectors: readonly Float64Array[], members: readonly number[]): Float64Array {
  const c = new Float64Array(vectors[0]?.length ?? 0);
  for (const i of members) for (let d = 0; d < c.length; d++) c[d]! += vectors[i]![d]!;
  return normalise(c);
}
