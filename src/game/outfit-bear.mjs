import * as THREE from 'three';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const TAU = Math.PI * 2;
const HEIGHT = 1.87;
const CADENCE_RATIO = 1.53;
const MAX_STANCE_TRAVEL = .515;
const fract = value => value - Math.floor(value);
const boneKey = name => name.replace(/^mixamorig:?/i, '');
const angleBetween = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

function swingTravel(progress) {
  // The sole leaves and meets the ground at zero horizontal speed, with
  // almost constant forward speed through the middle of the recovery.
  const ramp = .16;
  const distance = 1 - ramp;
  if (progress > 1 - ramp) return 1 - swingTravel(1 - progress);
  if (progress >= ramp) return (progress - ramp * .5) / distance;
  const u = progress / ramp;
  return ramp * (u ** 3 - .5 * u ** 4) / distance;
}

function limb(upper, lower, end) {
  return {
    upper, lower, end,
    upperAxis: lower.position.clone().normalize(),
    lowerAxis: end.position.clone().normalize(),
    upperLength: lower.position.length(),
    lowerLength: end.position.length(),
    rest: end.position.clone().add(lower.position).add(upper.position),
    target: new THREE.Vector3(),
    hint: new THREE.Vector3(),
    rotation: new THREE.Quaternion()
  };
}

function findBearRig(model) {
  const named = new Map();
  const meshes = [];
  model.traverse(node => {
    if (node.isBone) named.set(boneKey(node.name), node);
    if (node.isSkinnedMesh) meshes.push(node);
  });
  const get = name => named.get(name);
  const hips = get('Hips'), spine = get('Spine'), chest = get('Spine2');
  const neck = get('Neck'), head = get('Head');
  const legNames = ['UpLeg', 'Leg', 'Foot'];
  const armNames = ['Arm', 'ForeArm', 'Hand'];
  const chains = names => ['Right', 'Left'].map(side => names.map(name => get(side + name)));
  const rawLegs = chains(legNames), rawArms = chains(armNames);
  if (!meshes.length || [hips, spine, chest, neck, head, ...rawLegs.flat(), ...rawArms.flat()].some(bone => !bone)) {
    throw new Error('The Teddy source is missing a required body joint');
  }
  const fingers = ['Right', 'Left'].map((side, index) => {
    const sign = index === 0 ? 1 : -1;
    return ['Index', 'Middle', 'Ring', 'Pinky'].flatMap(finger =>
      [1, 2, 3].map((joint, i) => ({
        bone: get(side + 'Hand' + finger + joint),
        // Roll the claws into the plush palm a little as the paw closes.
        bend: -sign * [.12, .19, .12][i]
      })).filter(digit => digit.bone)
    );
  });
  return { hips, spine, chest, neck, head, meshes, fingers,
    shoulders: [get('RightShoulder'), get('LeftShoulder')],
    legs: rawLegs.map(parts => limb(...parts)),
    arms: rawArms.map(parts => limb(...parts))
  };
}

function captureSoles(model, rig, floor) {
  const point = new THREE.Vector3(), modelPoint = new THREE.Vector3();
  const soles = [[], []];
  for (const mesh of rig.meshes) {
    for (let index = 0; index < mesh.geometry.attributes.position.count; index++) {
      mesh.getVertexPosition(index, point);
      mesh.localToWorld(point);
      model.worldToLocal(modelPoint.copy(point));
      if (modelPoint.y > floor + .033) continue;
      const footIndex = modelPoint.x > 0 ? 0 : 1;
      soles[footIndex].push(rig.legs[footIndex].end.worldToLocal(point.clone()));
    }
  }
  if (soles.some(sole => !sole.length)) throw new Error('The Teddy source has no vertices at the soles');
  return soles.map(vertices => {
    // These are in the source ankle frame. Pick actual edges of the boot
    // so heel strike and toe release rotate around the turf contact.
    const heel = vertices.reduce((edge, vertex) => vertex.z > edge.z ? vertex : edge);
    const toe = vertices.reduce((edge, vertex) => vertex.z < edge.z ? vertex : edge);
    return { vertices, heel, toe };
  });
}

function createSolver(model) {
  const modelQ = new THREE.Quaternion(), localQ = new THREE.Quaternion();
  const aimQ = new THREE.Quaternion();
  const upper = new THREE.Vector3(), delta = new THREE.Vector3(), pole = new THREE.Vector3();
  const knee = new THREE.Vector3(), desiredEnd = new THREE.Vector3(), axis = new THREE.Vector3();
  function position(node, out) {
    return model.worldToLocal(node.getWorldPosition(out));
  }
  function orient(bone, q) {
    model.getWorldQuaternion(modelQ);
    bone.parent.getWorldQuaternion(localQ);
    bone.quaternion.copy(localQ.invert().multiply(modelQ).multiply(q));
  }
  function aim(bone, boneAxis, direction) {
    aimQ.setFromUnitVectors(boneAxis, axis.copy(direction).normalize());
    orient(bone, aimQ);
  }
  function solve(chain) {
    position(chain.upper, upper);
    delta.copy(chain.target).sub(upper);
    const raw = delta.length();
    const reach = clamp(raw, Math.abs(chain.upperLength - chain.lowerLength) + .012,
      chain.upperLength + chain.lowerLength - .0035);
    delta.multiplyScalar(raw > 0 ? 1 / raw : 1);
    pole.copy(chain.hint).addScaledVector(delta, -delta.dot(chain.hint)).normalize();
    const along = (chain.upperLength ** 2 - chain.lowerLength ** 2 + reach ** 2) / (2 * reach);
    const bend = Math.sqrt(Math.max(0, chain.upperLength ** 2 - along ** 2));
    knee.copy(delta).multiplyScalar(along).addScaledVector(pole, bend);
    desiredEnd.copy(delta).multiplyScalar(reach);
    aim(chain.upper, chain.upperAxis, knee);
    aim(chain.lower, chain.lowerAxis, desiredEnd.sub(knee));
  }
  return { position, orient, solve };
}

function motionSignals(pose) {
  if (pose.refereeGesture) {
    return { card: clamp(pose.refereeGesture.card ?? 0, 0, 1),
      whistle: clamp(pose.refereeGesture.whistle ?? 0, 0, 1) };
  }
  const raise = -(pose.armRotations?.[1]?.[0] ?? 0);
  const flex = -(pose.elbowAngles?.[1] ?? 0);
  return {
    card: pose.armRotations ? smoothstep(raise, .38, 2.86) : Number(pose.armPose === 'card'),
    whistle: pose.gesture === 'whistle' ? (pose.gestureWeight ?? 1)
      : Math.max(Number(pose.armPose === 'whistle'), smoothstep(raise, .42, 1.42) * smoothstep(flex, .84, 1.28))
  };
}

function nativeStride(pose, scale) {
  const motion = pose.refereeMotion ?? pose;
  const t = pose.time ?? 0, yaw = pose.yaw ?? 0;
  const speed = clamp(motion.speed ?? pose.speed ?? 0, 0, 6.4);
  const period = motion.period ?? pose.period ?? .75;
  const phase = motion.phase ?? pose.phases?.[0];
  const expected = t / period;
  const clock = motion.gaitCycle ?? pose.gaitCycle
    ?? (phase == null ? expected : Math.round(expected - phase) + phase);
  const turn = clamp(motion.turnRate ?? pose.turnRate ?? 0, -3.2, 3.2);
  const acceleration = clamp(motion.acceleration ?? pose.acceleration ?? 0, -8, 8);
  const path = motion.gaitPath ?? pose.gaitPath ?? (time => {
    const dt = time - t, heading = yaw + turn * dt * .5;
    const distance = dt * Math.max(0, speed + .5 * acceleration * dt);
    return [(pose.hip?.[0] ?? 0) + Math.sin(heading) * distance,
      (pose.hip?.[2] ?? 0) + Math.cos(heading) * distance];
  });
  const baseTimeAt = motion.gaitTimeAt ?? pose.gaitTimeAt ?? (cycle => t + (cycle - clock) * period);
  const timeAt = cycle => baseTimeAt(cycle / CADENCE_RATIO);
  const moving = smoothstep(speed, .055, .49);
  const effort = smoothstep(speed, .58, 4.45);
  const center = path(t).slice();
  const hip = pose.hip;
  if (hip && Math.hypot(hip[0] - center[0], hip[2] - center[1]) < .18) {
    center[0] = hip[0];
    center[1] = hip[2];
  }
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  function footstep(cycle, side, restWidth) {
    const start = timeAt(cycle);
    const duration = timeAt(cycle + 1) - start;
    const at = path(start), before = path(start - .035), after = path(start + .035);
    const dx = after[0] - before[0], dz = after[1] - before[1];
    const incomingSpeed = Math.hypot(dx, dz) / .07;
    const stepEffort = smoothstep(incomingSpeed, .55, 4.45);
    const stance = Math.min(lerp(.65, .39, stepEffort),
      MAX_STANCE_TRAVEL / Math.max(.05, incomingSpeed * duration));
    const width = restWidth + lerp(.028, .046, stepEffort);
    let release = start + duration * stance;
    let departed = path(release);
    const distance = Math.hypot(departed[0] - at[0], departed[1] - at[1]);
    if (distance > MAX_STANCE_TRAVEL) {
      // A push-off during acceleration may cross the full reach earlier.
      let low = start, high = release;
      for (let iteration = 0; iteration < 8; iteration++) {
        const mid = (low + high) * .5, point = path(mid);
        if (Math.hypot(point[0] - at[0], point[1] - at[1]) > MAX_STANCE_TRAVEL) high = mid;
        else low = mid;
      }
      release = low;
      departed = path(release);
    }
    const travelX = departed[0] - at[0], travelZ = departed[1] - at[1];
    const heading = incomingSpeed > .07 ? Math.atan2(dx, dz) : yaw;
    const line = Math.hypot(travelX, travelZ) > .025 ? Math.atan2(travelX, travelZ) : heading;
    const contactYaw = heading + angleBetween(heading, line) * .68;
    const centerFraction = lerp(.52, .47, stepEffort);
    return {
      time: start, release,
      x: at[0] + travelX * centerFraction - side * width * scale * Math.cos(contactYaw),
      z: at[1] + travelZ * centerFraction + side * width * scale * Math.sin(contactYaw),
      heading: contactYaw - side * lerp(.095, .057, stepEffort),
      heel: lerp(.15, .11, stepEffort), push: lerp(.19, .32, stepEffort)
    };
  }
  function foot(index, rest) {
    const side = index ? -1 : 1;
    const phase = clock * CADENCE_RATIO + index * .5;
    const cycle = Math.floor(phase) - index * .5;
    const from = footstep(cycle, side, Math.abs(rest.x));
    const next = footstep(cycle + 1, side, Math.abs(rest.x));
    const progress = clamp((t - from.release) / Math.max(.02, next.time - from.release), 0, 1);
    const flying = t > from.release;
    const settle = clamp((t - from.time) / Math.max(.015, from.release - from.time), 0, 1);
    const blend = swingTravel(progress);
    const lateralArc = Math.sin(Math.PI * progress) ** 2 * .019 * (1 - .38 * effort);
    const x = lerp(from.x, next.x, blend) - side * lateralArc * cos - center[0];
    const z = lerp(from.z, next.z, blend) + side * lateralArc * sin - center[1];
    const lift = (Math.sin(Math.PI * progress) ** 2)
      * (1 + .36 * Math.sin(Math.PI * progress * 2))
      * lerp(.065, .125, effort);
    const pitch = flying
      ? -from.push * (1 - smoothstep(progress, 0, .44)) + next.heel * smoothstep(progress, .59, 1)
      : from.heel * (1 - smoothstep(settle, 0, .34)) - from.push * smoothstep(settle, .49, 1);
    return {
      x: lerp(rest.x + side * .023, -(cos * x - sin * z) / scale, moving),
      z: lerp(rest.z + side * .018, -(sin * x + cos * z) / scale, moving),
      yaw: lerp(-side * .07, angleBetween(yaw, from.heading + angleBetween(from.heading, next.heading) * blend), moving),
      lift: lift * moving,
      pitch: pitch * moving
    };
  }
  return { stride: fract(clock * CADENCE_RATIO), moving, effort, turn, acceleration, foot };
}

function lightBearMeshes(meshes) {
  const lit = new Map();
  function litMaterial(source) {
    if (!source.isMeshBasicMaterial) return source;
    if (!lit.has(source)) {
      const color = source.color.clone().multiplyScalar(.69);
      lit.set(source, new THREE.MeshStandardMaterial({
        name: source.name + ' - pitch lighting',
        map: source.map,
        color,
        vertexColors: source.vertexColors,
        side: source.side,
        roughness: .92,
        metalness: 0
      }));
    }
    return lit.get(source);
  }
  for (const mesh of meshes) {
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(litMaterial) : litMaterial(mesh.material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
  }
  return lit;
}

export function mountBear(actor, model) {
  const neutralBox = new THREE.Box3().setFromObject(model, true);
  const rig = findBearRig(model);
  const scale = HEIGHT / (neutralBox.max.y - neutralBox.min.y);
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('The Teddy source has invalid bounds');
  const soles = captureSoles(model, rig, neutralBox.min.y);
  const solver = createSolver(model);
  const fit = new THREE.Group();
  fit.name = 'referee-bear';
  // The VRM faces -Z. The rest skeleton, weights, texture, and size ratios stay intact.
  fit.rotation.y = Math.PI;
  fit.position.y = -neutralBox.min.y * scale;
  fit.scale.setScalar(scale);
  fit.add(model);
  actor.group.add(fit);
  const lit = lightBearMeshes(rig.meshes);
  for (const leg of rig.legs) solver.position(leg.end, leg.rest);

  const cardAnchor = new THREE.Object3D();
  cardAnchor.name = 'teddy-left-paw-card';
  const cardGrip = new THREE.Vector3(-.220, .012, -.042);
  rig.arms[1].end.add(cardAnchor);

  const baseHips = rig.hips.position.clone();
  const baseHipsY = baseHips.y;
  const toeAxis = new THREE.Euler(0, 0, 0, 'YXZ');
  const up = new THREE.Vector3(0, 1, 0);
  const soleHeading = new THREE.Quaternion();
  const solePivot = new THREE.Vector3();
  const wristAxis = new THREE.Vector3();
  const wristTurn = new THREE.Euler();
  const shoulder = new THREE.Vector3();
  const elbow = new THREE.Vector3();
  const wrist = new THREE.Vector3();
  const posePoint = new THREE.Vector3();
  const solePoint = new THREE.Vector3();
  const wristAim = new THREE.Quaternion();
  const anchorAim = new THREE.Quaternion().setFromEuler(new THREE.Euler(.09, -.23, -.07));

  function update(pose) {
    if (!pose) return;
    const t = pose.time ?? 0;
    const gait = nativeStride(pose, scale);
    const { stride, moving, effort, turn, acceleration } = gait;
    const beat = stride * TAU;
    const supportWeight = Math.cos(beat - .91);
    const twist = Math.sin(beat - .40);
    const compression = Math.exp(3.2 * (Math.cos(beat * 2 - .59) - 1));
    const rebound = Math.exp(2.2 * (Math.cos(beat * 2 - 2.62) - 1));
    const breath = Math.sin(t * 1.84);
    const brace = smoothstep(-acceleration, .55, 4.1) * moving;
    const { card, whistle } = motionSignals(pose);

    rig.hips.position.copy(baseHips);
    rig.hips.position.x += moving * supportWeight * lerp(.023, .041, effort) + breath * .005 + card * .016;
    rig.hips.position.y += moving * (-lerp(.015, .062, effort) - .022 * compression + .020 * rebound);
    rig.hips.position.z += -.024 * effort + .045 * brace;
    rig.hips.rotation.set(-.034 * effort, moving * .102 * twist,
      -moving * .069 * supportWeight + turn * .018 + card * .028);
    rig.spine.rotation.set(-.032 - .119 * effort - .028 * moving * compression + .052 * brace,
      -.142 * twist * moving + turn * .028, -.047 * Math.cos(beat - 1.28) * moving);
    rig.chest.rotation.set(breath * .018 - .022 * effort + .019 * rebound * moving,
      -.048 * Math.sin(beat - .83) * moving + whistle * .07, .019 * supportWeight * moving);
    rig.neck.rotation.set(.098 * effort, 0, .034 * supportWeight * moving);
    rig.head.rotation.set(.049 * effort - (pose.headPitch ?? 0) * .56 + whistle * .08,
      clamp(pose.headYaw ?? 0, -.75, .75) * .70 - turn * .06, .025 * supportWeight * moving);

    let pelvisDrop = 0;
    for (let index = 0; index < 2; index++) {
      const leg = rig.legs[index];
      const side = index === 0 ? 1 : -1;
      const foot = gait.foot(index, leg.rest);
      const sole = soles[index];
      toeAxis.set(foot.pitch, foot.yaw, 0);
      leg.rotation.setFromEuler(toeAxis);
      soleHeading.setFromAxisAngle(up, foot.yaw);
      const edge = foot.pitch > 0 ? sole.heel : sole.toe;
      solePivot.copy(edge).applyQuaternion(soleHeading)
        .sub(solePoint.copy(edge).applyQuaternion(leg.rotation));
      let soleY = Infinity;
      for (const vertex of sole.vertices) {
        soleY = Math.min(soleY, solePoint.copy(vertex).applyQuaternion(leg.rotation).y);
      }
      leg.target.set(foot.x + solePivot.x, neutralBox.min.y - soleY + foot.lift + .0035,
        foot.z + solePivot.z);
      leg.hint.set(side * (.18 + .10 * brace), 0, -1);
      solver.position(leg.upper, shoulder);
      const dx = leg.target.x - shoulder.x, dz = leg.target.z - shoulder.z;
      const reach = leg.upperLength + leg.lowerLength - .005;
      const limit = leg.target.y + Math.sqrt(Math.max(.004, reach ** 2 - dx ** 2 - dz ** 2));
      pelvisDrop = Math.max(pelvisDrop, shoulder.y - limit);
    }
    rig.hips.position.y = Math.max(baseHipsY - .132, rig.hips.position.y - pelvisDrop);
    for (const leg of rig.legs) {
      solver.solve(leg);
      solver.orient(leg.end, leg.rotation);
    }

    for (let index = 0; index < 2; index++) {
      const arm = rig.arms[index];
      const side = index === 0 ? 1 : -1;
      const armBeat = (stride + index * .5) * TAU;
      const swing = Math.cos(armBeat - .45) * moving;
      const follow = Math.sin(armBeat - .75) * moving;
      const bend = (1 - swing) * .5 * moving;
      const signal = index === 1 ? Math.max(card, whistle) : 0;
      const shoulderJoint = rig.shoulders[index];
      if (shoulderJoint) shoulderJoint.rotation.set(0, .048 * swing * (1 - signal),
        side * (-.038 + .048 * bend + .087 * signal));
      solver.position(arm.upper, shoulder);
      arm.target.set(shoulder.x + side * (.162 + .050 * effort + .018 * Math.abs(follow)),
        shoulder.y - .424 + bend * lerp(.015, .119, effort) + brace * .039,
        shoulder.z - .046 + lerp(.061, .207, effort) * swing - brace * .070);
      arm.hint.set(side * (.68 + .12 * bend), -.51 - .09 * follow, .32 + .38 * bend);
      if (index === 1) {
        solver.position(rig.head, posePoint);
        arm.target.lerp(posePoint.add(wrist.set(-.125, .039, -.278)), whistle * (1 - card));
        arm.target.lerp(wrist.set(shoulder.x - .132, shoulder.y + .459, shoulder.z - .120), card);
        // Move in front of the costume before extending the oversized paw overhead.
        arm.target.z -= .110 * Math.sin(card * Math.PI);
        arm.hint.lerp(wrist.set(-.68, -.76, -.20), Math.max(card, whistle * .72));
      }
      solver.solve(arm);
      solver.position(arm.lower, elbow);
      solver.position(arm.end, wrist);
      wristTurn.set(.11 * follow * (1 - signal), side * (.19 + .11 * follow) * (1 - signal), .06 * side);
      wristAxis.copy(wrist).sub(elbow).normalize().applyEuler(wristTurn);
      if (index === 1) {
        wristAxis.lerp(posePoint.set(.45, .67, .38).normalize(), whistle * (1 - card) * .60);
        wristAxis.lerp(posePoint.set(-.13, .93, -.28).normalize(), card * .75);
      }
      wristAim.setFromUnitVectors(posePoint.set(side, 0, 0), wristAxis.normalize());
      solver.orient(arm.end, wristAim);
      const grip = Math.max(.10 + effort * .18 + bend * .11, index === 1 ? card * .72 + whistle * .57 : 0);
      for (const digit of rig.fingers[index]) digit.bone.rotation.z = digit.bend * grip;
    }
    cardAnchor.position.copy(cardGrip);
    // Place the face of the card in front of the long source claws at full extension.
    solver.position(cardAnchor, posePoint);
    posePoint.x -= .012 * card;
    posePoint.y += .014 * card;
    posePoint.z -= .062 * card;
    cardAnchor.position.copy(cardAnchor.parent.worldToLocal(model.localToWorld(posePoint)));
    solver.orient(cardAnchor, anchorAim);
  }

  update({ time: 0 });
  return {
    cardAnchor,
    update,
    dispose() {
      fit.removeFromParent();
      for (const material of lit.values()) material.dispose();
    }
  };
}
