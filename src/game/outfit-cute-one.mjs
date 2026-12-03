import * as THREE from 'three';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const TAU = 2 * Math.PI;
const MASCOT_HEIGHT = 1.88;
const CADENCE = 2.23;
const MAX_CONTACT_TRAVEL = .199;
const fract = value => value - Math.floor(value);

function rabbitGait(pose) {
  const motion = pose.refereeMotion ?? pose;
  const time = pose.time ?? 0;
  const yaw = pose.yaw ?? 0;
  const speed = clamp(motion.speed ?? pose.speed ?? 0, 0, 6.4);
  const period = motion.period ?? pose.period ?? .68;
  const phase = motion.phase ?? pose.phases?.[0];
  const expected = time / period;
  const clock = motion.gaitCycle ?? pose.gaitCycle
    ?? (phase == null ? expected : Math.round(expected - phase) + phase);
  const turn = clamp(motion.turnRate ?? pose.turnRate ?? 0, -3, 3);
  const acceleration = clamp(motion.acceleration ?? pose.acceleration ?? 0, -7, 7);
  const center = [pose.hip?.[0] ?? 0, pose.hip?.[2] ?? 0];
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const path = motion.gaitPath ?? pose.gaitPath ?? (sampleTime => {
    const dt = sampleTime - time;
    const distance = dt * Math.max(0, speed + .5 * acceleration * dt);
    const heading = yaw + turn * dt * .5;
    return [center[0] + Math.sin(heading) * distance, center[1] + Math.cos(heading) * distance];
  });
  const gaitTimeAt = motion.gaitTimeAt ?? pose.gaitTimeAt ?? (cycle => time + (cycle - clock) * period);
  const pathCenter = path(time);
  const root = Math.hypot(pathCenter[0] - center[0], pathCenter[1] - center[1]) < .24 ? center : pathCenter;
  const effort = smoothstep(speed, .45, 4.6);
  const moving = smoothstep(speed, .12, .68);

  function touchdown(cycle, side, width) {
    const start = gaitTimeAt(cycle / CADENCE);
    const duration = gaitTimeAt((cycle + 1) / CADENCE) - start;
    const before = path(start - .035), after = path(start + .035);
    const dx = after[0] - before[0], dz = after[1] - before[1];
    const localSpeed = Math.hypot(dx, dz) / .07;
    const heading = localSpeed > .06 ? Math.atan2(dx, dz) : yaw;
    const release = start + Math.min(duration * lerp(.64, .37, effort),
      MAX_CONTACT_TRAVEL / Math.max(.18, localSpeed));
    const from = path(start), to = path(release);
    const contact = [
      lerp(from[0], to[0], .46) + side * width * Math.cos(heading),
      lerp(from[1], to[1], .46) - side * width * Math.sin(heading),
    ];
    return { start, release, heading, contact };
  }

  function shoe(index, neutral, scale) {
    const side = index === 0 ? -1 : 1;
    const cycle = Math.floor(clock * CADENCE + index * .5) - index * .5;
    const width = Math.abs(neutral.x * scale) + .013;
    const from = touchdown(cycle, side, width), to = touchdown(cycle + 1, side, width);
    const swing = clamp((time - from.release) / Math.max(.018, to.start - from.release), 0, 1);
    const support = clamp((time - from.start) / Math.max(.013, from.release - from.start), 0, 1);
    const travel = swing * swing * (3 - 2 * swing);
    const lift = Math.sin(Math.PI * swing) ** 2 * lerp(.067, .104, effort);
    const x = lerp(from.contact[0], to.contact[0], travel) - root[0];
    const z = lerp(from.contact[1], to.contact[1], travel) - root[1];
    const initialHeading = Math.atan2(Math.sin(from.heading - yaw), Math.cos(from.heading - yaw));
    const finalHeading = Math.atan2(Math.sin(to.heading - yaw), Math.cos(to.heading - yaw));
    const pitch = swing > 0
      ? .26 * (1 - smoothstep(swing, 0, .50)) - .16 * smoothstep(swing, .58, 1)
      : -.16 * (1 - smoothstep(support, 0, .36)) + .26 * smoothstep(support, .56, 1);
    return {
      x: lerp(neutral.x, (cos * x - sin * z) / scale, moving) + side * lift * .12 / scale,
      z: neutral.z + clamp((sin * x + cos * z) / scale, -.405, .405) * moving,
      lift: lift * moving / scale, pitch: pitch * moving,
      yaw: side * .065 + lerp(initialHeading, finalHeading, travel) * moving,
    };
  }

  return { stride: fract(clock * CADENCE), effort, moving, turn, acceleration, shoe };
}

function controllerFor(scene) {
  const parent = new THREE.Quaternion(), fitted = new THREE.Quaternion(), delta = new THREE.Quaternion();
  const position = new THREE.Vector3(), reach = new THREE.Vector3(), knee = new THREE.Vector3();
  const bend = new THREE.Vector3(), segment = new THREE.Vector3();
  function point(node, out = new THREE.Vector3()) {
    return scene.worldToLocal(node.getWorldPosition(out));
  }
  function orientation(node, out = new THREE.Quaternion()) {
    scene.getWorldQuaternion(fitted).invert();
    return node.getWorldQuaternion(out).premultiply(fitted);
  }
  function orient(node, value) {
    scene.getWorldQuaternion(fitted);
    node.parent.getWorldQuaternion(parent);
    node.quaternion.copy(parent.invert().multiply(fitted).multiply(value));
  }
  function chain(upper, lower, end) {
    const base = point(upper), joint = point(lower), neutral = point(end);
    const upperDir = joint.clone().sub(base), lowerDir = neutral.clone().sub(joint);
    return {
      upper, lower, end, neutral,
      upperLength: upperDir.length(), lowerLength: lowerDir.length(),
      upperDir: upperDir.normalize(), lowerDir: lowerDir.normalize(),
      upperFit: orientation(upper), lowerFit: orientation(lower), endFit: orientation(end),
      target: new THREE.Vector3(), pole: new THREE.Vector3(),
    };
  }
  function solve(limb) {
    point(limb.upper, position);
    reach.copy(limb.target).sub(position);
    const raw = Math.max(reach.length(), .001);
    reach.multiplyScalar(1 / raw);
    bend.copy(limb.pole).addScaledVector(reach, -limb.pole.dot(reach)).normalize();
    const target = clamp(raw, Math.abs(limb.upperLength - limb.lowerLength) + .012,
      limb.upperLength + limb.lowerLength - .004);
    const toward = (limb.upperLength ** 2 - limb.lowerLength ** 2 + target ** 2) / (2 * target);
    const aside = Math.sqrt(Math.max(.00001, limb.upperLength ** 2 - toward ** 2));
    knee.copy(reach).multiplyScalar(toward).addScaledVector(bend, aside);
    delta.setFromUnitVectors(limb.upperDir, segment.copy(knee).normalize()).multiply(limb.upperFit);
    orient(limb.upper, delta);
    segment.copy(reach).multiplyScalar(target).sub(knee).normalize();
    delta.setFromUnitVectors(limb.lowerDir, segment).multiply(limb.lowerFit);
    orient(limb.lower, delta);
  }
  return { point, orientation, orient, chain, solve };
}

function captureSoles(fit, meshes, legs, floor) {
  const p = new THREE.Vector3(), floorPoint = new THREE.Vector3();
  const soles = [[], []];
  for (const mesh of meshes) {
    mesh.skeleton.update();
    const positions = mesh.geometry.getAttribute('position');
    for (let vertex = 0; vertex < positions.count; vertex++) {
      mesh.getVertexPosition(vertex, p);
      fit.worldToLocal(mesh.localToWorld(p));
      if (p.y > floor + .041) continue;
      const index = p.x < 0 ? 0 : 1;
      soles[index].push(floorPoint.copy(p).sub(legs[index].neutral).clone());
    }
  }
  if (soles.some(sole => sole.length === 0)) throw new Error('Bunny soles are missing from its source mesh');
  return soles.map(points => ({
    points, heel: points.reduce((prev, next) => next.z < prev.z ? next : prev),
    toe: points.reduce((prev, next) => next.z > prev.z ? next : prev),
  }));
}

function pawSurface(meshes, hand) {
  const point = new THREE.Vector3(), samples = [];
  for (const mesh of meshes) {
    const handIndex = mesh.skeleton.bones.indexOf(hand);
    if (handIndex < 0) continue;
    const joints = mesh.geometry.getAttribute('skinIndex');
    const weights = mesh.geometry.getAttribute('skinWeight');
    for (let vertex = 0; vertex < joints.count; vertex++) {
      let weight = 0;
      for (let slot = 0; slot < 4; slot++) {
        if (joints.getComponent(vertex, slot) === handIndex) weight += weights.getComponent(vertex, slot);
      }
      if (weight < .71) continue;
      mesh.getVertexPosition(vertex, point);
      samples.push(hand.worldToLocal(mesh.localToWorld(point)).clone());
    }
  }
  if (!samples.length) throw new Error('Bunny source paw has no rigid grip surface');
  return samples;
}

function gestures(pose) {
  if (pose.refereeGesture) {
    return [pose.refereeGesture.card ?? 0, pose.refereeGesture.whistle ?? 0];
  }
  const raise = -(pose.armRotations?.[1]?.[0] ?? 0);
  return [
    pose.armPose === 'card' ? 1 : smoothstep(raise, 1.52, 2.64),
    pose.gesture === 'whistle' ? (pose.gestureWeight ?? 1) : 0,
  ];
}

export function mountCuteOne(actor, model) {
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model, true);
  const scale = MASCOT_HEIGHT / (box.max.y - box.min.y);
  const names = new Map(), meshes = [];
  model.traverse(node => {
    if (node.isBone) names.set(node.name.replace(/[^a-zA-Z0-9]/g, ''), node);
    if (node.isSkinnedMesh) {
      node.castShadow = true;
      node.frustumCulled = false;
      meshes.push(node);
    }
  });
  const get = name => {
    const bone = names.get(name);
    if (!bone) throw new Error('Bunny source joint is missing: ' + name);
    return bone;
  };
  const root = get('Root'), belly = get('Belly'), hips = get('Hips');
  const abdomen = get('Abdomen'), chest = get('Torso'), neck = get('Neck'), head = get('Head');
  const sides = ['R', 'L'];
  const armBones = sides.map(side => ['UpperArm','LowerArm','Fist'].map(label => get(label + side)));
  const legBones = sides.map(side => ['UpperLeg','LowerLeg','Foot'].map(label => get(label + side)));
  const ears = sides.map(side => [1,2,3].map(depth => get('Ear' + depth + side)));
  if (!meshes.length || !Number.isFinite(scale) || scale <= 0) throw new Error('Invalid bunny source model');
  const carrier = new THREE.Group();
  const fit = new THREE.Group();
  fit.name = 'referee-bunny';
  fit.add(carrier);
  carrier.add(model);
  fit.updateMatrixWorld(true);
  const tracker = controllerFor(fit);
  const legs = legBones.map(bones => tracker.chain(...bones));
  const arms = armBones.map(bones => tracker.chain(...bones));
  const soles = captureSoles(fit, meshes, legs, box.min.y);
  const paw = pawSurface(meshes, arms[1].end);
  const neutral = new Map([root,belly,hips,abdomen,chest,neck,head,...ears.flat()]
    .map(bone => [bone, bone.quaternion.clone()]));
  const angular = new THREE.Euler(), rotation = new THREE.Quaternion();
  const stanceHeading = new THREE.Quaternion(), inverseBone = new THREE.Quaternion();
  const axis = new THREE.Vector3(), shoePoint = new THREE.Vector3(), pivot = new THREE.Vector3();
  const shoulder = new THREE.Vector3(), elbow = new THREE.Vector3(), wrist = new THREE.Vector3();
  const target = new THREE.Vector3(), gripPoint = new THREE.Vector3();
  const vertical = new THREE.Vector3(0, 1, 0);
  const cardAxis = new THREE.Vector3(), handMatrix = new THREE.Matrix4();
  const cardAnchor = new THREE.Object3D();
  cardAnchor.name = 'bunny-paw-card';
  arms[1].end.add(cardAnchor);

  function turnJoint(joint, pitch, yaw, roll) {
    rotation.setFromEuler(angular.set(pitch, yaw, roll, 'XYZ'));
    joint.quaternion.copy(neutral.get(joint)).multiply(rotation);
  }

  function update(pose) {
    if (!pose) return;
    const t = pose.time ?? 0;
    const { stride, effort, moving, turn, acceleration, shoe } = rabbitGait(pose);
    const step = stride * TAU, sway = Math.sin(step), breath = Math.sin(t * 2.2);
    const landing = Math.exp(2.8 * (Math.cos(step * 2 - .45) - 1));
    const brace = smoothstep(-acceleration, .7, 4.7);
    const [raising, blowing] = gestures(pose);
    const card = clamp(raising, 0, 1), whistle = clamp(blowing, 0, 1) * (1 - card);
    carrier.position.set(.035 * sway * moving,
      -.045 - moving * (.048 + landing * .036) + .012 * breath,
      -.023 * effort + .024 * brace * moving);
    turnJoint(root, .070 * effort, turn * .022, -sway * .025 * moving);
    turnJoint(hips, .032 * landing * moving, -.083 * sway * moving, .033 * sway * moving);
    turnJoint(belly, .050 * effort + .015 * breath, .038 * sway * moving, -.041 * sway * moving);
    turnJoint(abdomen, .103 * effort - .068 * brace, .10 * sway * moving, -.042 * sway * moving);
    turnJoint(chest, .056 * effort + breath * .021, .046 * sway * moving, .027 * sway * moving);
    turnJoint(neck, -.091 * effort, turn * .025, .027 * sway * moving);
    turnJoint(head, -.063 * effort + (pose.headPitch ?? 0) * .44 + .035 * whistle,
      clamp(pose.headYaw ?? 0, -.68, .68) * .56, -.029 * sway * moving);
    ears.forEach((ear, index) => {
      const side = index ? -1 : 1;
      ear.forEach((bone, depth) => turnJoint(bone,
        (.033 + depth * .041) * Math.sin(step * 2 - .57 * depth + .66 * index) * moving
          - (.023 + depth * .026) * effort + .017 * Math.sin(t * 2.45 - depth * .7),
        side * .018 * sway * moving, side * (.013 + depth * .024) * (sway * moving + .12 * breath)));
    });

    let lower = 0;
    legs.forEach((leg, index) => {
      const foot = shoe(index, leg.neutral, scale), sole = soles[index];
      const side = index === 0 ? -1 : 1;
      leg.footRotation ??= new THREE.Quaternion();
      leg.footRotation.setFromEuler(angular.set(foot.pitch, foot.yaw, 0, 'YXZ'));
      stanceHeading.setFromAxisAngle(vertical, foot.yaw);
      const edge = foot.pitch > 0 ? sole.toe : sole.heel;
      pivot.copy(edge).applyQuaternion(stanceHeading).sub(shoePoint.copy(edge).applyQuaternion(leg.footRotation));
      let bottom = Infinity;
      for (const sample of sole.points) bottom = Math.min(bottom, shoePoint.copy(sample).applyQuaternion(leg.footRotation).y);
      const clearance = (.006 + .014 * moving) / scale;
      leg.target.set(foot.x + pivot.x, box.min.y + clearance + foot.lift - bottom, foot.z + pivot.z);
      leg.pole.set(side * .13, 0, 1);
      tracker.point(leg.upper, target);
      const dx = leg.target.x - target.x, dz = leg.target.z - target.z;
      const reach = leg.upperLength + leg.lowerLength - .014;
      const maxHip = leg.target.y + Math.sqrt(Math.max(.012, reach ** 2 - dx * dx - dz * dz));
      lower = Math.max(lower, target.y - maxHip);
    });
    carrier.position.y -= Math.min(lower, .29);
    for (const leg of legs) {
      tracker.solve(leg);
      tracker.orient(leg.end, rotation.copy(leg.footRotation).multiply(leg.endFit));
    }

    arms.forEach((arm, index) => {
      const side = index === 0 ? -1 : 1;
      const wave = Math.cos(step + index * Math.PI - .65);
      const drive = (.43 + .31 * effort) * moving;
      tracker.point(arm.upper, shoulder);
      arm.target.set(shoulder.x + side * (.45 + .10 * effort),
        shoulder.y - .685 + moving * (.14 + .22 * effort + .13 * wave),
        shoulder.z + .075 + drive * wave);
      arm.pole.set(side * .85, -.36, -.50);
      if (index === 1) {
        arm.target.lerp(target.set(shoulder.x + .35, shoulder.y + .28, shoulder.z + .58), whistle);
        arm.target.lerp(target.set(shoulder.x + .69, shoulder.y + .55, shoulder.z + .31), card);
        arm.target.z += .16 * Math.sin(Math.PI * card);
        arm.pole.lerp(target.set(.87, -.76, .13), Math.max(card, whistle));
      }
      tracker.solve(arm);
      tracker.point(arm.end, wrist);
      tracker.point(arm.lower, elbow);
      axis.copy(wrist).sub(elbow).normalize();
      if (index === 1) axis.lerp(target.set(.57, .81, .07).normalize(), card * .87).normalize();
      target.set(side, 0, 0);
      rotation.setFromUnitVectors(target, axis).multiply(arm.endFit);
      tracker.orient(arm.end, rotation);
      if (index !== 1) return;

      // The source character has oversized closed mitts. Find the high edge
      // of the actual modeled paw and tuck the card's bottom into that edge.
      rotation.setFromEuler(angular.set(-.072, .17, -.13, 'YXZ'));
      cardAxis.copy(vertical).applyQuaternion(rotation);
      arm.end.updateWorldMatrix(true, false);
      handMatrix.copy(fit.matrixWorld).invert().multiply(arm.end.matrixWorld);
      let high = -Infinity;
      for (const sample of paw) {
        target.copy(sample).applyMatrix4(handMatrix);
        const score = target.dot(cardAxis) + .11 * target.z;
        if (score <= high) continue;
        high = score;
        gripPoint.copy(target);
      }
      gripPoint.addScaledVector(cardAxis, .047 / scale);
      gripPoint.z += .020 / scale;
      fit.localToWorld(gripPoint);
      arm.end.worldToLocal(gripPoint);
      cardAnchor.position.copy(gripPoint);
      tracker.orientation(arm.end, inverseBone);
      cardAnchor.quaternion.copy(inverseBone.invert()).multiply(rotation);
    });
  }

  fit.scale.setScalar(scale);
  fit.position.y = -box.min.y * scale;
  actor.group.add(fit);
  return { cardAnchor, update, dispose: () => fit.removeFromParent() };
}
