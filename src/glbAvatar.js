import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const TARGET_HERO_HEIGHT = 7.6;

function findBoneByPatterns(bones, patterns) {
  for (const regex of patterns) {
    const found = bones.find((b) => regex.test(b.name));
    if (found) return found;
  }
  return null;
}

const _qDelta = new THREE.Quaternion();
const _qDesiredWorld = new THREE.Quaternion();
const _qParentWorld = new THREE.Quaternion();
const _qParentInv = new THREE.Quaternion();
const _qTargetLocal = new THREE.Quaternion();
const _qTwist = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _vTarget = new THREE.Vector3();

function detectSkeletonRig(bones) {
  const rig = {
    hips: findBoneByPatterns(bones, [
      /bip[_.\-\s]?pelvis/i,
      /bip001[_\s]?pelvis/i,
      /^koshi(_\d+)?$/i,
      /mixamorig.*hips(_\d+)?$/i,
      /hips/i,
      /pelvis/i,
      /root[_.\-\s]?bone/i,
    ]),
    spine1: findBoneByPatterns(bones, [
      /bip[_.\-\s]?spine[_.\-\s]?1/i,
      /bip001[_\s]?spine1(_\d+)?$/i,
      /^hara(_\d+)?$/i,
      /mixamorig.*spine1(_\d+)?$/i,
      /spine1(_\d+)?$/i,
      /bip001[_\s]?spine(_\d+)?$/i,
      /spine(_\d+)?$/i,
    ]),
    spine2: findBoneByPatterns(bones, [
      /bip[_.\-\s]?spine[_.\-\s]?2/i,
      /bip001[_\s]?spine2(_\d+)?$/i,
      /^mune(_\d+)?$/i,
      /mixamorig.*spine2(_\d+)?$/i,
      /spine2(_\d+)?$/i,
      /upperchest/i,
      /chest/i,
    ]),
    neck: findBoneByPatterns(bones, [
      /bip[_.\-\s]?neck/i,
      /bip001[_\s]?neck/i,
      /^kubi(_\d+)?$/i,
      /mixamorig.*neck(_\d+)?$/i,
      /\bneck\b/i,
    ]),
    head: findBoneByPatterns(bones, [
      /bip[_.\-\s]?head/i,
      /bip001[_\s]?head/i,
      /^atama(_\d+)?$/i,
      /mixamorig.*head(_\d+)?$/i,
      /^head(_\d+)?$/i,
      /\bhead\b/i,
      /bip[_.\-\s]?neck/i,
    ]),
    jaw: findBoneByPatterns(bones, [
      /^ago(_\d+)?$/i,
      /\bjaw\b/i,
    ]),
    leftCollar: findBoneByPatterns(bones, [
      /bip[_.\-\s]?collar[_.\-\s]?l/i,
      /bip001[_\s]?l[_\s]?clavicle/i,
      /^l_mune(_\d+)?$/i,
      /mixamorig.*leftshoulder(_\d+)?$/i,
      /left[_.\-\s]?shoulder/i,
      /clavicle[_.\-\s]?l/i,
    ]),
    rightCollar: findBoneByPatterns(bones, [
      /bip[_.\-\s]?collar[_.\-\s]?r/i,
      /bip001[_\s]?r[_\s]?clavicle/i,
      /^r_mune(_\d+)?$/i,
      /mixamorig.*rightshoulder(_\d+)?$/i,
      /right[_.\-\s]?shoulder/i,
      /clavicle[_.\-\s]?r/i,
    ]),
    leftArm: findBoneByPatterns(bones, [
      /bip[_.\-\s]?upperarm[_.\-\s]?l/i,
      /bip001[_\s]?l[_\s]?upperarm/i,
      /^l_zyouwan(_\d+)?$/i,
      /mixamorig.*leftarm(_\d+)?$/i,
      /left[_.\-\s]?upper[_.\-\s]?arm/i,
      /upperarm[_.\-\s]?l/i,
      /left[_.\-\s]?arm/i,
      /arm[_.\-\s]?l/i,
    ]),
    leftForeArm: findBoneByPatterns(bones, [
      /bip[_.\-\s]?lowerarm[_.\-\s]?l/i,
      /bip001[_\s]?l[_\s]?forearm/i,
      /^l_ude(_\d+)?$/i,
      /mixamorig.*leftforearm(_\d+)?$/i,
      /left[_.\-\s]?lower[_.\-\s]?arm/i,
      /lowerarm[_.\-\s]?l/i,
      /left[_.\-\s]?forearm/i,
      /forearm[_.\-\s]?l/i,
    ]),
    leftHand: findBoneByPatterns(bones, [
      /bip[_.\-\s]?hand[_.\-\s]?l/i,
      /bip001[_\s]?l[_\s]?hand/i,
      /^l_te(_\d+)?$/i,
      /mixamorig.*lefthand(_\d+)?$/i,
      /left[_.\-\s]?hand/i,
      /hand[_.\-\s]?l/i,
    ]),
    rightArm: findBoneByPatterns(bones, [
      /bip[_.\-\s]?upperarm[_.\-\s]?r/i,
      /bip001[_\s]?r[_\s]?upperarm/i,
      /^r_zyouwan(_\d+)?$/i,
      /mixamorig.*rightarm(_\d+)?$/i,
      /right[_.\-\s]?upper[_.\-\s]?arm/i,
      /upperarm[_.\-\s]?r/i,
      /right[_.\-\s]?arm/i,
      /arm[_.\-\s]?r/i,
    ]),
    rightForeArm: findBoneByPatterns(bones, [
      /bip[_.\-\s]?lowerarm[_.\-\s]?r/i,
      /bip001[_\s]?r[_\s]?forearm/i,
      /^r_ude(_\d+)?$/i,
      /mixamorig.*rightforearm(_\d+)?$/i,
      /right[_.\-\s]?lower[_.\-\s]?arm/i,
      /lowerarm[_.\-\s]?r/i,
      /right[_.\-\s]?forearm/i,
      /forearm[_.\-\s]?r/i,
    ]),
    rightHand: findBoneByPatterns(bones, [
      /bip[_.\-\s]?hand[_.\-\s]?r/i,
      /bip001[_\s]?r[_\s]?hand/i,
      /^r_te(_\d+)?$/i,
      /mixamorig.*righthand(_\d+)?$/i,
      /right[_.\-\s]?hand/i,
      /hand[_.\-\s]?r/i,
    ]),
    leftUpLeg: findBoneByPatterns(bones, [
      /bip[_.\-\s]?hip[_.\-\s]?l/i,
      /bip001[_\s]?l[_\s]?thigh/i,
      /^l_momo(_\d+)?$/i,
      /^l_thigh(_\d+)?$/i,
      /mixamorig.*leftupleg(_\d+)?$/i,
      /left[_.\-\s]?upper[_.\-\s]?leg/i,
      /thigh[_.\-\s]?l/i,
      /left[_.\-\s]?thigh/i,
    ]),
    leftLeg: findBoneByPatterns(bones, [
      /bip[_.\-\s]?knee[_.\-\s]?l/i,
      /bip001[_\s]?l[_\s]?calf/i,
      /^l_sune(_\d+)?$/i,
      /^l_leg(_\d+)?$/i,
      /mixamorig.*leftleg(_\d+)?$/i,
      /left[_.\-\s]?lower[_.\-\s]?leg/i,
      /shin[_.\-\s]?l/i,
      /calf[_.\-\s]?l/i,
    ]),
    leftFoot: findBoneByPatterns(bones, [
      /bip[_.\-\s]?foot[_.\-\s]?l/i,
      /bip001[_\s]?l[_\s]?foot/i,
      /^l_ashi(_\d+)?$/i,
      /^l_foot(_\d+)?$/i,
      /mixamorig.*leftfoot(_\d+)?$/i,
      /left[_.\-\s]?foot/i,
      /foot[_.\-\s]?l/i,
    ]),
    rightUpLeg: findBoneByPatterns(bones, [
      /bip[_.\-\s]?hip[_.\-\s]?r/i,
      /bip001[_\s]?r[_\s]?thigh/i,
      /^r_momo(_\d+)?$/i,
      /^r_thigh(_\d+)?$/i,
      /mixamorig.*rightupleg(_\d+)?$/i,
      /right[_.\-\s]?upper[_.\-\s]?leg/i,
      /thigh[_.\-\s]?r/i,
      /right[_.\-\s]?thigh/i,
    ]),
    rightLeg: findBoneByPatterns(bones, [
      /bip[_.\-\s]?knee[_.\-\s]?r/i,
      /bip001[_\s]?r[_\s]?calf/i,
      /^r_sune(_\d+)?$/i,
      /^r_leg(_\d+)?$/i,
      /mixamorig.*rightleg(_\d+)?$/i,
      /right[_.\-\s]?lower[_.\-\s]?leg/i,
      /shin[_.\-\s]?r/i,
      /calf[_.\-\s]?r/i,
    ]),
    rightFoot: findBoneByPatterns(bones, [
      /bip[_.\-\s]?foot[_.\-\s]?r/i,
      /bip001[_\s]?r[_\s]?foot/i,
      /^r_ashi(_\d+)?$/i,
      /^r_foot(_\d+)?$/i,
      /mixamorig.*rightfoot(_\d+)?$/i,
      /right[_.\-\s]?foot/i,
      /foot[_.\-\s]?r/i,
    ]),
    // Kaiju-specific articulated bones (Five King wings/pincers, Gomora/Five King tails & mouth nodes)
    leftWing: findBoneByPatterns(bones, [/^l_wing0?1(_\d+)?$/i]),
    rightWing: findBoneByPatterns(bones, [/^r_wing0?1(_\d+)?$/i]),
    leftWingMid: findBoneByPatterns(bones, [/^l_wing0?2(_\d+)?$/i]),
    rightWingMid: findBoneByPatterns(bones, [/^r_wing0?2(_\d+)?$/i]),
    leftPincer: findBoneByPatterns(bones, [/^l_hasami(_\d+)?$/i]),
    rightPincer: findBoneByPatterns(bones, [/^r_hasami(_\d+)?$/i]),
    mouthPoint: findBoneByPatterns(bones, [/^eff_kuchi(_\d+)?$/i, /gomo_ii_ef_null01(?!_end)/i]),
  };

  // Collect ordered multi-segment tail bones (SHIPPO1..7)
  const tailBones = bones
    .filter((b) => /^shippo\d+(_\d+)?$/i.test(b.name) && !/_end/i.test(b.name))
    .sort((a, b) => {
      const na = parseInt(a.name.match(/^shippo(\d+)/i)?.[1] || '0', 10);
      const nb = parseInt(b.name.match(/^shippo(\d+)/i)?.[1] || '0', 10);
      return na - nb;
    });

  // Detect sibling twist / helper bones (e.g. 3dsMax Bip001 UpArmTwist / ForeTwist / ThighTwist / CalfTwist)
  // that are parented as SIBLINGS of UpperArm/Forearm/Thigh/Calf instead of children!
  // Without rotating them in lockstep, limb skin stretches & splits into an extra segment.
  const findFollowers = (patterns) =>
    bones.filter((b) => patterns.some((re) => re.test(b.name)));

  const rigFollowers = {
    leftArm: findFollowers([/bip001[_\s]?l[_\s]?uparmtwist(_\d+)?$/i]),
    rightArm: findFollowers([/bip001[_\s]?r[_\s]?uparmtwist(_\d+)?$/i]),
    leftForeArm: findFollowers([/bip001[_\s]?l[_\s]?foretwist(_\d+)?$/i]),
    rightForeArm: findFollowers([/bip001[_\s]?r[_\s]?foretwist(_\d+)?$/i]),
    leftUpLeg: findFollowers([/bip001[_\s]?l[_\s]?thightwist(_\d+)?$/i]),
    rightUpLeg: findFollowers([/bip001[_\s]?r[_\s]?thightwist(_\d+)?$/i]),
    leftLeg: findFollowers([/bip001[_\s]?l[_\s]?calftwist(_\d+)?$/i]),
    rightLeg: findFollowers([/bip001[_\s]?r[_\s]?calftwist(_\d+)?$/i]),
  };

  return { rig, rigFollowers, tailBones };
}

/**
 * Loads ANY rigged or static .glb / .gltf hero or kaiju model, strips unwanted detached prop meshes,
 * auto-aligns facing direction (+Z forward, leftArm on +X), normalizes height & grounding,
 * and auto-binds humanoid/kaiju skeletons (Source bip_*, 3dsMax Bip001, Mixamo, Bandai Japanese
 * romanized KOSHI/MUNE/ZYOUWAN/UDE/MOMO/SHIPPO/WING) using rig-agnostic vector retargeting!
 */
export async function loadCustomGLB(url, options = {}) {
  const { targetHeight = TARGET_HERO_HEIGHT, stripMeshPatterns = [] } = options;
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(url);
  const root = gltf.scene || gltf.scenes[0];
  if (!root) {
    throw new Error('GLB 文件中未找到有效 3D 场景');
  }

  // Strip optional detached prop meshes (e.g. Ginga's floating spear) BEFORE computing bounding box!
  if (stripMeshPatterns.length > 0) {
    const toRemove = [];
    root.traverse((obj) => {
      if (obj.isMesh && stripMeshPatterns.some((re) => re.test(obj.name || ''))) {
        toRemove.push(obj);
      }
    });
    for (const mesh of toRemove) {
      mesh.parent?.remove(mesh);
    }
  }

  // Wrap root inside orientGroup -> wrapper so facing-alignment never collides with root's own bind rotation
  const wrapper = new THREE.Group();
  const orientGroup = new THREE.Group();
  orientGroup.add(root);
  wrapper.add(orientGroup);

  // Collect bones & materials, enable shadows
  const bones = [];
  const materialSet = new Set();
  root.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = false; // Prevent skinned meshes from popping when bones move far from bind box
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => {
          m.needsUpdate = true;
          materialSet.add(m);
        });
      }
    }
    if (obj.isBone) {
      bones.push(obj);
    }
  });

  const { rig, rigFollowers, tailBones } = detectSkeletonRig(bones);

  // Auto-align character facing to +Z (leftArm at +X, rightArm at -X) so back-facing exports (e.g. Ginga) turn cleanly!
  wrapper.updateMatrixWorld(true);
  if (rig.leftArm && rig.rightArm) {
    const lPos = new THREE.Vector3();
    const rPos = new THREE.Vector3();
    rig.leftArm.getWorldPosition(lPos);
    rig.rightArm.getWorldPosition(rPos);
    const dx = lPos.x - rPos.x;
    const dz = lPos.z - rPos.z;
    if (dx * dx + dz * dz > 1e-6) {
      const rawAngle = Math.atan2(dz, dx);
      if (Math.abs(rawAngle) > 0.35) {
        const snapped = Math.round(rawAngle / (Math.PI / 2)) * (Math.PI / 2);
        orientGroup.rotation.y += snapped;
      }
    }
  }

  // Normalize scale to target arena height (compute box strictly from visible meshes)
  wrapper.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(orientGroup);
  const size = new THREE.Vector3();
  box.getSize(size);

  const height = Math.max(0.001, size.y);
  const scale = targetHeight / height;
  orientGroup.scale.multiplyScalar(scale);

  // Re-center X/Z and place feet flush on y = 0
  wrapper.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(orientGroup);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);
  orientGroup.position.x -= scaledCenter.x;
  orientGroup.position.z -= scaledCenter.z;
  orientGroup.position.y -= scaledBox.min.y;

  // Precompute rest-pose world quaternions AND exact bone direction vectors in wrapper space!
  wrapper.updateMatrixWorld(true);
  const restWorldQuats = {};
  const followerRestQuats = new Map();
  const restDirs = {};
  const tailRestQuats = [];

  const boneChildPairs = [
    ['leftArm', 'leftForeArm', new THREE.Vector3(1, 0, 0)],
    ['leftForeArm', 'leftHand', new THREE.Vector3(1, 0, 0)],
    ['rightArm', 'rightForeArm', new THREE.Vector3(-1, 0, 0)],
    ['rightForeArm', 'rightHand', new THREE.Vector3(-1, 0, 0)],
    ['leftUpLeg', 'leftLeg', new THREE.Vector3(0, -1, 0)],
    ['leftLeg', 'leftFoot', new THREE.Vector3(0, -1, 0)],
    ['rightUpLeg', 'rightLeg', new THREE.Vector3(0, -1, 0)],
    ['rightLeg', 'rightFoot', new THREE.Vector3(0, -1, 0)],
  ];

  Object.entries(rig).forEach(([key, bone]) => {
    if (bone) {
      const wq = new THREE.Quaternion();
      bone.getWorldQuaternion(wq);
      restWorldQuats[key] = wq;
    }
  });

  Object.values(rigFollowers).forEach((list) => {
    list.forEach((bone) => {
      const wq = new THREE.Quaternion();
      bone.getWorldQuaternion(wq);
      followerRestQuats.set(bone, wq);
    });
  });

  tailBones.forEach((bone) => {
    const wq = new THREE.Quaternion();
    bone.getWorldQuaternion(wq);
    tailRestQuats.push(wq);
  });

  boneChildPairs.forEach(([parentKey, childKey, fallbackDir]) => {
    const pBone = rig[parentKey];
    const cBone = rig[childKey];
    if (!pBone) return;
    if (cBone) {
      const pPos = new THREE.Vector3();
      const cPos = new THREE.Vector3();
      pBone.getWorldPosition(pPos);
      cBone.getWorldPosition(cPos);
      const d = cPos.sub(pPos);
      restDirs[parentKey] = d.lengthSq() > 1e-6 ? d.normalize() : fallbackDir.clone();
    } else {
      restDirs[parentKey] = fallbackDir.clone();
    }
  });

  // Record original emissive properties for clean hit-flash & regen glow restoration
  const materials = Array.from(materialSet).map((mat) => ({
    mat,
    origEmissive: mat.emissive ? mat.emissive.clone() : null,
    origEmissiveIntensity: typeof mat.emissiveIntensity === 'number' ? mat.emissiveIntensity : 1,
  }));

  const hasRig = Boolean(rig.leftArm && rig.rightArm);
  const mixer = gltf.animations && gltf.animations.length > 0 ? new THREE.AnimationMixer(root) : null;

  return {
    wrapper,
    root,
    rig,
    rigFollowers,
    followerRestQuats,
    tailBones,
    tailRestQuats,
    restWorldQuats,
    restDirs,
    materials,
    hasRig,
    boneCount: bones.length,
    mixer,
    animations: gltf.animations || [],
  };
}

export async function loadCustomUltramanGLB(url, options = {}) {
  return loadCustomGLB(url, { targetHeight: TARGET_HERO_HEIGHT, ...options });
}

/**
 * Rig-agnostic helper: rotates a spine/head/jaw/wing/pincer bone by an Euler angle expressed in
 * character-local space (+X left, +Y up, +Z forward), regardless of the GLB's internal bone axes!
 */
export function rotateRigBone(glb, key, rx, ry, rz, alpha) {
  const bone = glb.rig[key];
  const restW = glb.restWorldQuats[key];
  if (!bone || !restW || !bone.parent) return;

  const wrapperW = new THREE.Quaternion();
  glb.wrapper.getWorldQuaternion(wrapperW);

  _euler.set(rx, ry, rz, 'YXZ');
  _qDelta.setFromEuler(_euler);

  _qDesiredWorld.copy(wrapperW).multiply(_qDelta).multiply(restW);

  bone.parent.updateMatrixWorld(true);
  bone.parent.getWorldQuaternion(_qParentWorld);
  _qParentInv.copy(_qParentWorld).invert();

  _qTargetLocal.copy(_qParentInv).multiply(_qDesiredWorld);
  bone.quaternion.slerp(_qTargetLocal, alpha);
  bone.updateMatrixWorld(true);

  // Sync any sibling twist/helper bones (e.g. Bip001 UpArmTwist / ForeTwist / ThighTwist / CalfTwist) in lockstep!
  const followers = glb.rigFollowers?.[key];
  if (followers && followers.length > 0) {
    for (const fBone of followers) {
      const fRestW = glb.followerRestQuats?.get(fBone);
      if (!fRestW || !fBone.parent) continue;
      _qDesiredWorld.copy(wrapperW).multiply(_qDelta).multiply(fRestW);
      fBone.parent.updateMatrixWorld(true);
      fBone.parent.getWorldQuaternion(_qParentWorld);
      _qParentInv.copy(_qParentWorld).invert();
      _qTargetLocal.copy(_qParentInv).multiply(_qDesiredWorld);
      fBone.quaternion.slerp(_qTargetLocal, alpha);
      fBone.updateMatrixWorld(true);
    }
  }
}

/**
 * Rig-agnostic helper for arbitrary bone + rest world quaternion (used for multi-segment Kaiju tails!)
 */
export function rotateDirectBone(glb, bone, restW, rx, ry, rz, alpha) {
  if (!bone || !restW || !bone.parent) return;
  const wrapperW = new THREE.Quaternion();
  glb.wrapper.getWorldQuaternion(wrapperW);

  _euler.set(rx, ry, rz, 'YXZ');
  _qDelta.setFromEuler(_euler);
  _qDesiredWorld.copy(wrapperW).multiply(_qDelta).multiply(restW);

  bone.parent.updateMatrixWorld(true);
  bone.parent.getWorldQuaternion(_qParentWorld);
  _qParentInv.copy(_qParentWorld).invert();

  _qTargetLocal.copy(_qParentInv).multiply(_qDesiredWorld);
  bone.quaternion.slerp(_qTargetLocal, alpha);
  bone.updateMatrixWorld(true);

  // Sync any sibling twist/helper bones (e.g. Bip001 UpArmTwist / ForeTwist / ThighTwist / CalfTwist) in lockstep!
  const followers = glb.rigFollowers?.[key];
  if (followers && followers.length > 0) {
    for (const fBone of followers) {
      const fRestW = glb.followerRestQuats?.get(fBone);
      if (!fRestW || !fBone.parent) continue;
      _qDesiredWorld.copy(wrapperW).multiply(_qDelta).multiply(fRestW);
      fBone.parent.updateMatrixWorld(true);
      fBone.parent.getWorldQuaternion(_qParentWorld);
      _qParentInv.copy(_qParentWorld).invert();
      _qTargetLocal.copy(_qParentInv).multiply(_qDesiredWorld);
      fBone.quaternion.slerp(_qTargetLocal, alpha);
      fBone.updateMatrixWorld(true);
    }
  }
}

/**
 * Rig-agnostic helper: aims ANY limb bone (T-pose, A-pose, bip_*, Bip001, Mixamo, Japanese ULBAT)
 * so its length vector points along targetDir (dx, dy, dz) in model space (+X left, +Y up, +Z forward)!
 */
export function aimRigLimb(glb, key, dx, dy, dz, alpha, twistRad = 0) {
  const bone = glb.rig[key];
  const restW = glb.restWorldQuats[key];
  const restDir = glb.restDirs[key];
  if (!bone || !restW || !restDir || !bone.parent) return;

  _vTarget.set(dx, dy, dz);
  if (_vTarget.lengthSq() < 1e-6) return;
  _vTarget.normalize();

  _qDelta.setFromUnitVectors(restDir, _vTarget);
  if (Math.abs(twistRad) > 0.001) {
    _qTwist.setFromAxisAngle(_vTarget, twistRad);
    _qDelta.premultiply(_qTwist);
  }

  const wrapperW = new THREE.Quaternion();
  glb.wrapper.getWorldQuaternion(wrapperW);

  _qDesiredWorld.copy(wrapperW).multiply(_qDelta).multiply(restW);

  bone.parent.updateMatrixWorld(true);
  bone.parent.getWorldQuaternion(_qParentWorld);
  _qParentInv.copy(_qParentWorld).invert();

  _qTargetLocal.copy(_qParentInv).multiply(_qDesiredWorld);
  bone.quaternion.slerp(_qTargetLocal, alpha);
  bone.updateMatrixWorld(true);

  // Sync any sibling twist/helper bones (e.g. Bip001 UpArmTwist / ForeTwist / ThighTwist / CalfTwist) in lockstep!
  const followers = glb.rigFollowers?.[key];
  if (followers && followers.length > 0) {
    for (const fBone of followers) {
      const fRestW = glb.followerRestQuats?.get(fBone);
      if (!fRestW || !fBone.parent) continue;
      _qDesiredWorld.copy(wrapperW).multiply(_qDelta).multiply(fRestW);
      fBone.parent.updateMatrixWorld(true);
      fBone.parent.getWorldQuaternion(_qParentWorld);
      _qParentInv.copy(_qParentWorld).invert();
      _qTargetLocal.copy(_qParentInv).multiply(_qDesiredWorld);
      fBone.quaternion.slerp(_qTargetLocal, alpha);
      fBone.updateMatrixWorld(true);
    }
  }
}
