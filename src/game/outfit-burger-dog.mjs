import {Box3, Euler, Group, MeshStandardMaterial, Quaternion, Vector3, MathUtils} from 'three';

const {clamp,lerp,smoothstep} = MathUtils;
const TAU = Math.PI*2;
const CYCLES = 1.70;
const fract = x => x-Math.floor(x);

function chain(get,side,names) {
  const [upper,lower,end]=names.map(name=>get(side+name));
  if (!upper || !lower || !end) throw new Error('Incomplete Dogo Burger limb');
  return {
    upper,lower,end,
    upperAxis:lower.position.clone().normalize(),
    lowerAxis:end.position.clone().normalize(),
    upperLength:lower.position.length(),
    lowerLength:end.position.length(),
    rest:new Vector3(), target:new Vector3(), pole:new Vector3(),
  };
}

function limbSolver(model) {
  const modelQ=new Quaternion(), parentQ=new Quaternion(), q=new Quaternion();
  const joint=new Vector3(), direction=new Vector3(), pole=new Vector3(), bend=new Vector3(), end=new Vector3();
  const unit=new Vector3();
  const position=(bone,out)=>model.worldToLocal(bone.getWorldPosition(out));
  function orient(node,rotation) {
    model.getWorldQuaternion(modelQ);
    node.parent.getWorldQuaternion(parentQ);
    node.quaternion.copy(parentQ.invert().multiply(modelQ).multiply(rotation));
  }
  function solve(limb) {
    position(limb.upper,joint);
    direction.copy(limb.target).sub(joint);
    const reach=clamp(direction.length(),Math.abs(limb.upperLength-limb.lowerLength)+.004,limb.upperLength+limb.lowerLength-.004);
    direction.normalize();
    pole.copy(limb.pole).addScaledVector(direction,-direction.dot(limb.pole)).normalize();
    const distance=(limb.upperLength**2-limb.lowerLength**2+reach**2)/(2*reach);
    bend.copy(direction).multiplyScalar(distance)
      .addScaledVector(pole,Math.sqrt(Math.max(0,limb.upperLength**2-distance**2)));
    end.copy(direction).multiplyScalar(reach).sub(bend);
    orient(limb.upper,q.setFromUnitVectors(limb.upperAxis,unit.copy(bend).normalize()));
    orient(limb.lower,q.setFromUnitVectors(limb.lowerAxis,unit.copy(end).normalize()));
  }
  return {position,orient,solve};
}

function footTravel(pose,phase,cycle,offset,stance,nativePeriod,scale) {
  const progress=clamp((phase-stance)/(1-stance),0,1);
  const swing=smoothstep(progress,0,1);
  const timeAt=pose.gaitTimeAt;
  const path=pose.gaitPath;
  if (path && timeAt) {
    const start=(Math.floor(cycle+offset)-offset)/CYCLES;
    const release=path(timeAt(start+stance/CYCLES)), landing=path(timeAt(start));
    const next=path(timeAt(start+1/CYCLES)), nextRelease=path(timeAt(start+(1+stance)/CYCLES));
    const [x,z]=path(pose.time);
    const dx=lerp((release[0]+landing[0])*.5,(next[0]+nextRelease[0])*.5,swing)-x;
    const dz=lerp((release[1]+landing[1])*.5,(next[1]+nextRelease[1])*.5,swing)-z;
    const c=Math.cos(pose.yaw??0),s=Math.sin(pose.yaw??0);
    return [(-c*dx+s*dz)/scale,(-s*dx-c*dz)/scale];
  }
  const span=Math.min(.14,(pose.speed??0)*nativePeriod*stance/(2*scale));
  return [0,span*(phase<stance?lerp(-1,1,phase/stance):lerp(1,-1,swing))];
}

export function mountBurgerDog(actor,model) {
  const bones=new Map(),meshes=[];
  model.traverse(node=>{
    if (node.isBone) bones.set(node.name,node);
    if (node.isSkinnedMesh) meshes.push(node);
  });
  const get=name=>bones.get(name);
  const hips=get('Hips'),spine=get('Spine'),chest=get('Spine2'),head=get('Head');
  if(!hips||!spine||!chest||!head||!meshes.length)throw new Error('Dogo Burger has no humanoid skin');
  const sides=['Right','Left'];
  const legs=sides.map(side=>chain(get,side,['UpLeg','Leg','Foot']));
  const arms=sides.map(side=>chain(get,side,['Arm','ForeArm','Hand']));
  const sourceBox=new Box3().setFromObject(model,true);
  const scale=1.70/(sourceBox.max.y-sourceBox.min.y), floor=sourceBox.min.y;
  const fit=new Group();
  fit.name='dogo-burger-rig';
  fit.rotation.y=Math.PI;
  fit.position.y=-scale*floor;
  fit.scale.setScalar(scale);
  const {position,orient,solve}=limbSolver(model);
  const point=new Vector3(),temp=new Vector3(),rotated=new Vector3();
  const soles=legs.map(leg=>{
    const sole=[];
    for(const mesh of meshes){
      for(let i=0;i<mesh.geometry.getAttribute('position').count;i++){
        mesh.localToWorld(mesh.getVertexPosition(i,point));
        model.worldToLocal(temp.copy(point));
        if(temp.y>floor+.026||Math.sign(temp.x)!==Math.sign(leg.upper.position.x))continue;
        sole.push(leg.end.worldToLocal(point.clone()));
      }
    }
    if(!sole.length)throw new Error('Dogo Burger has no foot contact vertices');
    position(leg.end,leg.rest);
    return sole;
  });
  const materials=new Map();
  for (const mesh of meshes) {
    const lit=original=>{
      if(!materials.has(original)){
        const material=new MeshStandardMaterial({
          map:original.map,color:original.color.clone().multiplyScalar(.81),
          roughness:.92,side:original.side,transparent:original.transparent,alphaTest:original.alphaTest,
        });
        materials.set(original,material);
      }
      return materials.get(original);
    };
    mesh.material=Array.isArray(mesh.material)?mesh.material.map(lit):lit(mesh.material);
    mesh.receiveShadow=false;
  }
  const hipRest=hips.position.clone(),footAngle=new Euler(),wristAngle=new Euler();
  const feetQ=legs.map(()=>new Quaternion());
  const handQ=new Quaternion(),anchorQ=new Quaternion().setFromEuler(new Euler(-.07,-.15,.08));
  const cardAnchor=new Group();
  cardAnchor.name='burger-dog-left-paw';
  // The mitten extends well past its wrist joint. Rest the card at the pad's
  // outer edge, where it remains readable as the paw comes up.
  cardAnchor.position.set(-.181,.021,-.093);
  arms[1].end.add(cardAnchor);
  fit.add(model);
  actor.group.add(fit);

  function update(pose) {
    if(!pose)return;
    const speed=pose.refereeMotion?.speed??pose.speed??0;
    const period=(pose.refereeMotion?.period??pose.period??.65)/CYCLES;
    const cycle=CYCLES*(pose.refereeMotion?.gaitCycle??pose.gaitCycle??(pose.time??0)/(period*CYCLES));
    const moving=smoothstep(speed,.04,.95),effort=smoothstep(speed,.5,4.25);
    const step=Math.sin(cycle*TAU);
    const load=Math.cos(cycle*TAU*2-.32);
    const turn=clamp(pose.turnRate??0,-1.5,1.5);
    const card=pose.refereeGesture?.card??Number(pose.armPose==='card');
    const whistle=pose.refereeGesture?.whistle??(pose.gesture==='whistle'?(pose.gestureWeight??1):0);
    const stance=lerp(.61,.29,effort);
    const limbTime={gaitTimeAt:pose.gaitTimeAt,gaitPath:pose.gaitPath,time:pose.time,yaw:pose.yaw,speed};

    hips.position.copy(hipRest);
    hips.position.x+=.015*step*moving;
    hips.position.y+=(-.009-.008*load)*moving;
    hips.rotation.set(-.055*effort,.047*step*moving,.045*step*moving+turn*.025);
    spine.rotation.set(-.038*effort,-.052*step*moving,-.03*step*moving);
    chest.rotation.set(.032*effort,.029*step*moving,.018*Math.sin((pose.time??0)*2));
    head.rotation.set(.06*effort-(pose.headPitch??0)*.25+whistle*.04,
      clamp((pose.headYaw??0)*.39-whistle*.15,-.34,.34),-.035*step*moving);

    let drop=0;
    for(const [i,leg] of legs.entries()){
      const phase=fract(cycle+i*.5), side=i===0?1:-1;
      const [x,z]=footTravel(limbTime,phase,cycle,i*.5,stance,period,scale);
      const swing=clamp((phase-stance)/(1-stance),0,1);
      const lift=Math.sin(Math.PI*swing)**2*moving*lerp(.048,.091,effort);
      const loadTime=clamp(phase/stance,0,1);
      const pitch=phase<stance
        ? .13*(1-smoothstep(loadTime,0,.27))-.23*smoothstep(loadTime,.68,1)
        : lerp(-.23,.13,smoothstep(swing,.07,.88));
      const q=feetQ[i].setFromEuler(footAngle.set(pitch*moving,.036*side,.014*side*moving));
      let soleY=Infinity;
      for(const vertex of soles[i])soleY=Math.min(soleY,rotated.copy(vertex).applyQuaternion(q).y);
      leg.target.set(leg.rest.x+clamp(x,-.115,.115)*moving,floor-soleY+lift+.003,leg.rest.z+clamp(z,-.215,.215)*moving);
      leg.pole.set(side*.11,0,-1);
      position(leg.upper,point);
      const horizontal=(point.x-leg.target.x)**2+(point.z-leg.target.z)**2;
      const reach=leg.upperLength+leg.lowerLength-.006;
      drop=Math.max(drop,point.y-leg.target.y-Math.sqrt(Math.max(.009,reach**2-horizontal)));
    }
    hips.position.y-=Math.min(.055,drop);
    for(const [i,leg] of legs.entries()){
      solve(leg);
      orient(leg.end,feetQ[i]);
    }

    for(const [i,arm] of arms.entries()){
      const side=i===0?1:-1, swing=Math.cos((cycle+i*.5+.04)*TAU)*moving;
      position(arm.upper,point);
      arm.target.set(point.x+side*(.055+.020*effort),point.y-.107+.025*swing,point.z-.041+.066*swing*effort);
      arm.pole.set(side*.82,-.23,.49);
      if(i===1){
        arm.target.lerp(temp.set(point.x-.105,point.y+.09,point.z-.045),whistle*(1-card));
        arm.target.lerp(temp.set(point.x-.078,point.y+.150,point.z-.027),card);
        arm.pole.lerp(temp.set(-.63,-.44,.64),Math.max(card,whistle));
      }
      solve(arm);
      handQ.setFromEuler(wristAngle.set(.07+swing*.08,-side*(.12+.06*effort),-side*lerp(.96,-.83,i===1?Math.max(card,whistle*.65):0)));
      orient(arm.end,handQ);
    }
    orient(cardAnchor,anchorQ);
  }

  update({time:0});
  return {cardAnchor,update,dispose(){
    fit.removeFromParent();
    for(const material of materials.values())material.dispose();
  }};
}
