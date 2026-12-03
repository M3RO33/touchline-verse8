import * as THREE from 'three';
import {ATHLETE_DATA} from './athlete-data.mjs';

const TAU=2*Math.PI;
const smooth=THREE.MathUtils.smoothstep;
const showcaseProps=new WeakMap();

function clothMaterial(parts){
  const material=parts.material('#f3fff5', .03);
  material.vertexColors=true;
  material.side=THREE.DoubleSide;
  material.roughness=.81;
  return material;
}

// The sculpted wrap replaces the shirt model's shorts. Omit only those
// triangles, leaving socks, skin and shoes in their original draw groups.
function hideShortsWhileDressed(p,attachment){
  const restore=[];
  for(const [mesh,lod] of [[p.skin,'near'],[p.farSkin,'far']]){
    const geometry=mesh.geometry,original=geometry.groups;
    const index=geometry.getIndex().array,kinds=ATHLETE_DATA[lod].kind;
    const groups=[];
    for(const group of original){
      if(group.materialIndex!==3){groups.push(group);continue;}
      const end=group.start+group.count;
      let run=group.start;
      for(let i=group.start;i<end;i+=3){
        if(kinds[index[i]]!==3||kinds[index[i+1]]!==3||kinds[index[i+2]]!==3)continue;
        if(i>run)groups.push({start:run,count:i-run,materialIndex:group.materialIndex});
        run=i+3;
      }
      if(end>run)groups.push({start:run,count:end-run,materialIndex:group.materialIndex});
    }
    geometry.groups=groups;
    restore.push(()=>{geometry.groups=original;});
  }
  attachment.addEventListener('removed',()=>restore.forEach(reset=>reset()));
}

function makeRobe(p,parts){
  const attachment=parts.attach(p.group);
  hideShortsWhileDressed(p,attachment);
  const source=p.skin.skeleton;
  const bones=[p.body,p.spine,p.chest,p.legs[0],p.knees[0],p.legs[1],p.knees[1]];
  const inverseBinds=bones.map(bone=>source.boneInverses[source.bones.indexOf(bone)].clone());
  const skeleton=new THREE.Skeleton(bones,inverseBinds);
  const position=[],skinIndex=[],skinWeight=[],colors=[],triangles=[];
  const dark=new THREE.Color('#244f42'),copper=new THREE.Color('#68a97b'),pale=new THREE.Color('#acc48c');
  const tint=new THREE.Color();

  function panel(columns,rows,sample){
    const start=position.length/3;
    for(let j=0;j<=rows;j++)for(let i=0;i<=columns;i++){
      const [x,y,z,weights,shade,hem]=sample(i/columns,j/rows);
      position.push(x,y,z);
      for(let k=0;k<4;k++){
        skinIndex.push(weights[k]?.[0]??0);
        skinWeight.push(weights[k]?.[1]??0);
      }
      const grain=.032*Math.sin(131*x+73*y)*Math.sin(104*z-58*y);
      tint.copy(dark).lerp(copper,THREE.MathUtils.clamp(shade+grain,0,1)).lerp(pale,hem);
      colors.push(tint.r,tint.g,tint.b);
    }
    for(let j=0;j<rows;j++)for(let i=0;i<columns;i++){
      const a=start+j*(columns+1)+i,b=a+columns+1;
      triangles.push(a,b,a+1,b,b+1,a+1);
    }
  }
  function torsoWeights(y){
    const middle=smooth(y,1.025,1.235),upper=smooth(y,1.19,1.465);
    return [[0,1-middle],[1,middle*(1-upper)],[2,middle*upper]];
  }
  function ovalDepth(x,radius,depth){
    return depth*Math.sqrt(Math.max(.03,1-(x/radius)**2));
  }

  // The neckline dips at each shoulder; the wrap picks up the mantle's diagonal.
  panel(48,26,(u,v)=>{
    const angle=u*TAU,side=Math.sin(angle),forward=Math.cos(angle);
    const shoulder=Math.abs(side),neckline=1.528-.15*shoulder**5;
    const y=.982+(neckline-.982)*v;
    const shoulderWidth=.179+.037*Math.sin(v*Math.PI/1.76)-.028*smooth(y,1.36,1.54);
    const circumference=.169+.020*Math.sin(v*Math.PI)-.063*smooth(y,1.374,1.535);
    const twist=angle+v*2.8+.09*Math.sin(angle*2);
    const waves=(Math.sin(8*twist)+.50*Math.sin(13*angle-v*9))*.0103;
    const folded=waves*(1-.56*smooth(v,.75,1));
    const x=side*(shoulderWidth+folded),z=forward*(circumference+folded)+.006*forward;
    const edge=.20*Math.max(smooth(v,.968,1),1-smooth(v,0,.035));
    return [x,y,z,torsoWeights(y),.61+.19*Math.sin(8*twist),edge];
  });

  // A raised mantle crosses the front and folds over one shoulder onto the back.
  for(const sign of [-1,1])panel(22,25,(u,v)=>{
    const cross=(u-.5)*2,shoulder=smooth(v,.77,1);
    const a=sign===1?.152:.125,b=sign===1?-.122:-.139;
    const x=b+(a-b)*v+cross*(.091-.030*shoulder);
    const y=1.026+.488*v+.035*Math.cos(Math.PI*u)*(1-smooth(v,.68,.98));
    const cut=.161+.015*Math.sin(v*Math.PI)-.070*smooth(y,1.385,1.53);
    const crease=Math.sin(TAU*(u*3.1+.36*v))*.008;
    const z=sign*(ovalDepth(x,.229,cut)+.032+crease+.016*shoulder);
    const selvedge=.47*(1-smooth(Math.abs(cross-.03),.92,1));
    return [x,y,z,torsoWeights(y),.69+.22*Math.sin(TAU*(u*3.1+.36*v)),.12*selvedge];
  });

  function skirtWeights(x,v){
    // The hips carry the belt. The two halves then follow their respective
    // thighs, blending at front and back so there is no mid-stride seam.
    const legAmount=.69*smooth(v,.20,.84);
    const left=smooth(x,-.145,.145);
    return [[0,1-legAmount],[3,legAmount*(1-left)],[5,legAmount*left]];
  }
  function skirtSample(angle,v,offset=0,accent=0){
    const side=Math.sin(angle),forward=Math.cos(angle);
    const seam=Math.max(0,Math.cos(angle-.42))**15;
    const hem=.079*seam-.035*Math.sin(angle-.29)+.013*Math.sin(5*angle);
    const y=1.004-.585*v+hem*smooth(v,.60,1);
    const clothFold=9*angle+2.4*v+1.22*Math.sin(angle+.82);
    const fold=(.018*Math.sin(clothFold)+.007*Math.sin(2*clothFold+.38))*(.41+.59*smooth(v,0,.57));
    const hip=.184+.050*smooth(v,.02,.47)-.010*smooth(v,.73,1);
    const depth=(forward>0?.178:.158)+.070*smooth(v,.04,.45)+.019*smooth(v,.64,1);
    const x=side*(hip+fold+offset),z=forward*(depth+fold+offset)-.004;
    const hemTint=.23*smooth(v,.965,1);
    return [x,y,z,skirtWeights(x,v),.54+.31*Math.sin(clothFold+.4)+accent,hemTint];
  }
  panel(54,33,(u,v)=>skirtSample(.14+TAU*u,v));
  // This overlapping panel is deliberately asymmetric. Its finished edge
  // leads toward the high part of the hem like the fold in a wrapped robe.
  panel(27,30,(u,v)=>{
    const angle=-.81+1.35*u+.64*(1-v);
    const gradient=Math.sin(u*Math.PI);
    const vertex=skirtSample(angle,v*.983,.012+.010*gradient,.055);
    vertex[1]+=.089*(u-.40)*smooth(v,.35,1);
    vertex[5]=Math.max(vertex[5],.28*(1-smooth(Math.abs(2*u-1),.93,1)));
    return vertex;
  });
  panel(48,8,(u,v)=>{
    const angle=TAU*u,side=Math.sin(angle),front=Math.cos(angle);
    const y=1.022-.053*v+.016*Math.sin(angle+.52);
    const softFold=.004*Math.sin(4*angle)+.003*Math.sin(v*Math.PI*3.3+angle);
    const x=side*(.197+softFold),z=front*((front>0?.197:.178)+softFold);
    const edging=.24*(1-smooth(Math.min(v,1-v),.01,.16));
    return [x,y,z,torsoWeights(y),.42+.17*Math.sin(4*angle+.34),edging];
  });

  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(skinIndex,4));
  geometry.setAttribute('skinWeight',new THREE.Float32BufferAttribute(skinWeight,4));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  const mesh=new THREE.SkinnedMesh(geometry,clothMaterial(parts));
  mesh.name='liberty-split-robe';
  mesh.castShadow=true;
  mesh.receiveShadow=false;
  mesh.frustumCulled=false;
  attachment.add(mesh);
  mesh.bind(skeleton,p.skin.bindMatrix);
}

function metalMaterials(parts){
  const patina=parts.material('#558e81',.21);
  const shadow=parts.material('#30665c',.15);
  const raised=parts.material('#88aa8c',.25);
  const edge=parts.material('#a4b797',.28);
  const bronze=parts.material('#9f6851',.31);
  patina.roughness=.52;
  bronze.roughness=.47;
  return {patina,shadow,raised,edge,bronze};
}

function buildCrown(p,parts,mat){
  const crown=parts.attach(p.headPivot,0,.028,-.004);
  const headband=(width,radiusOffset,metal)=>{
    const position=[],indices=[],segments=56;
    for(let row=0;row<2;row++)for(let i=0;i<=segments;i++){
      const a=i/segments*TAU,s=Math.sin(a),c=Math.cos(a);
      const height=.138+.039*Math.max(0,c)**1.13;
      position.push(s*(.101+radiusOffset),height+(row-.5)*width,c*(.107+radiusOffset)+.021);
    }
    for(let i=0;i<segments;i++)indices.push(i,i+1,i+segments+1,i+1,i+segments+2,i+segments+1);
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    parts.mesh(crown,geometry,metal,0,0,0);
  };
  mat.patina.side=THREE.DoubleSide;
  mat.raised.side=THREE.DoubleSide;
  headband(.051,.005,mat.patina);
  headband(.007,.009,mat.raised);

  const shield=new THREE.Shape();
  shield.moveTo(-.128,.130);
  shield.quadraticCurveTo(-.097,.211,0,.230);
  shield.quadraticCurveTo(.097,.211,.128,.130);
  shield.quadraticCurveTo(.078,.183,0,.192);
  shield.quadraticCurveTo(-.078,.183,-.128,.130);
  function plateGeometry(shape,depth,bevel,wrap){
    const geometry=new THREE.ExtrudeGeometry(shape,{depth,bevelEnabled:true,bevelSegments:2,
      bevelSize:bevel,bevelThickness:bevel,curveSegments:12});
    const attribute=geometry.getAttribute('position');
    for(let i=0;i<attribute.count;i++)attribute.setZ(i,attribute.getZ(i)+wrap(attribute.getX(i),attribute.getY(i)));
    geometry.computeVertexNormals();
    return geometry;
  }
  const archZ=x=>.138-2.43*x*x;
  parts.mesh(crown,plateGeometry(shield,.009,.0033,archZ),mat.shadow,0,0,0).name='liberty-crown-arch';
  const archPath=Array.from({length:13},(_,i)=>{
    const t=(i-6)/6,x=.125*t;
    return [x,.228-.087*Math.abs(t)**2.3,archZ(x)+.010];
  });
  parts.pipe(crown,mat.raised,archPath,.0041);

  const degrees=[-77,-52,-26,0,26,52,77];
  for(const [i,degree] of degrees.entries()){
    const a=degree*Math.PI/180,s=Math.sin(a),c=Math.cos(a);
    const x=s*.115,y=.132+c*.077,z=archZ(x)-.003;
    const rayLength=[.121,.136,.155,.170,.155,.136,.121][i];
    const rayWidth=i===3?.036:.031;
    const ray=new THREE.Group();
    ray.position.set(x,y,z);
    ray.rotation.set(i%2?-.06:.025,0,-a);
    crown.add(ray);
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute([
      -rayWidth/2,0,0,rayWidth/2,0,0,0,.013,.015,
      -rayWidth/2,0,-.011,rayWidth/2,0,-.011,0,rayLength,-.002,
    ],3));
    geometry.setIndex([0,1,2,0,2,5,2,1,5,3,5,4,0,5,3,1,4,5,0,3,4,0,4,1]);
    geometry.computeVertexNormals();
    const shard=parts.mesh(ray,geometry,mat.patina,0,0,0);
    shard.name='liberty-crown-ray-'+(i+1);
    parts.pipe(ray,mat.raised,[[0,.015,.014],[0,rayLength*.54,.007],[0,rayLength*.89,.002]],.0017);
    if(i>0&&i<degrees.length-1){
      const slit=parts.oval(crown,mat.shadow,x,y-.015,z+.015,.007,.010,.002);
      slit.rotation.z=-a*.30;
    }
  }
}

function lathe(parts,parent,material,points,segments=28){
  const geometry=new THREE.LatheGeometry(points.map(v=>new THREE.Vector2(v[0],v[1])),segments);
  return parts.mesh(parent,geometry,material,0,0,0);
}

function flameGeometry(){
  const contours=[[.001,.238,0,0],[.025,.247,0,0],[.043,.272,-.005,-.004],[.033,.305,.001,0],
    [.023,.338,.010,.002],[.018,.365,.003,.006],[.009,.379,-.007,.009],[.0008,.393,.014,.012]];
  const position=[],indices=[],colors=[],segments=21;
  const amber=new THREE.Color('#ed8310'),gold=new THREE.Color('#ffcd47'),highlight=new THREE.Color('#ffef9d');
  for(const [i,[radius,y,x,z]] of contours.entries())for(let c=0;c<segments;c++){
    const a=TAU*c/segments;
    const wave=1+.17*Math.cos(3*a+i*.78)+.095*Math.sin(6*a-i*.31);
    position.push((x+radius*wave*Math.cos(a))*1.11, .238+(y-.238)*1.11, (z+radius*wave*Math.sin(a))*1.11);
    const balance=smooth(i,1,6)*.68+.26*Math.max(0,Math.sin(a+.75));
    colors.push(...amber.clone().lerp(gold,balance).lerp(highlight,smooth(i,4,7)*.42).toArray());
  }
  for(let r=0;r<contours.length-1;r++)for(let c=0;c<segments;c++){
    const a=r*segments+c,b=r*segments+(c+1)%segments;
    indices.push(a,a+segments,b,b,a+segments,b+segments);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function torch(parts,holder,metal){
  lathe(parts,holder,metal.patina,[[0,-.098],[.017,-.098],[.020,-.091],[.017,-.079],[.013,-.069],
    [.013,.043],[.018,.061],[.025,.090],[.026,.155],[.034,.187],[.065,.210],[.066,.224],[.057,.229],[.045,.228],[0,.228]]);
  for(const y of [-.075,-.052,.051,.079,.161]){
    const r=y>.16?.028:y<-.060?.017:y>.07?.024:.016;
    lathe(parts,holder,metal.shadow,[[r-.003,y-.003],[r,y],[r-.002,y+.005]],22);
  }
  lathe(parts,holder,metal.raised,[[.050,.200],[.066,.210],[.068,.215],[.061,.222]],32);
  const gold=parts.material('#fffdf0',.04);
  gold.vertexColors=true;
  gold.emissive.set('#f19a2c');
  gold.emissiveIntensity=.38;
  gold.roughness=.47;
  parts.mesh(holder,flameGeometry(),gold,0,0,0).name='liberty-sculpted-flame';
}

function tablet(parts,mount,mat){
  const book=new THREE.Shape();
  book.moveTo(-.064,-.125);
  book.lineTo(.063,-.125);
  book.quadraticCurveTo(.081,-.125,.081,-.108);
  book.lineTo(.081,.089);
  book.quadraticCurveTo(.080,.110,.054,.118);
  book.lineTo(-.054,.118);
  book.quadraticCurveTo(-.080,.110,-.081,.089);
  book.lineTo(-.081,-.108);
  book.quadraticCurveTo(-.080,-.125,-.064,-.125);
  const model=parts.mesh(mount,new THREE.ExtrudeGeometry(book,{
    depth:.027,bevelThickness:.004,bevelSize:.004,bevelSegments:2,curveSegments:8,
  }),mat.patina,0,0,-.013);
  model.name='liberty-tabula';
  parts.pipe(mount,mat.edge,[[-.060,-.101,.017],[.063,-.101,.017],[.063,.092,.017],
    [.048,.099,.017],[-.044,.099,.017],[-.061,.090,.017],[-.060,-.102,.017]],.0019);
  const marks=[
    [[-.035,.051],[-.035,.022]], [[-.021,.051],[-.021,.022]], [[-.007,.051],[.003,.021],[.014,.052]],
    [[.028,.050],[.028,.022]], [[.043,.050],[.043,.022]],
    [[-.038,-.014],[-.028,-.049],[-.020,-.025],[-.010,-.049],[-.003,-.014]],
    [[.009,-.013],[.009,-.049]], [[.020,-.013],[.029,-.048],[.037,-.013]],
  ];
  for(const stroke of marks)parts.pipe(mount,mat.shadow,stroke.map(([x,y])=>[x,y,.0173]),.0019);
}

export function buildLibertyIcon(p,parts){
  const materials=metalMaterials(parts);
  makeRobe(p,parts);
  buildCrown(p,parts,materials);
  const tie=parts.attach(p.chest,-.109,.120,.073);
  parts.oval(tie,materials.bronze,0,0,0,.038,.039,.024);
  parts.oval(tie,materials.raised,0,0,.013,.026,.026,.016);
  const beltClasp=parts.attach(p.body,-.078,.067,.189);
  beltClasp.rotation.set(.047,-.28,-.24);
  parts.oval(beltClasp,materials.shadow,0,0,0,.031,.025,.013);
  parts.oval(beltClasp,materials.bronze,0,0,.010,.025,.020,.009);
  parts.oval(beltClasp,materials.raised,-.002,.001,.016,.016,.013,.006);
  const backpack=parts.attach(p.chest,-.128,.095,-.184);
  backpack.rotation.z=.26;
  backpack.rotation.x=-.13;
  parts.pipe(backpack,materials.shadow,[[-.018,-.043,.056],[-.024,-.043,.024],[-.012,-.043,-.020],
    [.013,-.043,-.020],[.023,-.043,.024],[.017,-.043,.056]],.006);
  // The handle crosses the palm from the little finger towards the thumb.
  const held=parts.attach(p.wrists[0],.003,-.086,-.035);
  held.rotation.z=-Math.PI/2;
  torch(parts,backpack,materials);
  torch(parts,held,materials);
  backpack.name='liberty-shoulder-torch';
  held.name='liberty-held-torch';
  held.visible=false;
  const caseMount=parts.attach(p.body,.104,.169,-.177);
  caseMount.name='liberty-tablet-case';
  caseMount.rotation.set(.12,Math.PI+.16,.12);
  for(const x of [-.052,.052]){
    parts.box(caseMount,materials.shadow,x,-.035,0,.023,.189,.025);
  }
  const gripMount=parts.attach(p.wrists[1],-.001,-.072,-.027);
  gripMount.name='liberty-tablet-grip';
  const book=new THREE.Group();
  caseMount.add(book);
  tablet(parts,book,materials);
  const heldTilt=new THREE.Quaternion().setFromEuler(new THREE.Euler(-.24,.18,.13));
  const graspedEdge=new THREE.Vector3(.074,-.092,.009);
  const handInverse=new THREE.Quaternion(),chestRotation=new THREE.Quaternion();
  parts.joints.push({update(){
    if(book.parent!==gripMount)return;
    gripMount.getWorldQuaternion(handInverse).invert();
    p.chest.getWorldQuaternion(chestRotation);
    book.quaternion.copy(handInverse).multiply(chestRotation).multiply(heldTilt);
    book.position.copy(graspedEdge).applyQuaternion(book.quaternion).negate();
  }});
  showcaseProps.set(p,{backpack,held,book,caseMount,gripMount});
}

// The carried props leave both hands clear during running and officiating.
export function poseLibertyShowcase(p,state,enabled){
  const props=showcaseProps.get(p);
  if(!props)return;
  props.backpack.visible=!enabled;
  props.held.visible=enabled;
  const mount=enabled?props.gripMount:props.caseMount;
  if(props.book.parent!==mount){
    mount.add(props.book);
    props.book.position.set(0,0,enabled?0:.016);
    props.book.quaternion.identity();
  }
  if(!enabled)return;
  state.chestHandTargets=[[-.56,.485,.192],[.17,-.155,.285]];
  state.chestElbowHints=[[-.35,.466,.04],[.39,-.22,.04]];
  state.forearmTwist=[1.48,1.70];
  state.wristPitch=[.06,.07];
  state.wristRoll=[-.05,-.06];
  state.handGrip=[.80,.44];
  state.handSpread=[.09,.12];
  state.fingerPose=[
    [null,null,null,null,[.10,.78,-.51,.40]],
    [null,null,null,null,[-.22,-.34,.53,.04]],
  ];
}
