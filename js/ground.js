// [Mpls] How high the street is at (x, z) for something now at height y: Slop New York's modules assume Manhattan's
// flat ground at y = 0; Minneapolis has hills and bridges. mpls-city.js sets `at` once the ground is loaded.
// `walk` is the same for whoever may be off the roadway: up on the kerbs and sidewalks.
const ground = { at: (x, z, y) => 0, walk: (x, z, y) => 0 };

export { ground };
