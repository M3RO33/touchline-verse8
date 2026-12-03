import * as THREE from 'three';

const PI = Math.PI, TAU = PI * 2;
const waist = .94;
const smooth = THREE.MathUtils.smoothstep;
const clamp = THREE.MathUtils.clamp;

// Smooth through the authored cross-sections without overshooting radii at tips.
function profileAt(rows, y) {
  const last = rows.length - 1;
  let lo = 0;
  while (lo < last - 1 && y > rows[lo + 1][0]) lo++;
  const a = rows[lo], b = rows[lo + 1], p = rows[Math.max(0, lo - 1)], n = rows[Math.min(last, lo + 2)];
  const dt = b[0] - a[0], t = clamp((y - a[0]) / dt, 0, 1), t2 = t * t, t3 = t2 * t;
  return a.slice(1).map((value, i) => {
    const j = i + 1;
    const tangentA = (b[j] - p[j]) / (b[0] - p[0]) * dt;
    const tangentB = (n[j] - a[j]) / (n[0] - a[0]) * dt;
    const v = (2 * t3 - 3 * t2 + 1) * value + (t3 - 2 * t2 + t) * tangentA
      + (-2 * t3 + 3 * t2) * b[j] + (t3 - t2) * tangentB;
    return clamp(v, Math.min(value, b[j]), Math.max(value, b[j]));
  });
}

function geometryFrom({positions, normals, colors, indices}) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  if (normals) geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  if (colors) geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  if (!normals) geometry.computeVertexNormals();
  return geometry;
}

// Use the avatar's original bind matrices so buying a costume while the
// in-shop avatar is already running does not deform its rest shape.
function bindCostume(parts, parent, player, geometry, material, bones) {
  const source = player.skin.skeleton;
  const inverses = bones.map(bone => source.boneInverses[source.bones.indexOf(bone)].clone());
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  parent.add(mesh);
  mesh.bind(new THREE.Skeleton(bones, inverses), player.skin.bindMatrix);
  return mesh;
}

const peelRows = [
  [-.092, .151, .014, .025, .160],
  [-.069, .131, .045, .065, .137],
  [-.025, .088, .105, .122, .086],
  [.066, .027, .151, .174, .041],
  [.225, -.009, .178, .192, .019],
  [.401, -.020, .173, .199, .022],
  [.538, -.014, .154, .163, .019],
  [.665, -.006, .139, .162, .024],
  [.795, .010, .155, .193, .008],
  [.949, .055, .152, .187, .004],
  [1.081, .115, .118, .142, .008],
  [1.204, .207, .059, .088, .004],
  [1.279, .263, .038, .057, .002],
  [1.319, .283, .025, .038, 0],
  [1.365, .300, .015, .027, -.007],
];

function peelPoint(y, theta) {
  const [cx, rx, rz, cz] = profileAt(peelRows, y);
  const ridge = 1 + .038 * Math.cos(theta * 5 - .4) + .015 * Math.cos(theta * 2 + .4);
  return new THREE.Vector3(cx + Math.sin(theta) * rx * ridge, waist + y, cz + Math.cos(theta) * rz * ridge);
}

function faceCut(y) {
  const [cx, rx] = profileAt(peelRows, y);
  const mid = .767, half = .117;
  const distance = Math.abs(y - mid) / half;
  const amount = distance < 1 ? .106 * (1 - distance * distance) ** .52 : 0;
  const centering = smooth(y, .569, .65) * (1 - smooth(y, .88, .977));
  const center = -cx * centering;
  const bearing = x => Math.asin(clamp(x / rx, -.9, .9));
  return [bearing(center + amount), bearing(center - amount)];
}

function sleeveCut(y) {
  const t = Math.abs((y - .404) / .168);
  return t < 1 ? .53 * Math.sqrt(1 - t * t) : 0;
}

function peelWeights(geometry) {
  const position = geometry.getAttribute('position'), skinIndex = [], skinWeight = [];
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i) - waist;
    let lo = 0, w = 0;
    if (y >= .46) { lo = 2; w = smooth(y, .485, .642); }
    else if (y >= .255) { lo = 1; w = smooth(y, .259, .422); }
    else w = smooth(y, .063, .24);
    skinIndex.push(lo, lo + 1, 0, 0);
    skinWeight.push(1 - w, w, 0, 0);
  }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  return geometry;
}

function normalAt(sample, y, a) {
  const tangent = sample(y, a + .001).sub(sample(y, a - .001));
  const up = sample(y + .0007, a).sub(sample(y - .0007, a));
  return tangent.cross(up).normalize();
}

function bananaShell() {
  const positions = [], normals = [], colors = [], indices = [];
  const bright = new THREE.Color('#ffc024'), golden = new THREE.Color('#bb700b');
  const edge = new THREE.Color('#ffdc59'), tip = new THREE.Color('#4d2e1e');
  const color = new THREE.Color();
  const start = peelRows[0][0], finish = peelRows.at(-1)[0];
  const yList = [...new Set([
    ...Array.from({length:79}, (_, i) => start + (finish - start) * i / 78),
    .65, .884, .236, .572,
  ])].sort((a, b) => a - b);
  for (const [band, columns] of [15, 26, 15].entries()) {
    const offset = positions.length / 3;
    for (const [row, y] of yList.entries()) {
      const [right, left] = faceCut(y), cut = sleeveCut(y);
      const [a, b] = [[right, PI / 2 - cut], [PI / 2 + cut, PI * 1.5 - cut], [PI * 1.5 + cut, TAU + left]][band];
      for (let i = 0; i <= columns; i++) {
        const theta = a + (b - a) * i / columns, v = peelPoint(y, theta);
        const n = normalAt(peelPoint, y, theta);
        positions.push(v.x, v.y, v.z);
        normals.push(n.x, n.y, n.z);
        const ridge = (1 - Math.cos(theta * 5 - .4)) * .5;
        const rim = ((band === 0 && i < 2) || (band === 2 && i > columns - 2))
          && y > .65 && y < .884;
        const inner = smooth(Math.sin(theta), .13, .92);
        color.copy(bright).lerp(golden, .07 + ridge * .27 + inner * .23 + (1 - Math.cos(theta)) * .09);
        if (rim) color.lerp(edge, .42);
        const stem = Math.max(smooth(y, 1.245, 1.329), 1 - smooth(y, -.082, -.054));
        color.lerp(tip, stem);
        const tint = .016 * Math.sin(theta * 13 + y * 2) * Math.sin(theta * 7 - y * 3);
        color.multiplyScalar(1 + tint);
        colors.push(color.r, color.g, color.b);
        if (row < yList.length - 1 && i < columns) {
          const j = offset + row * (columns + 1) + i, next = j + columns + 1;
          indices.push(j, j + 1, next, j + 1, next + 1, next);
        }
      }
    }
  }
  // Cap the two stems, leaving the face and arm apertures open.
  for (const [y, up] of [[start, false], [finish, true]]) {
    const [cx, , , cz] = profileAt(peelRows, y), center = positions.length / 3;
    positions.push(cx, waist + y, cz); normals.push(0, up ? 1 : -1, 0);
    colors.push(tip.r, tip.g, tip.b);
    for (let i = 0; i <= 32; i++) {
      positions.push(...peelPoint(y, i / 32 * TAU).toArray());
      normals.push(0, up ? 1 : -1, 0);
      colors.push(tip.r, tip.g, tip.b);
      if (i < 32) {
        const a = center + i + 1, b = a + 1;
        indices.push(center, up ? a : b, up ? b : a);
      }
    }
  }
  return geometryFrom({positions, normals, colors, indices});
}

function apertureTube(low, high, bounds, radius) {
  const count = 26, points = [];
  for (let i = 0; i < count * 2; i++) {
    const side = i < count ? 0 : 1, theta = i / (count * 2) * TAU;
    const y = (low + high) * .5 - (high - low) * .5 * Math.cos(theta);
    points.push(peelPoint(y, bounds(y)[side]));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true), count * 2, radius, 8, true);
}

// Two broad cuffs peel away from the body in opposite directions. The fabric
// follows the same bones as the fruit and its outline stays clear of elbows.
function foldedRind(side) {
  const left = side < 0;
  const positions = [], colors = [], indices = [];
  const spine = new THREE.CatmullRomCurve3((left ? [
    [-.112, .431, .153], [-.143, .333, .158], [-.170, .284, .212],
    [-.184, .249, .261], [-.173, .277, .290], [-.150, .311, .278],
  ] : [
    [.080, .267, .169], [.120, .190, .169], [.161, .139, .204],
    [.169, .132, .245], [.145, .164, .268],
  ]).map(([x,y,z]) => new THREE.Vector3(x, y + waist, z)));
  const rows = 24, columns = 8, base = new THREE.Color(left ? '#f0a014' : '#dd8b09');
  const cut = new THREE.Color('#ffe19e'), shade = new THREE.Color('#a4580c');
  const color = new THREE.Color();
  for (let j = 0; j <= rows; j++) {
    const t = j / rows, center = spine.getPoint(t);
    const w = (left ? .050 : .041) * (1 - .83 * smooth(t, .31, 1));
    for (let i = 0; i <= columns; i++) {
      const u = i / columns * 2 - 1;
      positions.push(center.x + w * u, center.y - side * w * u * .18,
        center.z + Math.cos(u * PI / 2) * .013 - Math.abs(u) * .018 * t);
      color.copy(base).lerp(cut, smooth(t, .36, .90) * .84).lerp(shade, Math.abs(u) ** 5 * .24);
      colors.push(color.r, color.g, color.b);
      if (i < columns && j < rows) {
        const a = j * (columns + 1) + i, b = a + columns + 1;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  return geometryFrom({positions, colors, indices});
}

export function buildBananaIcon(p, parts) {
  const root = parts.attach(p.group), bones = [p.body, p.spine, p.chest, p.headPivot];
  const peel = parts.material('#ffdb54'), edge = parts.material('#ffebb4'), cuffs = parts.material('#d0a043');
  peel.color.set('#ffffff');peel.vertexColors = true;peel.side = THREE.DoubleSide;peel.roughness = .78;
  bindCostume(parts, root, p, peelWeights(bananaShell()), peel, bones);
  const face = apertureTube(.65, .884, faceCut, .010);
  bindCostume(parts, root, p, peelWeights(face), edge, bones);
  for (const side of [PI / 2, PI * 1.5]) {
    const arc = y => [side - sleeveCut(y), side + sleeveCut(y)];
    bindCostume(parts, root, p, peelWeights(apertureTube(.236, .572, arc, .0045)), cuffs, bones);
  }
  const rind = parts.material('#d59113');
  rind.color.set('#ffffff');rind.vertexColors = true;rind.side = THREE.DoubleSide;rind.roughness = .80;
  for (const side of [-1, 1]) bindCostume(parts, root, p, peelWeights(foldedRind(side)), rind, bones);
}
