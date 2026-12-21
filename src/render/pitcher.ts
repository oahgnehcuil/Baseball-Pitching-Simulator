import * as THREE from 'three';
import { FT } from '../physics/units';
import { RUBBER_TO_APEX, MOUND_HEIGHT } from '../physics/constants';
import { releaseY, outwardSign } from '../physics/release';
import type { PitchParams } from '../physics/types';
import { toThree } from './field';

/**
 * 簡化投手模型：由「出手點、肩膀、Arm Angle」決定姿勢。
 * 投球手臂為肩膀 → 出手點（手臂角度因此與出手位置一致）；其餘關節為合理的固定比例。
 */
export interface PitcherHandle {
  group: THREE.Group;
  update: (p: PitchParams) => void;
  dispose: () => void;
}

export function createPitcher(): PitcherHandle {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x5b7fb3, roughness: 0.7 });
  const armMat = new THREE.MeshStandardMaterial({ color: 0xffb703, roughness: 0.6 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xe0b394, roughness: 0.8 });
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 12);
  const sph = new THREE.SphereGeometry(1, 16, 12);

  const limbs: { mesh: THREE.Mesh; r: number }[] = [];
  const addLimb = (m: THREE.Material, r: number) => {
    const mesh = new THREE.Mesh(cyl, m);
    group.add(mesh);
    limbs.push({ mesh, r });
    return limbs.length - 1;
  };
  const joints: THREE.Mesh[] = [];
  const addJoint = (m: THREE.Material, r: number) => {
    const mesh = new THREE.Mesh(sph, m);
    mesh.scale.setScalar(r);
    group.add(mesh);
    joints.push(mesh);
    return joints.length - 1;
  };
  // 肢段索引
  const L = {
    torso: addLimb(mat, 0.17), armT: addLimb(armMat, 0.055), foreT: addLimb(armMat, 0.045),
    armG: addLimb(mat, 0.055), foreG: addLimb(mat, 0.045), thighF: addLimb(mat, 0.09), shinF: addLimb(mat, 0.07),
    thighB: addLimb(mat, 0.09), shinB: addLimb(mat, 0.07), shoulders: addLimb(mat, 0.07), hips: addLimb(mat, 0.08),
  };
  const J = { head: addJoint(skinMat, 0.11), handT: addJoint(skinMat, 0.06), handG: addJoint(skinMat, 0.07) };

  const place = (i: number, a: THREE.Vector3, b: THREE.Vector3) => {
    const { mesh, r } = limbs[i];
    const d = b.clone().sub(a);
    const len = d.length();
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.scale.set(r, Math.max(len, 1e-4), r);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  };

  const update = (p: PitchParams) => {
    const out = outwardSign(p.hand);
    const yRel = releaseY(p.extension);
    const S = [out * p.shoulderOffset, yRel + 1.5 * FT, p.shoulderHeight]; // 投球手側肩膀（Statcast）
    const S2 = [S[0] - out * 1.35 * FT, S[1] + 0.1 * FT, S[2] - 0.12 * FT]; // 手套側肩膀
    const C = [(S[0] + S2[0]) / 2, (S[1] + S2[1]) / 2, (S[2] + S2[2]) / 2];
    const hip = [C[0] * 0.5, C[1] + 0.9 * FT, p.shoulderHeight - 1.75 * FT];
    const hipT = [hip[0] + out * 0.3 * FT, hip[1], hip[2]]; // 投球手側髖
    const hipG = [hip[0] - out * 0.3 * FT, hip[1], hip[2]];
    const hand = [p.releaseSide, yRel, p.releaseHeight];
    // 肘：在肩—手連線上略向後/向下偏移
    const el = [(S[0] + hand[0]) / 2, (S[1] + hand[1]) / 2 + 0.25 * FT, (S[2] + hand[2]) / 2 - 0.05 * FT];
    const gHand = [C[0] - out * 0.25 * FT, yRel + 1.7 * FT, p.shoulderHeight - 0.65 * FT];
    const gEl = [(S2[0] + gHand[0]) / 2 - out * 0.2 * FT, (S2[1] + gHand[1]) / 2, (S2[2] + gHand[2]) / 2 - 0.2 * FT];
    // 腿：前腳（手套側）落在出手點前方，後腳在投手板上
    const frontFoot = [hipG[0] - out * 0.1 * FT, yRel + 0.5 * FT, MOUND_HEIGHT - 0.1 + 0.05];
    const backFoot = [hipT[0], RUBBER_TO_APEX - 0.05, MOUND_HEIGHT + 0.04];
    const frontKnee = [(hipG[0] + frontFoot[0]) / 2, (hipG[1] + frontFoot[1]) / 2 - 0.3 * FT, (hipG[2] + frontFoot[2]) / 2 + 0.2 * FT];
    const backKnee = [(hipT[0] + backFoot[0]) / 2, (hipT[1] + backFoot[1]) / 2 + 0.2 * FT, (hipT[2] + backFoot[2]) / 2 + 0.1 * FT];
    const T = (v: number[]) => toThree(v);
    const head = [C[0] + out * 0.12 * FT, C[1] - 0.25 * FT, C[2] + 0.75 * FT];

    place(L.torso, T(C), T(hip));
    place(L.shoulders, T(S), T(S2));
    place(L.hips, T(hipT), T(hipG));
    place(L.armT, T(S), T(el));
    place(L.foreT, T(el), T(hand));
    place(L.armG, T(S2), T(gEl));
    place(L.foreG, T(gEl), T(gHand));
    place(L.thighF, T(hipG), T(frontKnee));
    place(L.shinF, T(frontKnee), T(frontFoot));
    place(L.thighB, T(hipT), T(backKnee));
    place(L.shinB, T(backKnee), T(backFoot));
    joints[J.head].position.copy(T(head));
    joints[J.handT].position.copy(T(hand));
    joints[J.handG].position.copy(T(gHand));
  };
  return { group, update, dispose: () => { mat.dispose(); armMat.dispose(); skinMat.dispose(); } };
}
