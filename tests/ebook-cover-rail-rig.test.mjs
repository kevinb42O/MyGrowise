import test from 'node:test';
import assert from 'node:assert/strict';
import {coverRailCalibration,createCoverRailRig} from '../scripts/lib/fien-cover-rail-rig.mjs';

test('all eight wheel contact points stay on the rail throughout the supported ride',()=>{
  const rig=createCoverRailRig(coverRailCalibration);
  let maxError=0;
  for(let frame=0;frame<=700;frame++){
    const travel=-35+frame/10,pose=rig.pose(travel);
    for(const car of coverRailCalibration.cars){
      const p=pose.cars[car.id];
      car.wheels.forEach((wheel,i)=>{
        const actual=rig.apply(p.matrix,wheel),expected=rig.at(p.railDistances[i]);
        const error=Math.hypot(actual[0]-expected[0],actual[1]-expected[1]);
        maxError=Math.max(maxError,error);
        assert.ok(error<1e-8,`${car.id}: wheel ${i} leaves rail at ${travel}`);
      });
      const m=p.matrix;
      assert.ok(Math.abs(Math.hypot(m[0],m[1])-car.scale)<1e-10,'constant car scale');
      assert.ok(Math.abs(m[0]*m[2]+m[1]*m[3])<1e-10,'no shear');
      assert.ok(m[0]*m[3]-m[1]*m[2]>0,'no mirrored vehicle');
    }
  }
  assert.ok(maxError<1e-8);
});

test('jar underside remains attached to the same painted point on its platform',()=>{
  const rig=createCoverRailRig(coverRailCalibration);
  for(let travel=-35;travel<=35;travel+=.25){
    const p=rig.pose(travel),actual=rig.apply(p.jarMatrix,coverRailCalibration.jar.bottom);
    const expected=rig.apply(p.cars['car-01-nose'].matrix,coverRailCalibration.jar.platformPoint);
    assert.ok(Math.hypot(actual[0]-expected[0],actual[1]-expected[1])<1e-8);
  }
});

test('unsupported travel fails instead of letting wheels float beyond the traced rail',()=>{
  const rig=createCoverRailRig(coverRailCalibration);
  assert.throws(()=>rig.pose(-35.01),RangeError);
  assert.throws(()=>rig.pose(35.01),RangeError);
});
