import {Euler, Group, Matrix4, Quaternion, Vector3} from 'three';
import {clamp, ease, lerp} from './motion.mjs';

const down = new Vector3(0, -1, 0);
const rollAxis = new Vector3(0, 1, 0);

export function mountPrison(actor, model) {
  const rig = model.getObjectByName('RefereePrisonRig');
  const joint = name => rig?.getObjectByName('prison-' + name);
  const chest = joint('chest');
  const head = joint('head');
  const binding = [
    ['pelvis', actor.body], ['spine', actor.spine], ['chest', actor.chest],
    ['neck', actor.neck], ['head', actor.headPivot],
    ['thighL', actor.legs[0]], ['shinL', actor.knees[0]], ['bootL', actor.feet[0]],
    ['upperL', actor.arms[0]], ['foreL', actor.elbows[0]], ['wristL', actor.wrists[0]],
    ['thighR', actor.legs[1]], ['shinR', actor.knees[1]], ['bootR', actor.feet[1]],
    ['upperR', actor.arms[1]], ['foreR', actor.elbows[1]], ['wristR', actor.wrists[1]],
  ].map(([name, original]) => [joint(name), original]);
  const arms = ['L', 'R'].map((side, i) => {
    const wrist = joint('wrist' + side);
    const inverse = wrist?.quaternion.clone().invert();
    const fingers = Array.from({length: 5}, (_, i) => {
      const bone = joint('finger' + side + i);
      return {bone, offset: bone && wrist && bone.position.clone().sub(wrist.position).applyQuaternion(inverse)};
    });
    const palmSide = i === 0 ? 1 : -1;
    const wristBasis = new Quaternion().setFromAxisAngle(rollAxis, palmSide * Math.PI / 2);
    return {upper: joint('upper' + side), elbow: joint('bend' + side), fore: joint('fore' + side),
      foreTwist: joint('foreTwist' + side), wrist, fingers, palmSide, wristBasis,
      inverseWristBasis: wristBasis.clone().invert()};
  });
  if (binding.some(([bone, original]) => !bone || !original)
    || arms.some(({elbow, foreTwist, fingers}) => !elbow || !foreTwist || fingers.some(({bone}) => !bone))) {
    throw new Error('Prison referee is missing a required retarget joint.');
  }

  const cardAnchor = new Group();
  cardAnchor.name = 'prison-card-grip';
  cardAnchor.position.set(-.044, -.157, .045);
  cardAnchor.rotation.set(-.06, -Math.PI / 2, .02);
  arms[1].wrist.add(cardAnchor);
  actor.group.add(model);
  const inverse = new Matrix4();
  const transform = new Matrix4();
  const handOffset = new Vector3();
  const foreDirection = new Vector3();
  const chestForward = new Vector3();
  const palm = new Vector3();
  const whistleTarget = new Vector3();
  const upperDirection = new Vector3();
  const elbowPole = new Vector3();
  const bend = new Quaternion();
  const inverseFrame = new Quaternion();
  const roll = new Quaternion();
  const wristDelta = new Quaternion();
  const fingerPose = new Euler();

  function fitWhistle(upper, fore, wrist, weight) {
    // Bring the fingers in front of the lips while keeping the elbow low and
    // both arm segments at their existing lengths.
    const upperLength = upper.position.distanceTo(fore.position);
    const lowerLength = fore.position.distanceTo(wrist.position);
    whistleTarget.set(.052, -.060, .195).applyQuaternion(head.quaternion).add(head.position);
    upperDirection.copy(wrist.position).lerp(whistleTarget, weight).sub(upper.position);
    const reach = clamp(upperDirection.length(), .235, upperLength + lowerLength - .002);
    upperDirection.normalize();
    elbowPole.copy(fore.position).sub(upper.position).normalize();
    palm.set(.63, -.84, .16).applyQuaternion(chest.quaternion);
    elbowPole.lerp(palm, weight).addScaledVector(upperDirection, -elbowPole.dot(upperDirection)).normalize();
    const along = (upperLength * upperLength - lowerLength * lowerLength + reach * reach) / (2 * reach);
    const dip = Math.sqrt(Math.max(0, upperLength * upperLength - along * along));
    wrist.position.copy(upper.position).addScaledVector(upperDirection, reach);
    fore.position.copy(upper.position).addScaledVector(upperDirection, along).addScaledVector(elbowPole, dip);
    upperDirection.copy(fore.position).sub(upper.position).normalize();
    inverseFrame.copy(upper.quaternion).invert();
    bend.setFromUnitVectors(down, upperDirection.applyQuaternion(inverseFrame));
    upper.quaternion.multiply(bend);
  }

  return {
    cardAnchor,
    update(pose = {}) {
      // Start with the actor's joint positions. The sleeve and hands then use the
      // costume's palm axes, with the original A-pose handled by its inverse binds.
      actor.group.updateWorldMatrix(true, true);
      inverse.copy(rig.matrixWorld).invert();
      for (const [bone, original] of binding) {
        transform.multiplyMatrices(inverse, original.matrixWorld);
        transform.decompose(bone.position, bone.quaternion, bone.scale);
      }
      chestForward.set(0, 0, 1).applyQuaternion(chest.quaternion);
      const run = ease(.45, 4.1, pose.refereeMotion?.speed ?? pose.speed ?? 0);
      const card = clamp(pose.refereeGesture?.card ?? (pose.armPose === 'card' ? 1 : 0));
      const whistle = clamp(pose.refereeGesture?.whistle ?? (pose.gesture === 'whistle' ? pose.gestureWeight ?? 1 : 0));
      arms.forEach(({upper, elbow, fore, foreTwist, wrist, fingers, palmSide, wristBasis, inverseWristBasis}, side) => {
        const cardWeight = side === 1 ? card : 0;
        const whistleWeight = side === 1 ? whistle * (1 - cardWeight) : 0;
        if (whistleWeight > 0) fitWhistle(upper, fore, wrist, whistleWeight);
        // Solve the elbow from the actual limb directions. Remove axial twist
        // from its hinge so the upper sleeve does not turn with the wrist.
        foreDirection.copy(wrist.position).sub(fore.position).normalize();
        inverseFrame.copy(upper.quaternion).invert();
        palm.copy(foreDirection).applyQuaternion(inverseFrame);
        bend.setFromUnitVectors(down, palm);
        fore.quaternion.copy(upper.quaternion).multiply(bend);
        elbow.position.copy(fore.position);
        elbow.quaternion.copy(upper.quaternion).slerp(fore.quaternion, .5);

        // The source palms face +/-X in their own frames. Use the ribcage to
        // aim them inward through the stride and open deliberately for a card.
        const forward = ease(-.45, .65, foreDirection.dot(chestForward));
        const runningSwing = run * forward;
        const lateral = lerp(palmSide * (.99 - .12 * runningSwing), -.66, whistleWeight);
        const vertical = lerp(-.29 * runningSwing, .22, whistleWeight);
        const depth = lerp(.05 - .22 * runningSwing, .38, whistleWeight);
        palm.set(lerp(lateral, -.15, cardWeight), lerp(vertical, .12, cardWeight), lerp(depth, 1, cardWeight));
        inverseFrame.copy(fore.quaternion).invert();
        palm.applyQuaternion(chest.quaternion).applyQuaternion(inverseFrame);
        const reach = ease(.08, .32, Math.hypot(palm.x, palm.z));
        const angle = clamp(Math.atan2(-palmSide * palm.z, palmSide * palm.x), -1.53, 1.53) * reach;
        foreTwist.position.copy(fore.position);
        foreTwist.quaternion.copy(fore.quaternion).multiply(roll.setFromAxisAngle(rollAxis, angle * .80));
        wristDelta.copy(inverseWristBasis).multiply(actor.wrists[side].quaternion).multiply(wristBasis);
        wrist.quaternion.copy(fore.quaternion).multiply(roll.setFromAxisAngle(rollAxis, angle)).multiply(wristDelta);
        wrist.scale.multiplyScalar(.90);
        const grip = pose.handGrip?.[side] ?? pose.grip ?? .20;
        fingers.forEach(({bone, offset}, i) => {
          const thumb = i === 4;
          const curl = lerp(.08 + grip * (thumb ? .31 : .82), thumb ? .39 : i === 0 ? .48 : .62, cardWeight);
          bone.position.copy(wrist.position).add(handOffset.copy(offset).multiply(wrist.scale).applyQuaternion(wrist.quaternion));
          bend.setFromEuler(fingerPose.set(thumb ? curl * .75 : 0, 0, palmSide * curl));
          bone.quaternion.copy(wrist.quaternion).multiply(bend);
          bone.scale.copy(wrist.scale);
        });
      });
    },
    dispose() {
      model.removeFromParent();
    },
  };
}
