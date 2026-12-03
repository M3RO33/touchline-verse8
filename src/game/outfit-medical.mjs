import * as THREE from 'three';

const MEDICAL_LODS = [['MedicalNear', 0], ['MedicalFar', 16]];

export function mountMedical(actor, model) {
  const rig = actor.skin.skeleton;
  const wardrobe = new THREE.LOD();
  wardrobe.name = 'referee-medical';
  const skeletons = new Map();

  function useActorBones(source) {
    let skeleton = skeletons.get(source);
    if (skeleton) return skeleton;
    // Conversion fits the official FBX skin to the game's neutral anchor
    // positions. Sharing the live control bones also follows contact and IK.
    const indices = source.bones.map(bone => {
      const named = /^joint_(\d+)$/.exec(bone.name);
      const index = named ? Number(named[1]) : -1;
      if (!rig.bones[index]) throw new Error('Unknown medical bind joint ' + bone.name);
      return index;
    });
    skeleton = new THREE.Skeleton(
      indices.map(index => rig.bones[index]),
      indices.map(index => rig.boneInverses[index].clone()),
    );
    skeletons.set(source, skeleton);
    return skeleton;
  }

  for (const [name, distance] of MEDICAL_LODS) {
    const level = model.getObjectByName(name);
    if (!level) throw new Error('Medical model missing ' + name);
    const visible = new THREE.Group();
    visible.name = name;
    level.traverse(source => {
      if (!source.isSkinnedMesh) return;
      const mesh = new THREE.SkinnedMesh(source.geometry, source.material);
      mesh.name = source.name;
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      mesh.bind(useActorBones(source.skeleton), actor.skin.bindMatrix);
      visible.add(mesh);
    });
    if (!visible.children.length) throw new Error('No fitted medical meshes in ' + name);
    wardrobe.addLevel(visible, distance, .12);
  }
  actor.group.add(wardrobe);
  const cardAnchor = new THREE.Object3D();
  cardAnchor.name = 'medical-card-grip';
  cardAnchor.position.set(-.008, -.122, .009);
  cardAnchor.rotation.set(-.32, .18, -.12);
  actor.wrists[1].add(cardAnchor);

  return {
    cardAnchor,
    // The game writes each pose directly to the shared actor control bones.
    update() {},
    dispose() {
      wardrobe.removeFromParent();
      cardAnchor.removeFromParent();
      for (const skeleton of skeletons.values()) skeleton.dispose();
    },
  };
}
