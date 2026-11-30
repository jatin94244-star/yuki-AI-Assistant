import * as THREE from 'three';

function damp(current, target, lambda, dt) {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * Math.min(dt, 0.05)));
}

function createSoftToonGradientTexture() {
  // Soft 4-step pastel anime shading ramp (keeps skin & silver hair bright and clean)
  const colors = new Uint8Array([155, 195, 232, 255]);
  const tex = new THREE.DataTexture(colors, colors.length, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function createSilverHairTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // Vertical icy silver-mint-blue base gradient
  const base = ctx.createLinearGradient(0, 0, 0, 256);
  base.addColorStop(0.0, '#9cbcc9');
  base.addColorStop(0.28, '#dceef5');
  base.addColorStop(0.55, '#c4e0eb');
  base.addColorStop(0.85, '#9ec2d1');
  base.addColorStop(1.0, '#7ea8bb');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);

  // Fine vertical anime hair strand highlights & shadows
  for (let x = 0; x < 256; x += 4) {
    ctx.fillStyle = x % 8 === 0 ? 'rgba(255, 255, 255, 0.22)' : 'rgba(92, 128, 152, 0.14)';
    ctx.fillRect(x, 0, 2, 256);
  }

  // Glossy anime hair angel-ring sheen band
  const sheen = ctx.createLinearGradient(0, 56, 0, 108);
  sheen.addColorStop(0.0, 'rgba(255, 255, 255, 0)');
  sheen.addColorStop(0.45, 'rgba(255, 255, 255, 0.58)');
  sheen.addColorStop(0.55, 'rgba(255, 255, 255, 0.58)');
  sheen.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 56, 256, 54);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createAnimeEyeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);

  // Soft curved sclera backing (clean almond contour)
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(256, 266, 206, 154, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#fdfefe';
  ctx.fill();
  ctx.clip();

  // Upper eyelid drop shadow over sclera
  const scleraShade = ctx.createLinearGradient(0, 110, 0, 210);
  scleraShade.addColorStop(0, 'rgba(130, 145, 185, 0.42)');
  scleraShade.addColorStop(1, 'rgba(130, 145, 185, 0)');
  ctx.fillStyle = scleraShade;
  ctx.fillRect(0, 110, 512, 110);

  // Large Cool Slate-Blue / Periwinkle Anime Iris
  const irisX = 256;
  const irisY = 264;
  const irisRx = 136;
  const irisRy = 132;

  ctx.save();
  ctx.beginPath();
  ctx.ellipse(irisX, irisY, irisRx, irisRy, 0, 0, Math.PI * 2);
  ctx.clip();

  const irisGrad = ctx.createLinearGradient(irisX, irisY - irisRy, irisX, irisY + irisRy);
  irisGrad.addColorStop(0.0, '#1e243e');
  irisGrad.addColorStop(0.36, '#46547a');
  irisGrad.addColorStop(0.68, '#7b92bc');
  irisGrad.addColorStop(1.0, '#d8e8ff');
  ctx.fillStyle = irisGrad;
  ctx.fillRect(0, 0, 512, 512);

  // Fine radial iris shimmer
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(220, 236, 255, 0.22)' : 'rgba(25, 30, 55, 0.25)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(irisX + Math.cos(a) * 42, irisY + Math.sin(a) * 42);
    ctx.lineTo(irisX + Math.cos(a) * irisRx, irisY + Math.sin(a) * irisRy);
    ctx.stroke();
  }

  // Luminous icy lower iris reflection
  const lowerGlow = ctx.createRadialGradient(irisX, irisY + 78, 8, irisX, irisY + 78, 92);
  lowerGlow.addColorStop(0, 'rgba(232, 245, 255, 0.92)');
  lowerGlow.addColorStop(0.6, 'rgba(165, 198, 248, 0.45)');
  lowerGlow.addColorStop(1, 'rgba(165, 198, 248, 0)');
  ctx.fillStyle = lowerGlow;
  ctx.fillRect(irisX - irisRx, irisY, irisRx * 2, irisRy);

  // Soft deep pupil
  ctx.fillStyle = '#191e36';
  ctx.beginPath();
  ctx.ellipse(irisX, irisY - 4, 48, 54, 0, 0, Math.PI * 2);
  ctx.fill();

  // Crisp iris outline
  ctx.strokeStyle = '#202642';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.ellipse(irisX, irisY, irisRx - 3, irisRy - 3, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
  ctx.restore();

  // Thick dark-burgundy/slate winged anime upper eyelash
  ctx.strokeStyle = '#33202e';
  ctx.lineCap = 'round';
  ctx.lineWidth = 28;
  ctx.beginPath();
  ctx.moveTo(46, 234);
  ctx.bezierCurveTo(120, 108, 392, 108, 466, 224);
  ctx.stroke();

  // Subtle wing flick
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(438, 196);
  ctx.quadraticCurveTo(478, 188, 496, 166);
  ctx.stroke();

  // Soft upper crease line above eye
  ctx.strokeStyle = 'rgba(115, 78, 88, 0.48)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(96, 114);
  ctx.quadraticCurveTo(256, 70, 412, 118);
  ctx.stroke();

  // Delicate lower lash hint
  ctx.strokeStyle = 'rgba(60, 40, 56, 0.55)';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(148, 412);
  ctx.quadraticCurveTo(256, 434, 372, 410);
  ctx.stroke();

  // Glossy anime catchlights
  ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.beginPath();
  ctx.ellipse(190, 212, 26, 24, -0.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(240, 248, 255, 0.92)';
  ctx.beginPath();
  ctx.ellipse(314, 314, 13, 12, 0, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createBlushTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(64, 32, 4, 64, 32, 56);
  g.addColorStop(0, 'rgba(255, 134, 152, 0.65)');
  g.addColorStop(0.55, 'rgba(255, 148, 166, 0.24)');
  g.addColorStop(1, 'rgba(255, 148, 166, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildSculptedAnimeHeadGeometry() {
  const geom = new THREE.SphereGeometry(0.132, 44, 36);
  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i) * 0.91;
    let z = pos.getZ(i);

    if (y > 0.005) {
      x *= 1.01;
      z *= 0.98;
    } else {
      // Cute rounded anime cheeks + soft delicate chin (moe/chibi anime ratio)
      const t = Math.min(1, Math.abs(y) / 0.12);
      const jawTaper = 1 - Math.pow(t, 1.75) * 0.44;
      x *= jawTaper * 1.01;
      if (z > 0) {
        z *= 1 - Math.pow(t, 1.75) * 0.24;
      } else {
        z *= 1 - Math.pow(t, 1.25) * 0.34;
      }
      y -= Math.pow(t, 2.4) * 0.005;
    }

    if (z > 0.08 && y > -0.04 && y < 0.05) {
      z -= 0.006 * Math.exp(-((x * x) / 0.007));
    }

    pos.setXYZ(i, x, y, z);
  }
  geom.computeVertexNormals();
  return geom;
}

function createTaperedHairLock(length, width, curveZ = 0.03, flareTip = 0.08, curveX = 0) {
  const geom = new THREE.CylinderGeometry(width * 0.55, width * flareTip, length, 10, 10);
  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = (length * 0.5 - y) / length;
    const profileScale = Math.sin(Math.min(1, t * 0.92 + 0.08) * Math.PI * 0.85) + 0.12;
    const zBend = Math.sin(t * Math.PI) * curveZ - t * t * curveZ * 0.4;
    const xBend = Math.pow(t, 1.8) * curveX;
    pos.setXYZ(i, x * profileScale + xBend, y - length * 0.5, z * 0.55 + zBend);
  }
  geom.computeVertexNormals();
  return geom;
}

/**
 * Builds an articulated silver-blue cat-ear 3D anime AI companion rig in Three.js.
 */
export function createBuiltInAnimeAvatar() {
  const root = new THREE.Group();
  const disposables = [];
  const track = (item) => {
    disposables.push(item);
    return item;
  };

  const toonGrad = track(createSoftToonGradientTexture());
  const hairTex = track(createSilverHairTexture());
  const eyeTex = track(createAnimeEyeTexture());
  const blushTex = track(createBlushTexture());

  const skinMat = track(
    new THREE.MeshToonMaterial({
      color: 0xfff0ec,
      gradientMap: toonGrad,
      emissive: 0xffe4df,
      emissiveIntensity: 0.22,
    }),
  );
  const hairMat = track(
    new THREE.MeshToonMaterial({
      color: 0xd9eef5,
      map: hairTex,
      gradientMap: toonGrad,
      emissive: 0x628ea3,
      emissiveIntensity: 0.24,
    }),
  );
  const innerEarMat = track(
    new THREE.MeshToonMaterial({
      color: 0xfbfdff,
      gradientMap: toonGrad,
      emissive: 0xcbd5e1,
      emissiveIntensity: 0.2,
    }),
  );
  const blouseMat = track(
    new THREE.MeshToonMaterial({
      color: 0xffffff,
      gradientMap: toonGrad,
      emissive: 0x3b4e6b,
      emissiveIntensity: 0.32,
    }),
  );
  const bowMat = track(
    new THREE.MeshToonMaterial({
      color: 0x5c76cc,
      gradientMap: toonGrad,
      emissive: 0x1d2b66,
      emissiveIntensity: 0.34,
    }),
  );
  const strapMat = track(
    new THREE.MeshToonMaterial({
      color: 0x242a3a,
      gradientMap: toonGrad,
      emissive: 0x111522,
      emissiveIntensity: 0.18,
    }),
  );
  const darkRibbonMat = track(
    new THREE.MeshToonMaterial({
      color: 0x262936,
      gradientMap: toonGrad,
    }),
  );
  const pinMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x4b2a3c,
    }),
  );
  const neonPrimaryMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xff2e43,
      emissive: 0xff2e43,
      emissiveIntensity: 1.35,
      roughness: 0.22,
      metalness: 0.4,
    }),
  );
  const neonSecondaryMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x8b5cf6,
      emissive: 0x8b5cf6,
      emissiveIntensity: 1.15,
      roughness: 0.25,
      metalness: 0.4,
    }),
  );

  // Body hierarchy
  const hips = new THREE.Group();
  hips.position.set(0, 0.88, 0);
  root.add(hips);

  const spine = new THREE.Group();
  hips.add(spine);

  // Crisp White Anime Blouse + Pinafore Skirt Waist
  const torsoProfile = [
    new THREE.Vector2(0.01, -0.32),
    new THREE.Vector2(0.19, -0.25),
    new THREE.Vector2(0.12, -0.06),
    new THREE.Vector2(0.09, 0.04),
    new THREE.Vector2(0.124, 0.19),
    new THREE.Vector2(0.112, 0.27),
    new THREE.Vector2(0.138, 0.305),
    new THREE.Vector2(0.044, 0.325),
  ];
  const torsoMesh = new THREE.Mesh(track(new THREE.LatheGeometry(torsoProfile, 28)), blouseMat);
  torsoMesh.scale.set(1.02, 1.0, 0.72);
  spine.add(torsoMesh);

  // Lower dark pinafore skirt/bodice accent
  const skirtBand = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.095, 0.185, 0.28, 24, 1, false)),
    strapMat,
  );
  skirtBand.scale.set(1.02, 1, 0.73);
  skirtBand.position.set(0, -0.14, 0);
  spine.add(skirtBand);

  // Twin vertical dark pinafore shoulder straps
  [-1, 1].forEach((s) => {
    const strap = new THREE.Mesh(track(new THREE.BoxGeometry(0.02, 0.29, 0.142)), strapMat);
    strap.position.set(s * 0.088, 0.17, 0.002);
    strap.rotation.z = s * 0.06;
    spine.add(strap);
  });

  // Pointed White Blouse Collar Flaps
  [-1, 1].forEach((s) => {
    const collar = new THREE.Mesh(track(new THREE.BoxGeometry(0.056, 0.052, 0.012)), blouseMat);
    collar.position.set(s * 0.029, 0.312, 0.072);
    collar.rotation.set(-0.42, s * 0.35, s * -0.45);
    spine.add(collar);
  });

  // Layered Periwinkle-Blue Neck Bow (left wing, right wing, tails, knot)
  const bowGroup = new THREE.Group();
  bowGroup.position.set(0, 0.258, 0.104);
  spine.add(bowGroup);

  [-1, 1].forEach((s) => {
    const wingUpper = new THREE.Mesh(track(new THREE.ConeGeometry(0.036, 0.074, 4)), bowMat);
    wingUpper.scale.set(1.1, 1, 0.35);
    wingUpper.position.set(s * 0.044, 0.008, 0);
    wingUpper.rotation.z = s * Math.PI * 0.44;
    bowGroup.add(wingUpper);

    const wingLower = new THREE.Mesh(track(new THREE.ConeGeometry(0.03, 0.068, 4)), bowMat);
    wingLower.scale.set(1.0, 1, 0.32);
    wingLower.position.set(s * 0.048, -0.02, -0.003);
    wingLower.rotation.z = s * Math.PI * 0.64;
    bowGroup.add(wingLower);

    const tail = new THREE.Mesh(track(new THREE.BoxGeometry(0.024, 0.082, 0.007)), bowMat);
    tail.position.set(s * 0.024, -0.056, 0.002);
    tail.rotation.z = s * 0.24;
    bowGroup.add(tail);
  });

  const bowKnot = new THREE.Mesh(track(new THREE.SphereGeometry(0.017, 14, 12)), bowMat);
  bowKnot.scale.set(1.05, 0.9, 0.7);
  bowGroup.add(bowKnot);

  // Subtle reactive core charm in the bow knot
  const bowGem = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.008, 0)), neonPrimaryMat);
  bowGem.position.set(0, 0, 0.013);
  bowGroup.add(bowGem);

  // Neck & Heart-Charm Black Choker
  const neckMesh = new THREE.Mesh(track(new THREE.CylinderGeometry(0.034, 0.041, 0.11, 20)), skinMat);
  neckMesh.position.set(0, 0.362, 0);
  spine.add(neckMesh);

  const chokerMesh = new THREE.Mesh(track(new THREE.TorusGeometry(0.037, 0.0045, 10, 24)), strapMat);
  chokerMesh.rotation.x = Math.PI / 2;
  chokerMesh.position.set(0, 0.346, 0.002);
  spine.add(chokerMesh);

  const chokerHeart = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.007, 0)), innerEarMat);
  chokerHeart.position.set(0, 0.344, 0.04);
  spine.add(chokerHeart);

  // Soft White Sleeved Arms & Delicate Hands
  function buildArm(side) {
    const sign = side === 'left' ? -1 : 1;
    const shoulder = new THREE.Group();
    shoulder.position.set(sign * 0.146, 0.278, 0);
    spine.add(shoulder);

    const shoulderPuff = new THREE.Mesh(track(new THREE.SphereGeometry(0.042, 16, 14)), blouseMat);
    shoulder.add(shoulderPuff);

    const upperArm = new THREE.Mesh(track(new THREE.CylinderGeometry(0.036, 0.042, 0.21, 16)), blouseMat);
    upperArm.position.set(0, -0.105, 0);
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.21, 0);
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(track(new THREE.CylinderGeometry(0.041, 0.046, 0.185, 16)), blouseMat);
    forearm.position.set(0, -0.092, 0);
    elbow.add(forearm);

    const hand = new THREE.Mesh(track(new THREE.SphereGeometry(0.022, 14, 12)), skinMat);
    hand.scale.set(0.85, 1.32, 0.6);
    hand.position.set(0, -0.205, 0.005);
    elbow.add(hand);

    return { shoulder, elbow, hand };
  }

  const leftArm = buildArm('left');
  const rightArm = buildArm('right');

  // Neck & Head Group
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.414, 0.004);
  spine.add(headPivot);

  const head = new THREE.Group();
  head.position.set(0, 0.115, 0);
  headPivot.add(head);

  const headMesh = new THREE.Mesh(track(buildSculptedAnimeHeadGeometry()), skinMat);
  head.add(headMesh);

  // Delicate Anime Nose Dot
  const noseMesh = new THREE.Mesh(track(new THREE.SphereGeometry(0.0028, 8, 8)), skinMat);
  noseMesh.position.set(0, -0.031, 0.13);
  head.add(noseMesh);

  // Rosy Cheek Blush
  const blushMat = track(
    new THREE.MeshBasicMaterial({
      map: blushTex,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    }),
  );
  const blushGeom = track(new THREE.PlaneGeometry(0.06, 0.03));
  const blushL = new THREE.Mesh(blushGeom, blushMat);
  blushL.position.set(-0.062, -0.036, 0.112);
  blushL.rotation.y = -0.4;
  head.add(blushL);

  const blushR = new THREE.Mesh(blushGeom, blushMat);
  blushR.position.set(0.062, -0.036, 0.112);
  blushR.rotation.y = 0.4;
  head.add(blushR);

  // Expressive Almond Anime Eyes + Eyebrows
  const eyeMat = track(new THREE.MeshBasicMaterial({ map: eyeTex, transparent: true }));
  const lashMat = track(new THREE.MeshBasicMaterial({ color: 0x3b2434 }));

  function buildEye(side) {
    const sign = side === 'left' ? -1 : 1;
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(sign * 0.049, -0.012, 0.122);
    eyeGroup.rotation.y = sign * 0.24;
    head.add(eyeGroup);

    const eyeOpenGroup = new THREE.Group();
    eyeGroup.add(eyeOpenGroup);

    const eyePlane = new THREE.Mesh(track(new THREE.PlaneGeometry(0.082, 0.068)), eyeMat);
    // Mirror right/left horizontal wing direction cleanly
    eyePlane.scale.x = sign === 1 ? 1 : -1;
    eyeOpenGroup.add(eyePlane);

    // Happy crescent eye line (`^`)
    const happyArc = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.028, 0.0038, 8, 18, Math.PI * 0.85)),
      lashMat,
    );
    happyArc.rotation.z = Math.PI * 0.08;
    happyArc.position.set(0, -0.002, 0.004);
    happyArc.visible = false;
    eyeGroup.add(happyArc);

    // Delicate thin brow
    const brow = new THREE.Mesh(track(new THREE.BoxGeometry(0.038, 0.0032, 0.004)), lashMat);
    brow.position.set(sign * 0.049, 0.032, 0.125);
    brow.rotation.y = sign * 0.24;
    head.add(brow);

    return { eyeGroup, eyeOpenGroup, eyePlane, happyArc, brow, sign };
  }

  const eyeLeft = buildEye('left');
  const eyeRight = buildEye('right');

  // Delicate Anime Mouth
  const mouthGroup = new THREE.Group();
  mouthGroup.position.set(0, -0.058, 0.119);
  head.add(mouthGroup);

  const mouthCavityMat = track(new THREE.MeshBasicMaterial({ color: 0x70223b }));
  const mouthTongueMat = track(new THREE.MeshBasicMaterial({ color: 0xf48da6 }));
  const mouthLipMat = track(new THREE.MeshBasicMaterial({ color: 0x8f5666 }));

  const mouthInner = new THREE.Mesh(track(new THREE.CircleGeometry(0.013, 18)), mouthCavityMat);
  mouthInner.scale.set(1.0, 0.15, 1.0);
  mouthGroup.add(mouthInner);

  const mouthTongue = new THREE.Mesh(track(new THREE.CircleGeometry(0.009, 14)), mouthTongueMat);
  mouthTongue.position.set(0, -0.004, 0.001);
  mouthGroup.add(mouthTongue);

  const mouthSmileLine = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.012, 0.0018, 8, 16, Math.PI * 0.72)),
    mouthLipMat,
  );
  mouthSmileLine.rotation.z = Math.PI * 1.14;
  mouthSmileLine.position.set(0, 0.004, 0.002);
  mouthGroup.add(mouthSmileLine);

  // Silver-Blue Layered Wolf-Bob Hair Crown
  const hairCap = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.141, 32, 24, 0, Math.PI * 2, 0, Math.PI * 0.48)),
    hairMat,
  );
  hairCap.position.set(0, 0.018, -0.016);
  hairCap.rotation.x = -0.34;
  head.add(hairCap);

  // Full Back Drape + Flared Bob Ends
  const backHair = new THREE.Mesh(track(createTaperedHairLock(0.28, 0.25, -0.04, 0.9)), hairMat);
  backHair.position.set(0, 0.05, -0.092);
  head.add(backHair);

  // Wispy Tapered Forehead Bangs curving delicately toward her upper eyelashes
  const bangSpecs = [
    { x: 0.0, y: 0.136, z: 0.112, len: 0.138, w: 0.025, rz: 0.02, rx: -0.25 },
    { x: -0.025, y: 0.134, z: 0.112, len: 0.134, w: 0.026, rz: 0.11, rx: -0.24 },
    { x: 0.025, y: 0.134, z: 0.112, len: 0.13, w: 0.026, rz: -0.11, rx: -0.24 },
    { x: -0.052, y: 0.125, z: 0.103, len: 0.138, w: 0.028, rz: 0.18, rx: -0.19 },
    { x: 0.052, y: 0.125, z: 0.103, len: 0.138, w: 0.028, rz: -0.18, rx: -0.19 },
    { x: -0.08, y: 0.11, z: 0.086, len: 0.148, w: 0.032, rz: 0.22, rx: -0.11 },
    { x: 0.08, y: 0.11, z: 0.086, len: 0.148, w: 0.032, rz: -0.22, rx: -0.11 },
  ];
  bangSpecs.forEach((b) => {
    const bang = new THREE.Mesh(track(createTaperedHairLock(b.len, b.w, 0.032, 0.05)), hairMat);
    bang.position.set(b.x, b.y, b.z);
    bang.rotation.set(b.rx, 0, b.rz);
    head.add(bang);
  });

  // Criss-cross / parallel hairpins on her right-side bangs (viewer right)
  const clip1 = new THREE.Mesh(track(new THREE.BoxGeometry(0.036, 0.004, 0.004)), pinMat);
  clip1.position.set(0.064, 0.082, 0.12);
  clip1.rotation.set(0, 0.42, 0.28);
  head.add(clip1);

  const clip2 = new THREE.Mesh(track(new THREE.BoxGeometry(0.036, 0.004, 0.004)), pinMat);
  clip2.position.set(0.064, 0.07, 0.122);
  clip2.rotation.set(0, 0.42, -0.12);
  head.add(clip2);

  // Cute Curved Ahoge Strand on top of head
  const ahogePivot = new THREE.Group();
  ahogePivot.position.set(0, 0.146, 0.004);
  head.add(ahogePivot);
  const ahoge = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.034, 0.0042, 8, 20, Math.PI * 1.15)),
    hairMat,
  );
  ahoge.position.set(0.01, 0.022, 0);
  ahoge.rotation.z = -0.35;
  ahogePivot.add(ahoge);

  // Sculpted Fluffy Cat Ears + White Inner Ear Tufts + Black Satin Side Ribbons
  const earGroupL = new THREE.Group();
  const earGroupR = new THREE.Group();
  [
    { grp: earGroupL, sign: -1 },
    { grp: earGroupR, sign: 1 },
  ].forEach(({ grp, sign }) => {
    grp.position.set(sign * 0.104, 0.118, -0.012);
    grp.rotation.set(-0.08, sign * 0.22, sign * -0.58);
    head.add(grp);

    const outerEar = new THREE.Mesh(track(new THREE.ConeGeometry(0.066, 0.106, 4)), hairMat);
    outerEar.scale.set(1.18, 1.0, 0.56);
    outerEar.rotation.y = Math.PI * 0.25;
    outerEar.position.set(0, 0.032, 0);
    grp.add(outerEar);

    const innerEar = new THREE.Mesh(track(new THREE.ConeGeometry(0.045, 0.078, 4)), innerEarMat);
    innerEar.scale.set(1.1, 1.0, 0.42);
    innerEar.rotation.y = Math.PI * 0.25;
    innerEar.position.set(0, 0.024, 0.013);
    grp.add(innerEar);

    // Side dark ribbon bow tucked beneath the ear
    const ribbon = new THREE.Group();
    ribbon.position.set(sign * 0.042, -0.032, -0.008);
    ribbon.rotation.z = sign * 0.35;
    grp.add(ribbon);
    const rTail1 = new THREE.Mesh(track(new THREE.BoxGeometry(0.016, 0.095, 0.006)), darkRibbonMat);
    rTail1.position.set(sign * 0.008, -0.042, 0);
    rTail1.rotation.z = sign * -0.14;
    ribbon.add(rTail1);
    const rTail2 = new THREE.Mesh(track(new THREE.BoxGeometry(0.014, 0.085, 0.006)), darkRibbonMat);
    rTail2.position.set(sign * -0.006, -0.038, 0.006);
    rTail2.rotation.z = sign * 0.18;
    ribbon.add(rTail2);
  });

  // Fluffy Layered Shoulder-Length Wolf-Bob Hugging Jawline with Soft Tip Flares
  function buildBobCluster(side) {
    const sign = side === 'left' ? -1 : 1;
    const pivot = new THREE.Group();
    pivot.position.set(sign * 0.114, 0.068, 0.018);
    head.add(pivot);

    const cheekLock = new THREE.Mesh(
      track(createTaperedHairLock(0.21, 0.048, 0.032, 0.18, sign * -0.016)),
      hairMat,
    );
    cheekLock.position.set(0, 0, 0.036);
    cheekLock.rotation.z = sign * 0.02;
    pivot.add(cheekLock);

    const midCurl = new THREE.Mesh(
      track(createTaperedHairLock(0.22, 0.058, 0.02, 0.38, sign * 0.022)),
      hairMat,
    );
    midCurl.position.set(sign * 0.006, 0.008, -0.012);
    midCurl.rotation.z = sign * 0.06;
    pivot.add(midCurl);

    const outerCurl = new THREE.Mesh(
      track(createTaperedHairLock(0.2, 0.052, -0.01, 0.28, sign * 0.042)),
      hairMat,
    );
    outerCurl.position.set(sign * 0.01, -0.012, -0.048);
    outerCurl.rotation.z = sign * 0.11;
    pivot.add(outerCurl);

    return { sign, pivot, springZ: 0, velZ: 0 };
  }

  const bobL = buildBobCluster('left');
  const bobR = buildBobCluster('right');

  // Floating Holographic Neural Halo behind shoulders (keeps Ultron sci-fi silhouette)
  const backHaloGroup = new THREE.Group();
  backHaloGroup.position.set(0, 1.31, -0.28);
  root.add(backHaloGroup);

  const haloOuter = new THREE.Mesh(track(new THREE.TorusGeometry(0.36, 0.004, 10, 64)), neonSecondaryMat);
  backHaloGroup.add(haloOuter);

  const haloInner = new THREE.Mesh(track(new THREE.TorusGeometry(0.26, 0.003, 10, 48)), neonPrimaryMat);
  backHaloGroup.add(haloInner);

  const shardGeom = track(new THREE.OctahedronGeometry(0.018, 0));
  const shards = [];
  for (let i = 0; i < 4; i++) {
    const sh = new THREE.Mesh(shardGeom, i % 2 === 0 ? neonPrimaryMat : neonSecondaryMat);
    const angle = (i / 4) * Math.PI * 2;
    sh.position.set(Math.cos(angle) * 0.36, Math.sin(angle) * 0.36, 0);
    backHaloGroup.add(sh);
    shards.push(sh);
  }

  // Runtime Animation State
  const anim = {
    time: 0,
    nextBlinkAt: 2.2,
    blinkProgress: 0,
    isBlinking: false,
    eyeScaleY: 1,
    pupilScale: 1,
    lidTop: 0.08,
    browY: 0,
    browTilt: 0,
    mouthSmile: 0.25,
    mouthOpen: 0.02,
    mouthWidth: 1,
    blush: 0.45,
    headPitch: 0.02,
    headYaw: 0,
    headRoll: 0,
    lookX: 0,
    lookY: 0,
    greetTimer: 0,
    celebrateTimer: 0,
    prevHeadYaw: 0,
    accentColor: new THREE.Color(0xff2e43),
    secondaryColor: new THREE.Color(0x8b5cf6),
    targetAccent: new THREE.Color(0xff2e43),
    targetSecondary: new THREE.Color(0x8b5cf6),
  };

  function update(dt, state) {
    const { preset, speechFrame, cursorX = 0, cursorY = 0, mode = 'neutral', lowPower = false } = state;
    anim.time += dt;

    if (anim.greetTimer > 0) anim.greetTimer = Math.max(0, anim.greetTimer - dt);
    if (anim.celebrateTimer > 0) anim.celebrateTimer = Math.max(0, anim.celebrateTimer - dt);

    // Smooth expression interpolation
    anim.eyeScaleY = damp(anim.eyeScaleY, preset.eyeScaleY, 9, dt);
    anim.pupilScale = damp(anim.pupilScale, preset.pupilScale, 9, dt);
    anim.lidTop = damp(anim.lidTop, preset.lidTop, 10, dt);
    anim.browY = damp(anim.browY, preset.browY, 9, dt);
    anim.browTilt = damp(anim.browTilt, preset.browTilt, 9, dt);
    anim.mouthSmile = damp(anim.mouthSmile, preset.mouthSmile, 10, dt);
    anim.blush = damp(anim.blush, Math.max(0.35, preset.blush), 6, dt);

    const targetMouthOpen = speechFrame?.isSpeaking
      ? Math.max(preset.mouthOpenBase * 0.4, speechFrame.mouthOpen)
      : preset.mouthOpenBase;
    const targetMouthWidth = speechFrame?.isSpeaking ? speechFrame.mouthWidth : preset.mouthWidth;
    anim.mouthOpen = damp(anim.mouthOpen, targetMouthOpen, 22, dt);
    anim.mouthWidth = damp(anim.mouthWidth, targetMouthWidth, 16, dt);

    anim.targetAccent.setHex(preset.accent);
    anim.targetSecondary.setHex(preset.secondary);
    anim.accentColor.lerp(anim.targetAccent, 1 - Math.exp(-5 * dt));
    anim.secondaryColor.lerp(anim.targetSecondary, 1 - Math.exp(-5 * dt));

    neonPrimaryMat.color.copy(anim.accentColor);
    neonPrimaryMat.emissive.copy(anim.accentColor);
    neonSecondaryMat.color.copy(anim.secondaryColor);
    neonSecondaryMat.emissive.copy(anim.secondaryColor);

    // Natural blinking
    if (!anim.isBlinking && anim.time >= anim.nextBlinkAt) {
      anim.isBlinking = true;
      anim.blinkProgress = 0;
      anim.nextBlinkAt = anim.time + 2.4 + Math.random() * 3.2;
    }
    let blinkClose = 0;
    if (anim.isBlinking) {
      anim.blinkProgress += dt * 7.8;
      if (anim.blinkProgress >= Math.PI) {
        anim.isBlinking = false;
        blinkClose = 0;
      } else {
        blinkClose = Math.sin(anim.blinkProgress);
      }
    }

    const autoGlanceX = Math.sin(anim.time * 0.55) * 0.12;
    const targetLookX = mode === 'thinking' ? 0.35 : THREE.MathUtils.clamp(cursorX * 0.45 + autoGlanceX, -0.45, 0.45);
    const targetLookY = mode === 'thinking' ? 0.35 : THREE.MathUtils.clamp(-cursorY * 0.32, -0.3, 0.38);
    anim.lookX = damp(anim.lookX, targetLookX, 7, dt);
    anim.lookY = damp(anim.lookY, targetLookY, 7, dt);

    // Eyes & Brows
    const isHappyArc = (mode === 'happy' || mode === 'excited') && anim.lidTop > 0.24;
    [eyeLeft, eyeRight].forEach((eye, idx) => {
      const openness = THREE.MathUtils.clamp(
        (1 - blinkClose * 0.92) * anim.eyeScaleY * (1 - anim.lidTop * 0.32),
        0.08,
        1.2,
      );
      eye.eyeOpenGroup.scale.set(1, openness, 1);
      eye.eyePlane.position.x = anim.lookX * 0.004;
      eye.eyePlane.position.y = anim.lookY * 0.003;

      eye.happyArc.visible = isHappyArc && !speechFrame?.isSpeaking;
      eye.eyeOpenGroup.visible = !eye.happyArc.visible;

      const asym = mode === 'confused' ? (idx === 0 ? -0.01 : 0.014) : 0;
      eye.brow.position.y = 0.033 + anim.browY + asym;
      eye.brow.rotation.z = idx === 0 ? anim.browTilt : -anim.browTilt;
    });

    blushMat.opacity = anim.blush;

    // Lip-synced Mouth
    const openAmt = THREE.MathUtils.clamp(anim.mouthOpen, 0, 1);
    const showCavity = openAmt > 0.08;
    mouthInner.visible = showCavity;
    mouthTongue.visible = openAmt > 0.22;
    mouthInner.scale.set(0.85 * anim.mouthWidth, 0.16 + openAmt * 0.92, 1);
    mouthTongue.scale.set(0.85 * anim.mouthWidth, 0.65 + openAmt * 0.45, 1);
    mouthSmileLine.visible = !showCavity;
    mouthSmileLine.scale.set(anim.mouthWidth, Math.max(0.25, Math.abs(anim.mouthSmile)), 1);
    mouthSmileLine.rotation.z = anim.mouthSmile >= 0 ? Math.PI * 1.14 : Math.PI * 0.14;
    mouthSmileLine.position.y = anim.mouthSmile >= 0 ? 0.004 : -0.006;

    // Breathing + Posture + Head Tracking
    const breath = Math.sin(anim.time * 1.9);
    const speechBob = speechFrame?.isSpeaking ? Math.sin(anim.time * 7.2) * (0.012 + openAmt * 0.022) : 0;
    const celebrateHop = anim.celebrateTimer > 0 ? Math.abs(Math.sin(anim.celebrateTimer * 9)) * 0.03 : 0;
    const greetBow = anim.greetTimer > 0 ? Math.sin((1 - anim.greetTimer / 1.4) * Math.PI) * 0.12 : 0;

    hips.position.y = 0.88 + breath * 0.009 + celebrateHop;
    spine.rotation.x = breath * 0.018 + (mode === 'listening' ? 0.055 : 0) + greetBow;
    spine.rotation.y = Math.sin(anim.time * 0.55) * 0.03 + cursorX * 0.05;
    spine.rotation.z = Math.cos(anim.time * 0.45) * 0.02;

    const targetYaw = preset.headYaw + cursorX * 0.15 + Math.sin(anim.time * 0.72) * 0.04;
    const targetPitch = preset.headPitch + cursorY * 0.08 + speechBob + greetBow * 0.5;
    const targetRoll = preset.headRoll + Math.sin(anim.time * 0.52) * 0.025;

    anim.headYaw = damp(anim.headYaw, targetYaw, 6, dt);
    anim.headPitch = damp(anim.headPitch, targetPitch, 7, dt);
    anim.headRoll = damp(anim.headRoll, targetRoll, 6, dt);
    headPivot.rotation.set(anim.headPitch, anim.headYaw, anim.headRoll);

    // Subtle expressive cat ear twitches + ahoge bounce
    const earTwitch = mode === 'listening' || mode === 'surprised' ? Math.sin(anim.time * 9) * 0.06 : Math.sin(anim.time * 1.6) * 0.025;
    earGroupL.rotation.z = 0.58 + earTwitch;
    earGroupR.rotation.z = -0.58 - earTwitch * 0.7;
    ahogePivot.rotation.z = Math.sin(anim.time * 2.4) * 0.07 - anim.headRoll * 0.5;

    // Articulated Arms
    const wavePhase = anim.greetTimer > 0 ? Math.sin(anim.time * 11) * 0.34 : 0;
    let rShoulderX = -0.1;
    let rShoulderZ = -0.14;
    let rElbowX = -0.35;
    let lShoulderX = -0.1;
    let lShoulderZ = 0.14;
    let lElbowX = -0.35;

    if (anim.greetTimer > 0) {
      rShoulderX = -1.25;
      rShoulderZ = -0.55 + wavePhase;
      rElbowX = -1.15;
    } else if (anim.celebrateTimer > 0) {
      rShoulderX = -0.95;
      rShoulderZ = -0.45;
      rElbowX = -0.95;
      lShoulderX = -0.95;
      lShoulderZ = 0.45;
      lElbowX = -0.95;
    } else if (mode === 'thinking') {
      rShoulderX = -0.68;
      rShoulderZ = 0.16;
      rElbowX = -1.55;
      lShoulderZ = 0.12;
      lElbowX = -0.35;
    } else if (mode === 'listening') {
      rShoulderX = -0.24;
      rShoulderZ = -0.16;
      rElbowX = -0.62;
    } else if (speechFrame?.isSpeaking) {
      const gWave = Math.sin(anim.time * 3.4) * (0.1 + openAmt * 0.14);
      rShoulderX = -0.32 + gWave;
      rShoulderZ = -0.2;
      rElbowX = -0.82 - openAmt * 0.22;
      lShoulderX = -0.22 - gWave * 0.7;
      lShoulderZ = 0.18;
      lElbowX = -0.6;
    } else {
      rShoulderZ = -0.13 + breath * 0.015;
      lShoulderZ = 0.13 - breath * 0.015;
    }

    rightArm.shoulder.rotation.x = damp(rightArm.shoulder.rotation.x, rShoulderX, 7, dt);
    rightArm.shoulder.rotation.z = damp(rightArm.shoulder.rotation.z, rShoulderZ, 7, dt);
    rightArm.elbow.rotation.x = damp(rightArm.elbow.rotation.x, rElbowX, 8, dt);

    leftArm.shoulder.rotation.x = damp(leftArm.shoulder.rotation.x, lShoulderX, 7, dt);
    leftArm.shoulder.rotation.z = damp(leftArm.shoulder.rotation.z, lShoulderZ, 7, dt);
    leftArm.elbow.rotation.x = damp(leftArm.elbow.rotation.x, lElbowX, 8, dt);

    // Bob Hair Spring Sway
    const headVelYaw = (anim.headYaw - anim.prevHeadYaw) / Math.max(dt, 0.008);
    anim.prevHeadYaw = anim.headYaw;

    if (!lowPower) {
      [bobL, bobR].forEach((bob) => {
        const breeze = Math.sin(anim.time * 1.9 + bob.sign) * 0.03;
        const targetZ = breeze - headVelYaw * 0.025;
        const forceZ = (targetZ - bob.springZ) * 52;
        bob.velZ = (bob.velZ + forceZ * dt) * Math.exp(-6.0 * dt);
        bob.springZ = THREE.MathUtils.clamp(bob.springZ + bob.velZ * dt, -0.28, 0.28);
        bob.pivot.rotation.z = bob.springZ;
      });
    }

    // Holographic Halo Motion
    backHaloGroup.position.y = 1.31 + breath * 0.015;
    haloOuter.rotation.z += dt * preset.coreSpeed * 0.45;
    haloInner.rotation.z -= dt * preset.coreSpeed * 0.72;
    backHaloGroup.rotation.y = Math.sin(anim.time * 0.6) * 0.12;
    shards.forEach((sh, i) => {
      sh.rotation.y += dt * 1.4;
      const orbAngle = (i / shards.length) * Math.PI * 2 + anim.time * preset.coreSpeed * 0.5;
      sh.position.set(Math.cos(orbAngle) * 0.36, Math.sin(orbAngle) * 0.36, 0);
    });
    neonPrimaryMat.emissiveIntensity = 1.2 + Math.sin(anim.time * (speechFrame?.isSpeaking ? 11 : 3)) * 0.3;
  }

  return {
    root,
    update,
    triggerGreeting: () => {
      anim.greetTimer = 1.4;
    },
    triggerCelebrate: () => {
      anim.celebrateTimer = 1.3;
    },
    dispose: () => {
      disposables.forEach((item) => item?.dispose?.());
    },
  };
}

/**
 * Wraps an optional loaded @pixiv/three-vrm VRM instance into the exact same controller contract.
 */
export function createVrmCompanionAdapter(vrm) {
  const root = vrm.scene;
  const anim = { time: 0, nextBlinkAt: 2.0, blinkProg: 0, isBlinking: false, greetTimer: 0 };
  const lookTarget = new THREE.Object3D();

  if (vrm.lookAt) {
    vrm.lookAt.target = lookTarget;
  }

  function setExpr(name, value) {
    try {
      vrm.expressionManager?.setValue(name, THREE.MathUtils.clamp(value, 0, 1));
    } catch {
      // Expression may not exist on all custom VRMs
    }
  }

  function update(dt, state) {
    const { speechFrame, cursorX = 0, cursorY = 0, mode = 'neutral' } = state;
    anim.time += dt;
    if (anim.greetTimer > 0) anim.greetTimer = Math.max(0, anim.greetTimer - dt);

    setExpr('happy', mode === 'happy' ? 0.85 : mode === 'excited' ? 1.0 : mode === 'listening' ? 0.25 : 0);
    setExpr('sad', mode === 'sad' ? 0.8 : 0);
    setExpr('surprised', mode === 'surprised' ? 0.9 : 0);
    setExpr('angry', mode === 'confused' ? 0.35 : 0);
    setExpr('relaxed', mode === 'thinking' ? 0.55 : mode === 'neutral' ? 0.2 : 0);

    if (!anim.isBlinking && anim.time >= anim.nextBlinkAt) {
      anim.isBlinking = true;
      anim.blinkProg = 0;
      anim.nextBlinkAt = anim.time + 2.6 + Math.random() * 3.0;
    }
    let blinkVal = 0;
    if (anim.isBlinking) {
      anim.blinkProg += dt * 7.5;
      if (anim.blinkProg >= Math.PI) anim.isBlinking = false;
      else blinkVal = Math.sin(anim.blinkProg);
    }
    setExpr('blink', blinkVal);

    const open = speechFrame?.isSpeaking ? speechFrame.mouthOpen : 0;
    setExpr('aa', open * 0.9);
    setExpr('ih', open * 0.35 * ((speechFrame?.mouthWidth || 1) - 0.8));
    setExpr('ou', open * 0.25);

    const headBone = vrm.humanoid?.getNormalizedBoneNode('head');
    const spineBone = vrm.humanoid?.getNormalizedBoneNode('spine');
    if (spineBone) spineBone.rotation.x = Math.sin(anim.time * 1.8) * 0.02;
    if (headBone) {
      headBone.rotation.y = THREE.MathUtils.lerp(headBone.rotation.y, cursorX * 0.18, 1 - Math.exp(-6 * dt));
      headBone.rotation.x = THREE.MathUtils.lerp(
        headBone.rotation.x,
        (mode === 'thinking' ? -0.1 : cursorY * 0.1) + Math.sin(anim.time * 1.4) * 0.02,
        1 - Math.exp(-6 * dt),
      );
    }

    lookTarget.position.set(cursorX * 0.6, 1.42 - cursorY * 0.4, 1.5);
    vrm.update(dt);
  }

  return {
    root,
    update,
    triggerGreeting: () => {
      anim.greetTimer = 1.4;
    },
    triggerCelebrate: () => {},
    dispose: () => {
      root.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => m.dispose?.());
        }
      });
    },
  };
}
