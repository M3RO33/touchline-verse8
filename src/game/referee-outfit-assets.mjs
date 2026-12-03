import {Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone as cloneRig} from 'three/addons/utils/SkeletonUtils.js';
import {mountBear} from './outfit-bear.mjs';
import {mountMedical} from './outfit-medical.mjs';
import {mountPrison} from './outfit-prison.mjs';
import {mountCuteOne} from './outfit-cute-one.mjs';
import {mountBurgerDog} from './outfit-burger-dog.mjs';

const outfits = new Map([
  ['bear-mascot', {url:'./assets/referee-bear.glb',mount:mountBear}],
  ['medical-scrubs', {url:'./assets/referee-medical.glb',mount:mountMedical}],
  ['orange-prison', {url:'./assets/referee-prison.glb',mount:mountPrison}],
  ['bunny-mascot', {url:'./assets/referee-cute-one.glb',mount:mountCuteOne}],
  ['burger-dog', {url:'./assets/referee-burger-dog.glb',mount:mountBurgerDog}],
]);
const loader = new GLTFLoader();
const loads = new Map();

export const isOutfitAsset = id => outfits.has(id);

export function outfitAssetStatus(id) {
  return outfits.has(id) ? loads.get(id)?.status ?? 'idle' : 'ready';
}

export function loadOutfitAsset(id) {
  const spec = outfits.get(id);
  if (!spec) return Promise.resolve();
  const previous = loads.get(id);
  if (previous?.status === 'loading' || previous?.status === 'ready') return previous.promise;
  const entry = {status:'loading',scene:null,promise:null};
  loads.set(id,entry);
  entry.promise = loader.loadAsync(spec.url).then(({scene}) => {
    entry.scene = scene;
    entry.status = 'ready';
  }).catch(() => { entry.status = 'error'; });
  return entry.promise;
}

function moveCard(card, anchor) {
  if (!card || !anchor) return () => {};
  const parent = card.parent;
  const position = card.position.clone(), rotation = card.quaternion.clone(), scale = card.scale.clone();
  anchor.add(card);
  card.position.set(0,0,0);
  card.quaternion.identity();
  const size = anchor.getWorldScale(new Vector3());
  card.scale.set(scale.x/size.x,scale.y/size.y,scale.z/size.z);
  return () => {
    parent.add(card);
    card.position.copy(position);
    card.quaternion.copy(rotation);
    card.scale.copy(scale);
  };
}

export function useOutfitAsset(actor, id) {
  const {mount} = outfits.get(id);
  let active = true, instance = null, release;
  loadOutfitAsset(id);

  function update(state) {
    if (!active) return;
    if (instance) {
      instance.update(state);
      return;
    }
    const entry = loads.get(id);
    if (entry?.status !== 'ready') return;
    const model = cloneRig(entry.scene);
    const ownedSkeletons = new Set();
    model.traverse(node => {
      if (node.isSkinnedMesh) ownedSkeletons.add(node.skeleton);
      if (node.isMesh) {
        node.castShadow = true;
        node.frustumCulled = false;
      }
    });
    const original = [actor.modelLOD,...actor.refereeGear]
      .map(node => [node,node.visible]);
    // The source clone owns its skin palettes. Geometry and textures stay cached.
    const releaseSource = () => {
      model.removeFromParent();
      ownedSkeletons.forEach(skeleton => skeleton.dispose());
    };
    try {
      instance = mount(actor,model);
      instance.update(state);
      const restoreCard = moveCard(actor.card,instance.cardAnchor);
      for (const [node] of original) node.visible = false;
      model.name = 'referee-costume-' + id;
      actor.group.userData.loadedOutfit = id;
      release = () => {
        restoreCard();
        for (const [node,visible] of original) node.visible = visible;
        delete actor.group.userData.loadedOutfit;
        instance.dispose();
        releaseSource();
      };
    } catch (error) {
      entry.status = 'error';
      instance?.dispose();
      releaseSource();
      instance = null;
      console.warn('Referee outfit could not be fitted',id,error);
    }
  }

  return {
    update,
    dispose() {
      active = false;
      release?.();
      release = null;
      instance = null;
    },
  };
}
