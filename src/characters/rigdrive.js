// Helper joints of the anatomical rigs (tools/rig2). They sit between two real joints and share the rotation between
// them, the way skin and muscle do, so a turning wrist doesn't wring the forearm like a wrapped sweet, a lifted thigh
// doesn't tear the seat of the trousers, and a raised arm carries its shoulder muscle along.
import * as THREE from 'three';

const _q = new THREE.Quaternion(), _I = new THREE.Quaternion(), _a = new THREE.Vector3();

export function rigDrive(vrm) {
  const raw = (b) => vrm.humanoid.getRawBoneNode(b), jobs = []; const byName = new Map(); vrm.scene.traverse((o) => { if (o.isBone || /Twist|Half/.test(o.name)) byName.set(o.name, o); });
  for (const s of ['left', 'right']) {
    const half = byName.get(s + 'UpperLegHalf'), leg = raw(s + 'UpperLeg'); if (half && leg) jobs.push(() => { half.quaternion.slerpQuaternions(_I, leg.quaternion, 0.5); });
    const sh = byName.get(s + 'UpperArmHalf'), arm = raw(s + 'UpperArm'); if (sh && arm) jobs.push(() => { sh.quaternion.slerpQuaternions(_I, arm.quaternion, 0.5); });
    const tw = byName.get(s + 'LowerArmTwist'), hand = raw(s + 'Hand'); // half of the hand's turn about the forearm
    if (tw && hand) { const ax = hand.position.clone().normalize(); jobs.push(() => { const q = hand.quaternion, d = q.x * ax.x + q.y * ax.y + q.z * ax.z, a = Math.atan2(q.w < 0 ? -d : d, Math.abs(q.w)); tw.quaternion.setFromAxisAngle(_a.copy(ax), a); }); }
    const ut = byName.get(s + 'UpperArmTwist'); // the top of the upper arm keeps to the shoulder when the arm turns about its own length
    if (ut && arm) { const la = raw(s + 'LowerArm'), ax = la.position.clone().normalize(); jobs.push(() => { const q = arm.quaternion, d = q.x * ax.x + q.y * ax.y + q.z * ax.z, a = Math.atan2(q.w < 0 ? -d : d, Math.abs(q.w)); ut.quaternion.copy(q).multiply(_q.setFromAxisAngle(_a.copy(ax), -a)); }); }
  }
  return jobs.length ? () => { for (const j of jobs) j(); } : null;
}
