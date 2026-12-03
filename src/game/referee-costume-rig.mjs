import * as THREE from 'three';
import {DEFAULT_OUTFIT, refereeOutfit} from './referee-outfits.mjs';
import {setRefereeKitColors} from './athlete-model.mjs';
import {buildBananaIcon} from './costume-icon-banana.mjs';
import {isOutfitAsset,useOutfitAsset} from './referee-outfit-assets.mjs';

const jerseyTextures = new Map();
const equipped = new WeakMap();
const garmentColor = outfit => outfit.id==='banana'?'#393038':outfit.color;
const kitColors = {
  banana:['#2f2632','#43363e','#69492d'],
};

function drawUniform(ctx,{pattern,trim},width,height) {
  ctx.fillStyle = trim;
  ctx.fillRect(0,0,width,pattern==='solid'?15:11);
  if (pattern==='shoulder') {
    for (const side of [0,width/2]) {
      ctx.beginPath();
      ctx.moveTo(side,0);
      ctx.lineTo(side+width/2,0);
      ctx.lineTo(side+width/2,163);
      ctx.lineTo(side+width/4,81);
      ctx.lineTo(side,163);
      ctx.fill();
    }
  } else if (pattern==='pinstripe') {
    ctx.globalAlpha=.67;
    for(let x=23;x<width;x+=46)ctx.fillRect(x,13,3,height-13);
  } else if (pattern==='chevron') {
    ctx.lineWidth=25;
    ctx.strokeStyle=trim;
    for (const side of [0,width/2]) {
      ctx.beginPath();
      ctx.moveTo(side,100);
      ctx.lineTo(side+width/4,205);
      ctx.lineTo(side+width/2,100);
      ctx.stroke();
    }
  }
}

function jerseyTexture(outfit) {
  if (jerseyTextures.has(outfit.id)) return jerseyTextures.get(outfit.id);
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const base = ctx.createLinearGradient(0, 0, 0, 512);
  base.addColorStop(0, garmentColor(outfit));
  base.addColorStop(1, new THREE.Color(garmentColor(outfit)).multiplyScalar(.76).getStyle());
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 1024, 512);
  if (outfit.pattern) {
    drawUniform(ctx,outfit,canvas.width,canvas.height);
  } else if (outfit.id === 'banana') {
    ctx.fillStyle = outfit.trim; ctx.globalAlpha = .75;
    for (const x of [0,512,1024]) ctx.fillRect(x-15,0,30,512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.channel = 1;
  tex.anisotropy = 8;
  jerseyTextures.set(outfit.id,tex);
  return tex;
}

function costumeParts(){
  const roots=[],materials=new Map(),joints=[];
  const material=(color,metalness=0)=>{
    const key=color+'/'+metalness;
    if(!materials.has(key))materials.set(key,new THREE.MeshStandardMaterial({color,metalness,roughness:metalness?.37:.68}));
    return materials.get(key);
  };
  const attach=(bone,x=0,y=0,z=0)=>{
    const group=new THREE.Group();group.position.set(x,y,z);bone.add(group);roots.push(group);return group;
  };
  function mesh(parent,geometry,mat,x,y,z){
    const part=new THREE.Mesh(geometry,mat);part.position.set(x,y,z);part.castShadow=true;
    parent.add(part);return part;
  }
  function oval(parent,mat,x,y,z,sx,sy,sz){
    const part=mesh(parent,new THREE.SphereGeometry(1,16,12),mat,x,y,z);
    part.scale.set(sx,sy,sz);return part;
  }
  const box=(parent,mat,x,y,z,w,h,d)=>mesh(parent,new THREE.BoxGeometry(w,h,d),mat,x,y,z);
  const cylinder=(parent,mat,x,y,z,r1,r2,h)=>mesh(parent,new THREE.CylinderGeometry(r1,r2,h,24),mat,x,y,z);
  function pipe(parent,mat,points,r){
    const path=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
    return mesh(parent,new THREE.TubeGeometry(path,16,r,7,false),mat,0,0,0);
  }
  return {roots,joints,materials,material,attach,mesh,oval,box,cylinder,pipe};
}

function modelOutfit(ref,id) {
  const parts = costumeParts();
  if (id === 'banana') buildBananaIcon(ref,parts);
  for (const root of parts.roots) root.name ||= 'referee-costume-' + id;
  return parts;
}

export function dressReferee(ref,id) {
  if (ref.team !== 'ref') return;
  const outfit = refereeOutfit(id) ?? refereeOutfit(DEFAULT_OUTFIT);
  const old = equipped.get(ref), shirt = ref.materials[1];
  if (old?.id === outfit.id) return;
  old?.asset?.dispose();
  if (old?.parts) {
    for (const root of old.parts.roots) {
      root.traverse(node => { node.geometry?.dispose(); node.skeleton?.dispose(); });
      root.removeFromParent();
    }
    for (const material of old.parts.materials.values()) material.dispose();
  }
  const baseMap = old ? old.baseMap : shirt.map;
  const baseColor = old ? old.baseColor : shirt.color.clone();
  const external = isOutfitAsset(outfit.id);
  const useBase = outfit.id === DEFAULT_OUTFIT || external;
  for(const badge of ref.uniformBadges??[])badge.visible=outfit.id===DEFAULT_OUTFIT||Boolean(outfit.pattern);
  shirt.map = useBase ? baseMap : baseMap ? jerseyTexture(outfit) : null;
  if (useBase) shirt.color.copy(baseColor);
  else shirt.color.set(baseMap ? '#ffffff' : garmentColor(outfit));
  shirt.needsUpdate = true;
  setRefereeKitColors(ref,kitColors[outfit.id]);
  const asset = external ? useOutfitAsset(ref,outfit.id) : null;
  const parts = useBase || outfit.pattern ? null : modelOutfit(ref,outfit.id);
  ref.group.userData.outfit = outfit.id;
  equipped.set(ref,{id:outfit.id,baseMap,baseColor,parts,asset});
}

export function animateRefereeCostume(ref,pose) {
  const wardrobe = equipped.get(ref);
  wardrobe?.asset?.update(pose);
  const joints = wardrobe?.parts?.joints;
  if (!joints?.length) return;
  const phase = (pose.phases?.[0] ?? .22) * 2*Math.PI;
  const speed = Math.min(1,(pose.speed ?? 0)/4.4);
  const turn = THREE.MathUtils.clamp(pose.turnRate ?? 0,-2,2);
  for (const joint of joints) {
    if (typeof joint.update === 'function') joint.update(pose);
    else if (joint.kind === 'flap') {
      joint.flap.rotation.x = -speed*(.32+.15*Math.sin(phase+joint.sign));
      joint.flap.rotation.z = joint.sign*.08*speed+.04*turn;
    }
  }
}
