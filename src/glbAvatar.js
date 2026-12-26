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

/**
 * Loads a rigged or static .glb / .gltf Ultraman 3D model, auto-normalizes scale & grounding,
 * enables shadows, and auto-binds humanoid skeleton bones (Source bip_*, Mixamo, VRM, Blender,
 * Sketchfab, Tripo, Meshy) using rig-agnostic model-space vector retargeting!
 */
export async function loadCustomUltramanGLB(url) {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(url);
  const root = gltf.scene || gltf.scenes[0];
  if (!root) {
    throw new Error('GLB 文件中未找到有效 3D 场景');
  }

  // Wrap root inside a clean identity wrapper at origin
  const wrapper = new THREE.Group();
  wrapper.add(root);

  // Normalize scale to match Ultraman Dyna's hero height in arena units
  wrapper.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  box.getSize(size);

  const height = Math.max(0.001, size.y);
  const scale = TARGET_HERO_HEIGHT / height;
  root.scale.multiplyScalar(scale);

  // Re-center X/Z and place feet flush on y = 0
  wrapper.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(root);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);
  root.position.x -= scaledCenter.x;
  root.position.z -= scaledCenter.z;
  root.position.y -= scaledBox.min.y;

  // Enable shadows and collect all skeleton bones
  const bones = [];
  root.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => {
          m.needsUpdate = true;
        });
      }
    }
    if (obj.isBone) {
      bones.push(obj);
    }
  });

  // Auto-detect humanoid bones (including Source/Sketchfab bip_*_N, Mixamo, VRM, Blender)
  const rig = {
    hips: findBoneByPatterns(bones, [
      /bip[_.\-\s]?pelvis/i,
      /hips/i,
      /pelvis/i,
      /root[_.\-\s]?bone/i,
    ]),
    spine1: findBoneByPatterns(bones, [
      /bip[_.\-\s]?spine[_.\-\s]?1/i,
      /spine1/i,
      /spine$/i,
    ]),
    spine2: findBoneByPatterns(bones, [
      /bip[_.\-\s]?spine[_.\-\s]?2/i,
      /spine2/i,
      /upperchest/i,
      /chest/i,
      /spine[_.\-\s]?1/i,
    ]),
    head: findBoneByPatterns(bones, [
      /bip[_.\-\s]?head/i,
      /\bhead\b/i,
      /head(_\d+)?$/i,
      /bip[_.\-\s]?neck/i,
    ]),
    leftCollar: findBoneByPatterns(bones, [
      /bip[_.\-\s]?collar[_.\-\s]?l/i,
      /left[_.\-\s]?shoulder/i,
      /clavicle[_.\-\s]?l/i,
    ]),
    rightCollar: findBoneByPatterns(bones, [
      /bip[_.\-\s]?collar[_.\-\s]?r/i,
      /right[_.\-\s]?shoulder/i,
      /clavicle[_.\-\s]?r/i,
    ]),
    leftArm: findBoneByPatterns(bones, [
      /bip[_.\-\s]?upperarm[_.\-\s]?l/i,
      /mixamorig.*leftarm$/i,
      /left[_.\-\s]?upper[_.\-\s]?arm/i,
      /upperarm[_.\-\s]?l/i,
      /left[_.\-\s]?arm/i,
      /arm[_.\-\s]?l/i,
    ]),
    leftForeArm: findBoneByPatterns(bones, [
      /bip[_.\-\s]?lowerarm[_.\-\s]?l/i,
      /mixamorig.*leftforearm$/i,
      /left[_.\-\s]?lower[_.\-\s]?arm/i,
      /lowerarm[_.\-\s]?l/i,
      /left[_.\-\s]?forearm/i,
      /forearm[_.\-\s]?l/i,
    ]),
    leftHand: findBoneByPatterns(bones, [
      /bip[_.\-\s]?hand[_.\-\s]?l/i,
      /mixamorig.*lefthand$/i,
      /left[_.\-\s]?hand/i,
      /hand[_.\-\s]?l/i,
    ]),
    rightArm: findBoneByPatterns(bones, [
      /bip[_.\-\s]?upperarm[_.\-\s]?r/i,
      /mixamorig.*rightarm$/i,
      /right[_.\-\s]?upper[_.\-\s]?arm/i,
      /upperarm[_.\-\s]?r/i,
      /right[_.\-\s]?arm/i,
      /arm[_.\-\s]?r/i,
    ]),
    rightForeArm: findBoneByPatterns(bones, [
      /bip[_.\-\s]?lowerarm[_.\-\s]?r/i,
      /mixamorig.*rightforearm$/i,
      /right[_.\-\s]?lower[_.\-\s]?arm/i,
      /lowerarm[_.\-\s]?r/i,
      /right[_.\-\s]?forearm/i,
      /forearm[_.\-\s]?r/i,
    ]),
    rightHand: findBoneByPatterns(bones, [
      /bip[_.\-\s]?hand[_.\-\s]?r/i,
      /mixamorig.*righthand$/i,
      /right[_.\-\s]?hand/i,
      /hand[_.\-\s]?r/i,
    ]),
    leftUpLeg: findBoneByPatterns(bones, [
      /bip[_.\-\s]?hip[_.\-\s]?l/i,
      /mixamorig.*leftupleg$/i,
      /left[_.\-\s]?upper[_.\-\s]?leg/i,
      /thigh[_.\-\s]?l/i,
      /left[_.\-\s]?thigh/i,
    ]),
    leftLeg: findBoneByPatterns(bones, [
      /bip[_.\-\s]?knee[_.\-\s]?l/i,
      /mixamorig.*leftleg$/i,
      /left[_.\-\s]?lower[_.\-\s]?leg/i,
      /shin[_.\-\s]?l/i,
      /calf[_.\-\s]?l/i,
    ]),
    leftFoot: findBoneByPatterns(bones, [
      /bip[_.\-\s]?foot[_.\-\s]?l/i,
      /left[_.\-\s]?foot/i,
      /foot[_.\-\s]?l/i,
    ]),
    rightUpLeg: findBoneByPatterns(bones, [
      /bip[_.\-\s]?hip[_.\-\s]?r/i,
      /mixamorig.*rightupleg$/i,
      /right[_.\-\s]?upper[_.\-\s]?leg/i,
      /thigh[_.\-\s]?r/i,
      /right[_.\-\s]?thigh/i,
    ]),
    rightLeg: findBoneByPatterns(bones, [
      /bip[_.\-\s]?knee[_.\-\s]?r/i,
      /mixamorig.*rightleg$/i,
      /right[_.\-\s]?lower[_.\-\s]?leg/i,
      /shin[_.\-\s]?r/i,
      /calf[_.\-\s]?r/i,
    ]),
    rightFoot: findBoneByPatterns(bones, [
      /bip[_.\-\s]?foot[_.\-\s]?r/i,
      /right[_.\-\s]?foot/i,
      /foot[_.\-\s]?r/i,
    ]),
  };

  // Precompute rest-pose world quaternions AND exact bone direction vectors in wrapper space!
  // Because wrapper is at identity (0,0,0) with no rotation, world == model-local space right now.
  wrapper.updateMatrixWorld(true);
  const restWorldQuats = {};
  const restDirs = {};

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

  const hasRig = Boolean(rig.leftArm && rig.rightArm);
  const mixer = gltf.animations && gltf.animations.length > 0 ? new THREE.AnimationMixer(root) : null;

  return {
    wrapper,
    root,
    rig,
    restWorldQuats,
    restDirs,
    hasRig,
    boneCount: bones.length,
    mixer,
    animations: gltf.animations || [],
  };
}

/**
 * Rig-agnostic helper: rotates a spine/head/pelvis bone by an Euler angle expressed in
 * Ultraman's clean character-local space (+X left, +Y up, +Z forward), regardless of the
 * GLB bone's internal rest-axis conventions!
 */
export function rotateRigBone(glb, key, rx, ry, rz, alpha) {
  const bone = glb.rig[key];
  const restW = glb.restWorldQuats[key];
  if (!bone || !restW || !bone.parent) return;

  // Compute model-wrapper's current world rotation so we can stay strictly in wrapper space
  const wrapperW = new THREE.Quaternion();
  glb.wrapper.getWorldQuaternion(wrapperW);

  _euler.set(rx, ry, rz, 'YXZ');
  _qDelta.setFromEuler(_euler);

  // Desired orientation in world = wrapperW * qDelta * restW
  _qDesiredWorld.copy(wrapperW).multiply(_qDelta).multiply(restW);

  bone.parent.updateMatrixWorld(true);
  bone.parent.getWorldQuaternion(_qParentWorld);
  _qParentInv.copy(_qParentWorld).invert();

  _qTargetLocal.copy(_qParentInv).multiply(_qDesiredWorld);
  bone.quaternion.slerp(_qTargetLocal, alpha);
  bone.updateMatrixWorld(true);
}

/**
 * Rig-agnostic helper: aims ANY limb bone (T-pose, A-pose, bip_*, Mixamo, Blender) so that
 * its length vector points exactly along targetDir (dx, dy, dz) in Ultraman's model space
 * (+X left, +Y up, +Z forward toward Kaiju)!
 */
export function aimRigLimb(glb, key, dx, dy, dz, alpha, twistRad = 0) {
  const bone = glb.rig[key];
  const restW = glb.restWorldQuats[key];
  const restDir = glb.restDirs[key];
  if (!bone || !restW || !restDir || !bone.parent) return;

  _vTarget.set(dx, dy, dz);
  if (_vTarget.lengthSq() < 1e-6) return;
  _vTarget.normalize();

  // Minimum-arc quaternion rotating restDir -> _vTarget in character-local space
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
}
