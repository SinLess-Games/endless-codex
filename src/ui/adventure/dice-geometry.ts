// Convex polyhedra projected from real three-dimensional vertices. Cosmetic only.
type Point = readonly [number, number, number];
const phi = (1 + Math.sqrt(5)) / 2;
const signs = [-1, 1];
const cube: Point[] = signs.flatMap((x) =>
  signs.flatMap((y) => signs.map((z) => [x, y, z] as Point)),
);
const ico: Point[] = signs.flatMap((a) =>
  signs.flatMap(
    (b) =>
      [
        [0, a, b * phi],
        [a, b * phi, 0],
        [b * phi, 0, a],
      ] as Point[],
  ),
);
const dodeca: Point[] = [
  ...cube,
  ...signs.flatMap((a) =>
    signs.flatMap(
      (b) =>
        [
          [0, a / phi, b * phi],
          [a / phi, b * phi, 0],
          [b * phi, 0, a / phi],
        ] as Point[],
    ),
  ),
];
const antiprism: Point[] = Array.from({ length: 10 }, (_, i) => [
  Math.cos((i * Math.PI) / 5),
  Math.sin((i * Math.PI) / 5),
  i % 2 === 0 ? 0.5 : -0.5,
]);
const subtract = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Point, b: Point): Point => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (p: Point): Point => {
  const n = Math.hypot(...p);
  return [p[0] / n, p[1] / n, p[2] / n];
};
function center(points: Point[]): Point {
  return [0, 1, 2].map(
    (axis) => points.reduce((sum, p) => sum + p[axis], 0) / points.length,
  ) as unknown as Point;
}
function faces(vertices: Point[]): number[][] {
  const unique = new Map<string, number[]>();
  for (let i = 0; i < vertices.length; i++)
    for (let j = i + 1; j < vertices.length; j++)
      for (let k = j + 1; k < vertices.length; k++) {
        const normal = cross(
          subtract(vertices[j], vertices[i]),
          subtract(vertices[k], vertices[i]),
        );
        if (Math.hypot(...normal) < 1e-8) continue;
        const distances = vertices.map((p) => dot(normal, subtract(p, vertices[i])));
        if (distances.some((v) => v > 1e-7) && distances.some((v) => v < -1e-7)) continue;
        const ids = distances.flatMap((v, index) => (Math.abs(v) < 1e-7 ? [index] : []));
        const key = ids.join(",");
        if (unique.has(key)) continue;
        const c = center(ids.map((id) => vertices[id]));
        const u = unit(subtract(vertices[ids[0]], c));
        const v = unit(cross(normal, u));
        ids.sort(
          (a, b) =>
            Math.atan2(dot(subtract(vertices[a], c), v), dot(subtract(vertices[a], c), u)) -
            Math.atan2(dot(subtract(vertices[b], c), v), dot(subtract(vertices[b], c), u)),
        );
        unique.set(key, ids);
      }
  return [...unique.values()];
}
const trapezohedron = faces(antiprism).map((f) => {
  const points = f.map((i) => antiprism[i]),
    normal = unit(cross(subtract(points[1], points[0]), subtract(points[2], points[0])));
  const distance = dot(normal, points[0]);
  return normal.map((v) => v / distance) as unknown as Point;
});
const models: Record<number, Point[]> = {
  4: [
    [1, 1, 1],
    [1, -1, -1],
    [-1, 1, -1],
    [-1, -1, 1],
  ],
  6: cube,
  8: [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ],
  10: trapezohedron,
  12: dodeca,
  20: ico,
};
const meshes = Object.fromEntries(
  Object.entries(models).map(([s, points]) => {
    const scale = Math.max(...points.map((p) => Math.hypot(...p)));
    return [
      s,
      {
        points: points.map((p) => p.map((v) => v / scale) as unknown as Point),
        faces: faces(points),
      },
    ];
  }),
);
export function dieMesh(sides: number) {
  return meshes[sides === 100 ? 10 : sides] ?? meshes[20];
}
export function projectDie(sides: number, angle: number) {
  const mesh = dieMesh(sides);
  const points = mesh.points.map(([x, y, z]) => {
    const a = angle + 0.5,
      b = angle * 0.7 + 0.6;
    const u = x * Math.cos(a) + z * Math.sin(a),
      w = z * Math.cos(a) - x * Math.sin(a);
    return [u, y * Math.cos(b) - w * Math.sin(b), y * Math.sin(b) + w * Math.cos(b)] as Point;
  });
  return mesh.faces
    .map((face) => {
      const p = face.map((i) => points[i]);
      const z = center(p)[2];
      return {
        points: p
          .map(([x, y, z0]) => {
            const perspective = 1 / (1 - z0 * 0.18);
            return (
              (50 + x * 35 * perspective).toFixed(2) + "," + (50 - y * 35 * perspective).toFixed(2)
            );
          })
          .join(" "),
        depth: z,
      };
    })
    .sort((a, b) => a.depth - b.depth);
}
