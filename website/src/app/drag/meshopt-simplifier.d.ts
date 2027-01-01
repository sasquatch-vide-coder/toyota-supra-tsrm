declare module "three/examples/jsm/libs/meshopt_simplifier.module.js" {
  export const MeshoptSimplifier: {
    ready: Promise<void>;
    /** Fewer triangles over the same corners, and how far off they are. The strides count floats, and the weights say how much each number at a corner matters. */
    simplifyWithAttributes(
      indices: Uint32Array, positions: Float32Array, stride: number, attributes: Float32Array, attributeStride: number, weights: number[], lock: Uint8Array | null,
      most: number, error: number, flags?: ("LockBorder" | "ErrorAbsolute" | "Sparse" | "Prune")[],
    ): [Uint32Array, number];
  };
}
