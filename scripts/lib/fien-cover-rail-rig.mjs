// Pixel calibration against background-clean.png. Points follow the upper
// surface of the nearest pink rail, not its rungs or its support columns.
export const coverRailCalibration = {
  rail: [[135,790],[150,825],[180,855],[200,873],[250,904],[300,930],[350,951],[400,964],[450,975],[500,980],[550,983],[600,983],[650,981],[700,978],[750,972],[800,965],[850,955],[900,941],[950,924],[1000,903],[1050,878],[1100,848],[1150,814],[1200,775],[1250,728],[1300,671],[1325,635],[1350,600],[1375,553],[1400,495],[1420,425],[1430,360]],
  cars: [
    { id: 'car-01-nose', wheels: [[365,931],[1113,831]], scale: .19, firstX: 225, old: [150,785,280/1491,198/1055] },
    { id: 'car-02-empty', wheels: [[455,1087],[1058,1055]], scale: .36, firstX: 465, old: [326,624,508/1402,407/1122] },
    { id: 'car-03-fien-empty', wheels: [[495,1126],[1070,960]], scale: .38, firstX: 855, old: [704,560,478/1338,420/1175] },
    { id: 'car-04-tail-clean', wheels: [[637,983],[1056,834]], scale: .49, firstX: 1170, old: [815,260,780/1536,520/1024] },
  ],
  travel: [-35,35],
  // The underside of the jar is attached to a painted point on the platform.
  jar: { bottom: [693,1055], platformPoint: [660,555], scale: .91, angle: -.38 },
};

// Self-contained so the exact same solver can also run in the standalone HTML.
export function createCoverRailRig(calibration) {
  const apply = (m,p) => [m[0]*p[0]+m[2]*p[1]+m[4],m[1]*p[0]+m[3]*p[1]+m[5]];
  const multiply = (m,n) => [m[0]*n[0]+m[2]*n[1],m[1]*n[0]+m[3]*n[1],m[0]*n[2]+m[2]*n[3],m[1]*n[2]+m[3]*n[3],m[0]*n[4]+m[2]*n[5]+m[4],m[1]*n[4]+m[3]*n[5]+m[5]];
  const distance = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1]);
  const knots = calibration.rail;
  function curve(index,t) {
    const p0=knots[Math.max(0,index-1)], p1=knots[index], p2=knots[index+1], p3=knots[Math.min(knots.length-1,index+2)];
    return [0,1].map(k=> .5*((2*p1[k])+(-p0[k]+p2[k])*t+(2*p0[k]-5*p1[k]+4*p2[k]-p3[k])*t*t+(-p0[k]+3*p1[k]-3*p2[k]+p3[k])*t*t*t));
  }
  const samples=[{p:knots[0],s:0}];
  for(let i=0;i<knots.length-1;i++)for(let j=1;j<=80;j++){
    const p=curve(i,j/80), previous=samples[samples.length-1];
    samples.push({p,s:previous.s+distance(previous.p,p)});
  }
  const length=samples[samples.length-1].s;
  function at(s) {
    if(s<0||s>length)throw new RangeError('Wiel valt buiten de gekalibreerde rail');
    let lo=0,hi=samples.length-1;
    while(hi-lo>1){const mid=(lo+hi)>>1;if(samples[mid].s<s)lo=mid;else hi=mid;}
    const a=samples[lo],b=samples[hi],t=(s-a.s)/(b.s-a.s);
    return [a.p[0]+(b.p[0]-a.p[0])*t,a.p[1]+(b.p[1]-a.p[1])*t];
  }
  function startForX(x) {
    let lo=0,hi=length;
    for(let i=0;i<50;i++){const mid=(lo+hi)/2;if(at(mid)[0]<x)lo=mid;else hi=mid;}
    return (lo+hi)/2;
  }
  const starts=Object.fromEntries(calibration.cars.map(car=>[car.id,startForX(car.firstX)]));
  function carPose(car,travel) {
    const s=starts[car.id]+travel,a=at(s),wheelbase=distance(...car.wheels)*car.scale;
    let lo=s,hi=Math.min(length,s+wheelbase*1.8);
    if(distance(a,at(hi))<wheelbase)throw new RangeError('Onvoldoende rail voor achterste wiel');
    for(let i=0;i<50;i++){const mid=(lo+hi)/2;if(distance(a,at(mid))<wheelbase)lo=mid;else hi=mid;}
    const nextS=(lo+hi)/2,b=at(nextS),[u,v]=car.wheels;
    const angle=Math.atan2(b[1]-a[1],b[0]-a[0])-Math.atan2(v[1]-u[1],v[0]-u[0]);
    const c=Math.cos(angle)*car.scale,d=Math.sin(angle)*car.scale;
    const matrix=[c,d,-d,c,a[0]-c*u[0]+d*u[1],a[1]-d*u[0]-c*u[1]];
    const [x,y,sx,sy]=car.old;
    const sceneTransform=multiply(matrix,[1/sx,0,0,1/sy,-x/sx,-y/sy]);
    return {matrix,sceneTransform,contacts:[a,b],railDistances:[s,nextS],angle,wheelbase};
  }
  function pose(travel=0) {
    if(travel<calibration.travel[0]||travel>calibration.travel[1])throw new RangeError('Rit buiten gevalideerd interval');
    const cars=Object.fromEntries(calibration.cars.map(car=>[car.id,carPose(car,travel)]));
    const jar=calibration.jar,c=Math.cos(jar.angle)*jar.scale,d=Math.sin(jar.angle)*jar.scale;
    const local=[c,d,-d,c,jar.platformPoint[0]-c*jar.bottom[0]+d*jar.bottom[1],jar.platformPoint[1]-d*jar.bottom[0]-c*jar.bottom[1]];
    return {cars,jarMatrix:multiply(cars['car-01-nose'].matrix,local),jarContact:apply(cars['car-01-nose'].matrix,jar.platformPoint)};
  }
  return {pose,at,apply,multiply,length,railPath:knots};
}

export function carForLayer(id) {
  if(id.startsWith('fien-')||id==='car-03-front-overlay')return 'car-03-fien-empty';
  return coverRailCalibration.cars.some(car=>car.id===id)?id:null;
}
