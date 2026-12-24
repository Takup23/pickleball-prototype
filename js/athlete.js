// Builds and animates one player from an avatar. Three.js is passed in because
// index.html bundles its own copy. Local coordinates face -Z.
(function (root) {
  "use strict";
  const PB = root.PB;
  const {clamp, serveHold, serveContact} = PB;
  const builds = {slim:{w:.93,limb:.9}, standard:{w:1,limb:1}, strong:{w:1.1,limb:1.13}};
  const shade = (hex, k) => [16,8,0].reduce((sum,s) => sum | clamp(Math.round((hex>>s&255)*k),0,255)<<s, 0);
  const css = hex => "#"+hex.toString(16).padStart(6,"0");

  // Horizontal cross-sections of the head: height, half width, half depth, shift back.
  const skull = [[-.135,.012,.012,-.05],[-.128,.036,.034,-.048],[-.112,.055,.056,-.038],[-.085,.068,.078,-.022],
    [-.045,.078,.092,-.008],[0,.085,.101,0],[.045,.088,.106,.005],[.085,.079,.096,.009],
    [.112,.06,.073,.011],[.128,.034,.042,.012],[.135,.006,.006,.012]];
  function headAt(y) {
    let i = 1;
    while (i < skull.length-1 && y > skull[i][0]) i++;
    const a = skull[i-1], b = skull[i], t = clamp((y-a[0])/(b[0]-a[0]),0,1);
    return a.map((v,k) => v+(b[k]-v)*t);
  }

  function createAthlete(T, look, number) {
    const {Mesh, Group, Geometry, Attribute, Standard, Basic, Sphere, Cylinder, Plane, Color, Vector3:V, surface} = T;
    const a = look.avatar, size = builds[a.build], owned = [];
    const own = thing => (owned.push(thing), thing);
    const root = new Group(), body = new Group();
    root.add(body);
    const cloth = own(new Standard({vertexColors:true, roughness:.82, side:2 /* both faces */}));
    const skinMat = own(new Standard({color:a.skin, roughness:.62}));
    const shirtMat = own(new Standard({color:a.top, roughness:.84}));
    const bottomMat = own(new Standard({color:a.bottomColor, roughness:.84}));
    const whiteMat = own(new Standard({color:0xf7f6f0, roughness:.8}));
    const hairTone = a.hairColor, trim = a.accent;
    const dark = 0x15202b;

    function mesh(parent, geometry, material, x = 0, y = 0, z = 0) {
      const m = new Mesh(own(geometry), material);
      m.position.set(x,y,z);
      m.castShadow = m.receiveShadow = true;
      parent.add(m);
      return m;
    }
    // A smooth surface through a grid of points; columns wrap around.
    function skinned(rows, uv) {
      const pos = [], uvs = [], index = [], n = rows[0].length;
      rows.forEach((row,j) => row.forEach((p,i) => { pos.push(...p); if (uv) uvs.push(...uv(i/(n-1),j,p)); }));
      for (let j = 0; j < rows.length-1; j++) for (let i = 0; i < n-1; i++) {
        const k = j*n+i;
        index.push(k,k+n,k+1, k+1,k+n,k+n+1);
      }
      const g = new Geometry();
      g.setAttribute("position",new Attribute(new Float32Array(pos),3));
      if (uv) g.setAttribute("uv",new Attribute(new Float32Array(uvs),2));
      g.setIndex(index);
      g.computeVertexNormals();
      // Close the seam where the first and last columns meet.
      const normal = g.attributes.normal;
      for (let j = 0; j < rows.length; j++) {
        const p = j*n, q = p+n-1;
        const v = new V(normal.getX(p)+normal.getX(q),normal.getY(p)+normal.getY(q),normal.getZ(p)+normal.getZ(q)).normalize();
        normal.setXYZ(p,v.x,v.y,v.z); normal.setXYZ(q,v.x,v.y,v.z);
      }
      return g;
    }
    // Rings are [y, half width, half depth, shift back], listed from low to high.
    function loft(rings, segments = 22, uv) {
      return skinned(rings.map(([y,rx,rz,back = 0]) => Array.from({length:segments+1},(_,i) => {
        const t = (i/segments-.5)*2*Math.PI;
        return [rx*Math.sin(t),y,back-rz*Math.cos(t)];
      })),uv);
    }
    // Merge everything that never moves on its own into a single draw call.
    function baked(parent) {
      const parts = [];
      const add = (geometry, color, x = 0, y = 0, z = 0, scale = [1,1,1], turn = [0,0,0]) => {
        const m = new Mesh(geometry);
        m.position.set(x,y,z); m.scale.set(...scale); m.rotation.set(...turn);
        m.updateMatrix();
        const flat = geometry.index ? geometry.toNonIndexed() : geometry.clone();
        flat.applyMatrix4(m.matrix);
        parts.push([flat,new Color(color).toArray()]);
        return geometry;
      };
      add.oval = (color,x,y,z,w,h,d,turn,n = 14) => add(new Sphere(1,n,Math.ceil(n*.7)),color,x,y,z,[w,h,d],turn);
      add.done = () => {
        const count = parts.reduce((n,[g]) => n+g.attributes.position.count,0);
        const pos = new Float32Array(count*3), normal = new Float32Array(count*3), color = new Float32Array(count*3);
        let at = 0;
        for (const [g,rgb] of parts) {
          pos.set(g.attributes.position.array,at);
          normal.set(g.attributes.normal.array,at);
          for (let i = 0; i < g.attributes.position.count; i++) color.set(rgb,at+i*3);
          at += g.attributes.position.array.length;
          g.dispose();
        }
        const g = new Geometry();
        g.setAttribute("position",new Attribute(pos,3));
        g.setAttribute("normal",new Attribute(normal,3));
        g.setAttribute("color",new Attribute(color,3));
        return mesh(parent,g,cloth);
      };
      return add;
    }

    // Torso, hips and neck.
    const w = size.w, part = baked(body);
    part(loft([[-.09,.02,.02],[-.085,.158*w,.112],[-.02,.162*w,.114],[.07,.15*w,.106],[.17,.163*w,.115],[.28,.187*w,.126],
      [.37,.203*w,.126],[.43,.193*w,.114],[.47,.15*w,.098],[.505,.094,.078],[.52,.07,.066]],28),a.top);
    part(loft([[.496,.081,.077],[.512,.079,.075],[.53,.071,.068],[.526,.05,.05]],20),trim);
    part(loft([[.48,.058,.06,.004],[.55,.05,.054],[.62,.052,.058,-.006]],18),a.skin);
    // A coloured panel down each side of the shirt.
    for (const d of [-1,1]) part.oval(trim,d*.151*w,.15,.0,.016,.2,.05);
    if (a.bottom === "skirt") {
      const pleats = 44, row = (y,rx,rz,fold) => Array.from({length:pleats+1},(_,i) => {
        const t = (i/pleats-.5)*2*Math.PI, k = 1+(i%2 ? fold : -fold);
        return [rx*k*Math.sin(t),y,-rz*k*Math.cos(t)];
      });
      const skirt = skinned([row(-.255,.245*w,.225,.035),row(-.17,.222*w,.19,.026),row(-.08,.186*w,.143,.01),row(.0,.166*w,.118,0)]);
      part(skirt,a.bottomColor);
    }
    part(loft([[-.2,.02,.02],[-.185,.12*w,.1],[-.13,.178*w,.137],[-.07,.183*w,.137],[-.01,.167*w,.119],[.012,.162*w,.115]],26),a.bottomColor);
    part(loft([[-.004,.168*w,.12],[.022,.166*w,.118]],26),trim);

    // Head: painted face on a sculpted skull.
    const hy = .706, head = new Group();
    head.position.set(0,hy,-.018);
    body.add(head);
    const face = own(surface(512,512,c => paintFace(c,a)));
    const faceMat = own(new Standard({map:face, roughness:.6}));
    const rows = [...skull];
    for (let y = -.12; y < .13; y += .0125) rows.push(headAt(y));
    rows.sort((p,q) => p[0]-q[0]);
    mesh(head,loft(rows,36,(u,j) => [u,(rows[j][0]+.135)/.27]),faceMat);
    const top = baked(head);
    top.oval(a.skin,0,-.018,-.104,.0125,.03,.017,[-.24,0,0]);
    top.oval(a.skin,0,-.036,-.113,.0165,.0115,.015);
    for (const d of [-1,1]) top.oval(a.skin,d*.086,-.008,.006,.012,.029,.019,[0,d*.35,0]);

    // Hair follows the skull, from the crown down to a hairline that depends on angle.
    const covered = a.head === "cap";
    const shell = (thick, limit, color, {hang = false, start = .135} = {}) => {
      const segments = 40, steps = 14;
      const rowsOut = [];
      for (let j = 0; j <= steps; j++) rowsOut.push(Array.from({length:segments+1},(_,i) => {
        const t = (i/segments-.5)*2*Math.PI, low = limit(Math.abs(t));
        const y = low+(start-low)*(j/steps);
        let [,rx,rz,back] = headAt(y);
        if (hang && y < .02) { const h = headAt(.02); rx = Math.max(rx,h[1]*.97); rz = Math.max(rz,h[2]*.97); back = h[3]; }
        const k = j === 0 ? .25 : 1, lift = thick*k;
        return [(rx+lift)*Math.sin(t),y+Math.max(0,y)/.135*thick*.9,back-(rz+lift)*Math.cos(t)];
      }));
      top(skinned(rowsOut),color);
    };
    const line = (front,sideY,back) => t => t < .95 ? front-.012*Math.cos(t*3.3)
      : t < 1.5 ? front+(sideY-front)*((t-.95)/.55) : sideY+(back-sideY)*Math.min(1,(t-1.5)/.9);
    const style = a.hair;
    if (style === "buzz") shell(.006,line(.07,-.015,-.075),hairTone);
    if (style === "short") {
      shell(covered ? .012 : .02,line(.068,-.03,-.09),hairTone);
      if (!covered && a.head !== "visor") for (let i = 0; i < 9; i++) {
        const x = (i-4)*.0165;
        top.oval(i%2 ? shade(hairTone,1.18) : hairTone,x,.112-Math.abs(x)*.28,-.078+Math.abs(x)*.35,.017,.03,.036,[.75,0,-x*7]);
      }
    }
    if (style === "bob") {
      shell(covered ? .015 : .023,line(.058,-.112,-.128),hairTone,{hang:true});
      if (!covered) for (let i = 0; i < 7; i++) top.oval(hairTone,(i-3)*.021,.07,-.099+Math.abs(i-3)*.007,.014,.032,.012,[.15,0,-(i-3)*.09]);
    }
    if (style === "ponytail" || style === "bun") shell(.012,line(.072,-.012,-.08),hairTone);
    if (style === "ponytail") {
      top.oval(trim,0,.04,.122,.02,.02,.014);
      for (let i = 0; i < 9; i++) { const t = i/8;
        top.oval(i%2 ? shade(hairTone,1.1) : hairTone,.004*Math.sin(i),.045-.2*t*t-.02*t,.137+.058*Math.sin(t*2.3),.031*(1-.62*t),.031,.029*(1-.6*t)); }
    }
    if (style === "bun") {
      const y = covered || a.head === "visor" ? .035 : .168, z = covered || a.head === "visor" ? .14 : .03;
      top.oval(hairTone,0,y,z,.053,.045,.05);
      top.oval(trim,0,y-.022,z-.024,.036,.012,.032,[.7,0,0]);
    }
    if (style === "curly") {
      shell(.013,line(.07,-.03,-.085),hairTone);
      for (let i = 0; i < 90; i++) {
        const y = -.075+.205*((i*.618)%1), t = i*2.39996, side = Math.abs(((t+Math.PI)%(2*Math.PI))-Math.PI);
        if (y < line(.074,-.025,-.08)(side) || covered && y > .03) continue;
        const [,rx,rz,back] = headAt(y), k = .026;
        top.oval(i%3 ? hairTone : shade(hairTone,1.25),(rx+k)*Math.sin(t),y+Math.max(0,y)*.3,back-(rz+k)*Math.cos(t),.031,.031,.031,[0,0,0],7);
      }
    }
    // Headwear sits outside the hair.
    const bulk = style === "bob" || style === "short" ? .026 : style === "curly" ? .03 : .019;
    const brim = color => {
      const arc = 16, rowsOut = [];
      for (const [r,y] of [[0,-.004],[.4,.002],[.8,-.003],[1,-.01],[1,-.014],[.6,-.009],[0,-.01]])
        rowsOut.push(Array.from({length:arc+1},(_,i) => {
          const t = (i/arc-.5)*2.15, [,rx,rz] = headAt(.052);
          const reach = r*.082*Math.cos(t*.83);
          return [-(rx+bulk+reach*.12)*Math.sin(t),.062+y-.012*Math.abs(Math.sin(t))-r*.012,.004-(rz+bulk)*Math.cos(t)-reach];
        }));
      top(skinned(rowsOut),color);
    };
    if (a.head === "cap") {
      shell(bulk+.003,() => .05,a.top === 0xfffdf3 ? a.bottomColor : a.top,{start:.135});
      shell(bulk+.0045,() => .05,trim,{start:.063});
      brim(trim);
    }
    if (a.head === "visor" || a.head === "band") {
      const [low,high] = a.head === "visor" ? [.05,.082] : [.048,.079];
      const ring = [low,low+.004,high-.004,high].map((y,i) => { const [,rx,rz,back] = headAt(y); const k = bulk+(i%3 ? .003 : -.004); return [y,rx+k,rz+k,back]; });
      top(loft(ring,34),a.head === "visor" ? 0xf7f6f0 : trim);
      if (a.head === "visor") brim(trim);
    }
    if (a.eyewear !== "none") {
      const shades = a.eyewear === "shades", frame = shades ? 0x11161c : 0x2a3038;
      for (const d of [-1,1]) {
        if (shades) top.oval(0x1b2630,d*.0355,.012,-.1,.03,.0205,.009,[0,-d*.28,0]);
        else for (let i = 0; i < 18; i++) { const t = i/18*2*Math.PI;
          top.oval(frame,d*.0355+.0265*Math.cos(t),.012+.0205*Math.sin(t),-.106+(d*.0265*Math.cos(t)+.01)*.28,.0052,.0042,.003,[0,0,0],6); }
        top.oval(frame,d*.079,.016,-.045,.003,.0035,.05,[0,d*.12,0],8);
      }
      top.oval(frame,0,.016,-.112,.012,.003,.003,[0,0,0],8);
    }
    top.done();

    // Number on the back, club mark on the chest.
    const ink = [0xfffdf3,0xf2b91d].includes(a.top) ? "#14233a" : "#ffffff";
    const print = own(surface(256,256,c => {
      c.fillStyle = ink; c.textAlign = "center";
      c.font = "bold 36px Arial"; c.fillText("PACIFIC",128,47);
      c.font = "italic 900 180px Arial"; c.fillText(number,120,208);
    }));
    const badge = own(surface(128,64,c => {
      c.fillStyle = ink; c.textAlign = "center"; c.font = "italic 900 27px Arial"; c.fillText("PACIFIC",64,40);
    }));
    const decal = map => own(new Basic({map, transparent:true, depthWrite:false}));
    part.done();
    const bib = mesh(body,new Plane(.225,.225),decal(print),0,.3,.133);
    bib.rotation.x = .06;
    const mark = mesh(body,new Plane(.1,.05),decal(badge),-.075,.345,-.133);
    mark.rotation.set(-.06,Math.PI,0);
    bib.castShadow = mark.castShadow = bib.receiveShadow = mark.receiveShadow = false;

    // Unit-length limb segments: radius profile from start (0) to end (1).
    const up = new V(0,1,0);
    function limb(parent, material, profile, segments = 16) {
      const g = loft(profile.map(([t,r,back = 0]) => [t-.5,r,r,back]),segments);
      const m = mesh(parent,g,material);
      return (from,to,start = 0,end = 1) => {
        m.position.lerpVectors(from,to,(start+end)/2);
        const delta = to.clone().sub(from);
        m.scale.y = delta.length()*(end-start);
        m.quaternion.setFromUnitVectors(up,delta.normalize());
      };
    }
    // Middle joint of a two-bone limb, bent toward the pole.
    function joint(from,to,pole,len) {
      const axis = to.clone().sub(from);
      const height = Math.sqrt(Math.max(.001,len*len-axis.lengthSq()/4));
      axis.normalize();
      return from.clone().lerp(to,.5).addScaledVector(pole.addScaledVector(axis,-pole.dot(axis)).normalize(),height);
    }

    const paddle = new Group();
    body.add(paddle);
    const bat = baked(paddle);
    bat(new Cylinder(.0165,.019,.15,14),dark,0,.02,0);
    bat(new Cylinder(.021,.021,.014,14),trim,0,-.058,0);
    bat(new Cylinder(.024,.019,.03,14),trim,0,.104,0);
    for (const [color,bw,bh,d] of [[trim,.104,.142,.0085],[dark,.097,.135,.0095]]) {
      const blade = new Sphere(1,26,18), p = blade.attributes.position;
      const round = x => Math.sign(x)*Math.pow(Math.abs(x),.58);
      for (let k = 0; k < p.count; k++) p.setXYZ(k,round(p.getX(k)),round(p.getY(k)),round(p.getZ(k)));
      blade.computeVertexNormals();
      bat(blade,color,0,.25,0,[bw,bh,d]);
    }
    bat.oval(trim,0,.27,0,.05,.008,.0112,[0,0,.5]);
    bat.oval(trim,0,.245,0,.05,.008,.0112,[0,0,.5]);
    bat.done();

    const L = size.limb, sx = .19*w;
    const arms = [-1,1].map(d => {
      const thigh = limb(root,skinMat,[[0,.082*L],[.25,.086*L],[.6,.069*L],[.88,.055*L],[1,.052*L]]),
        shorts = limb(root,bottomMat,a.bottom === "skirt" ? [[0,.09*L],[.6,.092*L],[1,.079*L]]
          : [[0,.1*L],[.4,.107*L],[.96,.104*L],[1,.098*L],[.97,.06*L]]),
        calf = limb(root,skinMat,[[0,.051*L],[.12,.052*L],[.3,.059*L,.008],[.5,.052*L,.006],[.8,.036*L],[1,.034*L]]),
        sock = limb(root,whiteMat,[[0,.047*L],[.06,.045*L],[.5,.04*L],[1,.043*L]]),
        upper = limb(body,skinMat,[[0,.05*L],[.3,.05*L],[.7,.043*L],[1,.036*L]]),
        sleeve = limb(body,shirtMat,[[0,.062*L],[.25,.068*L],[.95,.065*L],[1,.06*L],[.96,.04*L]]),
        lower = limb(body,skinMat,[[0,.036*L],[.22,.041*L],[.6,.032*L],[1,.0235*L]]),
        band = limb(body,d === 1 ? own(new Standard({color:trim,roughness:.8})) : whiteMat,[[0,.031*L],[.1,.035*L],[.9,.034*L],[1,.03*L]]);
      const knee = mesh(root,new Sphere(1,14,10),skinMat); knee.scale.set(.053*L,.056*L,.055*L);
      const elbow = mesh(body,new Sphere(1,12,9),skinMat); elbow.scale.setScalar(.0375*L);
      const cap = mesh(body,new Sphere(1,16,12),shirtMat,d*sx,.418,0); cap.scale.set(.068*L,.069*L,.074*L);
      const foot = new Group(); root.add(foot);
      const shoe = baked(foot);
      shoe.oval(0xf7f6f0,0,-.047,-.038,.05,.05,.128);
      shoe.oval(0xf7f6f0,0,-.012,.028,.044,.052,.05);
      shoe.oval(dark,0,-.09,-.042,.056,.02,.146);
      shoe.oval(0xffffff,0,-.078,-.042,.055,.018,.145);
      shoe.oval(trim,0,-.03,.062,.036,.04,.026);
      for (const e of [-1,1]) shoe.oval(trim,e*.044,-.046,-.02,.009,.011,.052,[.42,0,0]);
      for (let i = 0; i < 4; i++) shoe.oval(0xd8dde0,0,-.004-i*.0115,-.045-i*.021,.024,.005,.006);
      shoe.done();
      foot.rotation.y = -d*.24;
      const hand = new Group(); body.add(hand);
      const palm = baked(hand), holds = d === 1;
      palm.oval(a.skin,0,.026,0,.03,.04,.0185);
      for (let i = 0; i < 4; i++) palm.oval(shade(a.skin,.97),(i-1.5)*.0145,holds ? .05 : .068,holds ? -.021 : -.007,.0078,holds ? .019 : .026,.0085,[holds ? 1.1 : .3,0,0],8);
      palm.oval(a.skin,-d*.031,.032,-.012,.0085,.024,.0095,[.4,0,d*.6],8);
      palm.done();
      // Reach for a foot and a wrist position; the joints in between follow.
      return {d, foot, reach(footAt, pitch, wristAt) {
        const hip = new V(d*.098*w,body.position.y-.06,0);
        // A leg cannot stretch: at the end of a stride the heel comes off the ground.
        const ankle = foot.position.copy(footAt).sub(hip).clampLength(0,.88).add(hip);
        foot.rotation.set(-pitch-clamp((ankle.y-footAt.y)*2.2,0,.7),-d*.2,0);
        const k = joint(hip,ankle,new V(d*.24,0,-1),.445);
        knee.position.copy(k); thigh(hip,k); shorts(hip,k,-.12,a.bottom === "skirt" ? .4 : .62);
        calf(k,ankle); sock(k,ankle,.62,1.03);
        const shoulder = new V(d*sx,.415,0);
        const wrist = hand.position.copy(wristAt).sub(body.position).applyQuaternion(inverseBody);
        wrist.sub(shoulder).clampLength(.16,.59).add(shoulder);
        // Elbows hang down, and lift outward when the hand goes overhead.
        const high = clamp((wrist.y-.35)/.35,0,1);
        const e = joint(shoulder,wrist,new V(d*(.48+high*.7),-1+high*.6,.75-high*.5),.3);
        elbow.position.copy(e);
        upper(shoulder,e); sleeve(shoulder,e,-.02,.5);
        lower(e,wrist); band(e,wrist,.8,.95);
        hand.quaternion.setFromUnitVectors(up,wrist.clone().sub(e).normalize());
        // The handle sits in the palm rather than at the wrist.
        if (d === 1) {
          paddle.position.copy(wrist).add(new V(0,.03,-.008).applyQuaternion(hand.quaternion));
          paddle.quaternion.copy(grip.turn).premultiply(inverseBody);
        }
      }};
    });

    // ---- Motion ----
    // Hands, paddle and torso always ease from where they are toward a target
    // pose, so every action flows into the next one. Positions are in the
    // player's own space: x to their right, y up from the ground, -z ahead.
    const inverseBody = body.quaternion.clone();
    const basis = new root.matrix.constructor();
    function aim(tip, face) {
      const y = new V(...tip).normalize(), z = new V(...face);
      z.addScaledVector(y,-z.dot(y)).normalize();
      return root.quaternion.clone().setFromRotationMatrix(basis.makeBasis(y.clone().cross(z),y,z));
    }
    const ease = (dt, rate) => 1-Math.exp(-dt*rate);
    const smooth = t => t*t*(3-2*t);
    const grip = {turn:aim([-.25,.9,-.3],[-.2,0,-1])};
    const right = new V(.26,1.08,-.4), left = new V(-.12,1.08,-.42);
    const lean = {pitch:-.2, yaw:0, roll:0}, gaze = {x:0,y:0};
    const feet = [-1,1].map(d => ({d, x:0, z:0, from:new V(), time:1, length:.2, lift:0, pitch:0}));
    let px, pz, vx = 0, vz = 0, facing = 0, height = .93, low = 0, windup = 0, forehand = true, high = false;
    let sinceHit = 9, lastSwing = 0, stroke = null, seenHit = 0, hop = 9, sinceStage = 0, stage = "";

    // One stroke is three poses. `s` and `h` are where the ball is met.
    function strokePose(part, kind, s, h, fore) {
      const m = fore ? 1 : -1;
      if (kind === "smash") return {
        back:{r:[.3,1.62,.12], tip:[.05,.45,.9], face:[0,.9,-.45], l:[-.2,1.72,-.36], yaw:-.6, pitch:.02},
        contact:{r:[clamp(s*.6,-.05,.35),Math.max(1.35,h-.2),-.36], tip:[.1,1,-.25], face:[0,-.25,-1], l:[-.3,1.2,-.24], yaw:.05, pitch:-.24},
        follow:{r:[-.12,.92,-.46], tip:[-.35,-.55,-.75], face:[.1,-.8,.6], l:[-.36,1.02,-.05], yaw:.55, pitch:-.46},
      }[part];
      if (kind === "dink") return {
        back:{r:[clamp(s-m*.2,-.34,.5),h+.1,-.34], tip:[m*.85,-.5,-.15], face:[0,.25,-1], l:[-.34,.98,-.34], yaw:-m*.2, pitch:-.4},
        contact:{r:[clamp(s-m*.2,-.34,.5),h+.1,-.5], tip:[m*.85,-.5,-.25], face:[0,.3,-1], l:[-.36,.98,-.3], yaw:-m*.08, pitch:-.42},
        follow:{r:[clamp(s-m*.24,-.34,.5),h+.27,-.58], tip:[m*.8,-.1,-.45], face:[0,.55,-1], l:[-.36,1,-.26], yaw:m*.05, pitch:-.38},
      }[part];
      // Soft shots stop early; lobs finish high; drives wrap around the body.
      const soft = kind === "drop", lift = kind === "lob" || kind === "serve";
      return {
        back:fore ? {r:[.5,.93,.14], tip:[.5,.72,.5], face:[-.8,.1,-.5], l:[-.1,1.16,-.44], yaw:-.75, pitch:-.2}
          : {r:[-.26,.97,-.16], tip:[-.72,.6,.36], face:[.5,0,-.8], l:[-.3,1.02,-.16], yaw:.7, pitch:-.2},
        contact:{r:[clamp(s-m*.22,-.3,.52),clamp(h+.02,.62,1.5),-.46], tip:[m,clamp((h-.8)*.5,-.35,.3),-.2], face:[0,lift ? .4 : .05,-1],
          l:fore ? [-.34,1.1,-.22] : [-.4,1,.02], yaw:-m*.12, pitch:-.24},
        follow:fore
          ? {r:soft ? [.16,1.08,-.56] : lift ? [.02,1.5,-.42] : [-.2,1.32,-.34], tip:soft ? [.5,.6,-.6] : lift ? [-.1,1,-.1] : [-.65,.7,.15],
             face:[.4,.3,-.8], l:[-.36,1.02,-.1], yaw:soft ? .1 : .62, pitch:-.2}
          : {r:soft ? [.02,1.06,-.56] : lift ? [.24,1.48,-.4] : [.44,1.26,-.36], tip:soft ? [-.5,.6,-.6] : [.6,.8,-.1],
             face:[-.4,.3,-.8], l:[-.42,.96,.08], yaw:soft ? -.05 : -.42, pitch:-.2},
      }[part];
    }

    // Until the game has settled who takes the ball, only the closer partner winds up.
    const nearest = (game, player) => game.actors.every(a => a === player || a.side !== player.side
      || Math.hypot(a.x-game.ball.x,a.z-game.ball.z) >= Math.hypot(player.x-game.ball.x,player.z-game.ball.z));

    // Plant each foot in the world and step only when the body has moved away.
    function walk(dt, yaw, width, stagger, lunge) {
      const speed = Math.hypot(vx,vz), cos = Math.cos(yaw), sin = Math.sin(yaw);
      const home = foot => {
        const x = foot.d*(width+Math.max(0,foot.d*lunge)*.1), z = foot.d*stagger-Math.max(0,foot.d*lunge)*.22;
        return [px+x*cos+z*sin, pz-x*sin+z*cos];
      };
      const error = foot => { const [x,z] = home(foot); return Math.hypot(x-foot.x,z-foot.z); };
      const [a,b] = feet;
      for (const foot of feet) {
        const other = foot === a ? b : a;
        const free = other.time >= 1 || speed > 2.6 && other.time > .8;
        // The foot that lags furthest behind goes first.
        if (foot.time >= 1 && free && error(foot) > .07+speed*.035 && (other.time < 1 || error(foot) >= error(other))) {
          foot.from.set(foot.x,0,foot.z);
          foot.time = 0;
          foot.length = clamp(.27-speed*.022,.15,.27);
        }
        if (foot.time < 1) {
          foot.time = Math.min(1,foot.time+dt/foot.length);
          const [x,z] = home(foot), t = smooth(foot.time), ahead = foot.length*.5;
          foot.x = foot.from.x+(x+vx*ahead-foot.from.x)*t;
          foot.z = foot.from.z+(z+vz*ahead-foot.from.z)*t;
          foot.lift = Math.sin(Math.PI*foot.time)*(.035+Math.min(.13,speed*.026));
          // Push off with the toes, land on the heel.
          foot.pitch = Math.cos(Math.PI*foot.time)*Math.min(.55,speed*.11);
        } else { foot.lift = 0; foot.pitch *= 1-ease(dt,25); }
      }
    }
    const local = (x, z, yaw) => {
      const dx = x-px, dz = z-pz, cos = Math.cos(yaw), sin = Math.sin(yaw);
      return [dx*cos-dz*sin, dx*sin+dz*cos];
    };
    function settle(yaw) {
      vx = vz = 0;
      for (const foot of feet) {
        const x = foot.d*.25, z = foot.d*.07;
        Object.assign(foot,{x:px+x*Math.cos(yaw)+z*Math.sin(yaw), z:pz-x*Math.sin(yaw)+z*Math.cos(yaw), time:1, lift:0, pitch:0});
      }
    }
    // Ease every joint target by its own rate, then solve the limbs.
    function moveTo(pose, dt, rate) {
      const k = ease(dt,rate);
      right.lerp(new V(...pose.r),k);
      left.lerp(new V(...pose.l),k);
      grip.turn.slerp(pose.turn || aim(pose.tip,pose.face),k);
      const slow = ease(dt,Math.min(rate,24));
      lean.yaw += (pose.yaw-lean.yaw)*slow;
      lean.pitch += (pose.pitch-lean.pitch)*ease(dt,Math.min(rate,12));
    }

    return {
      root, look,
      // For checks: where the feet really are, and whether they are planted.
      feet,
      update(player, game, time, dt) {
        const homeSide = player.side === "P", f = homeSide ? 1 : -1, base = homeSide ? 0 : Math.PI;
        const {ball, rules} = game, live = game.stage === "live";
        const jumped = px === undefined || Math.hypot(player.x-px,player.z-pz) > .5+dt*7;
        const oldX = px, oldZ = pz;
        px = player.x; pz = player.z;
        if (jumped) { facing = 0; settle(base); }
        else if (dt > 0) {
          const k = ease(dt,16);
          vx += ((px-oldX)/dt-vx)*k;
          vz += ((pz-oldZ)/dt-vz)*k;
        }
        if (game.stage !== stage) { stage = game.stage; sinceStage = 0; }
        sinceStage += dt;
        const speed = Math.hypot(vx,vz), run = clamp((speed-.6)/3.6,0,1);

        // A rising swing timer is the moment of contact.
        sinceHit += dt;
        if (player.swing > lastSwing+.02) {
          sinceHit = 0;
          stroke = player.stroke ? {...player.stroke} : {kind:"serve", side:serveContact.x, height:serveContact.y};
          stroke.fore = stroke.kind === "smash" || stroke.kind === "serve" || (windup > .4 ? forehand : stroke.side > -.04);
          // Met above the shoulder, any firm shot is struck overhead.
          if (stroke.height > 1.45 && stroke.kind !== "dink") stroke.kind = "smash";
        }
        lastSwing = player.swing;
        const striking = sinceHit < (stroke?.kind === "dink" ? .3 : .42);

        // Read the incoming ball: how soon it arrives and on which side.
        const incoming = live && rules.lastHitter && rules.lastHitter !== player.side;
        const taking = incoming && (!game.doubles || (rules.hits === 1 ? game.receiver === player
          : game.claim ? game.claim === player : nearest(game,player)));
        const bx = (ball.x-px)*f, bz = (ball.z-pz)*f, pace = Math.max(3,Math.hypot(ball.vx,ball.vz));
        const arrival = Math.hypot(bx,bz)/pace;
        // Height when it gets here, so a dropping lob is not met with a smash pose.
        const flight = Math.min(arrival,.8), meet = Math.max(.4,ball.y+ball.vy*flight-4.9*flight*flight);
        const passing = clamp(bx+ball.vx*f*clamp(-bz/Math.max(1,ball.vz*f),0,.8),-1.4,1.4);
        const prepare = taking && !striking && bz < .7 && Math.abs(bx) < 3 ? clamp((.85-arrival)/.4,0,1) : 0;
        if (prepare > 0 && windup < .25) forehand = passing > -.08;
        windup += (prepare-windup)*ease(dt,14);
        high = windup > .05 && meet > (high ? 1.3 : 1.5);
        const nearNet = clamp((4.1-Math.abs(pz))/1.35,0,1);
        const soft = nearNet > .5 && meet < 1.05 && pace < 9;

        // A small split step as the opponent strikes.
        hop += dt;
        if (game.lastHitTime !== seenHit) { seenHit = game.lastHitTime; if (incoming) hop = 0; }
        const spring = hop < .2 ? Math.sin(Math.PI*hop/.2) : 0;
        const land = hop > .2 && hop < .5 ? Math.sin(Math.PI*(hop-.2)/.3) : 0;

        // Turn the hips into a run, and square up again to hit.
        const sideways = vx*f, turn = -Math.atan2(sideways,Math.abs(vz)+.4)*clamp((speed-1.6)/2.6,0,1)*(1-Math.max(windup*.8,striking ? 1 : 0));
        facing += (clamp(turn,-.95,.95)-facing)*ease(dt,9);
        const yaw = base+facing;
        root.position.set(px,0,pz);
        root.rotation.y = yaw;

        const bend = striking && stroke.kind === "dink" ? clamp((1.15-stroke.height)/.6,0,1)
          : windup*clamp((1.15-meet)/.65,0,1)*(soft ? 1 : .45);
        low += (bend-low)*ease(dt,13);
        const side = striking ? stroke.side : passing;
        const waiting = game.stage === "serveWait" || game.stage === "toss";
        const serving = waiting && game.server === player;
        const over = game.stage === "pointOver" || game.stage === "gameOver";
        const alert = live || waiting ? 1 : 0;
        walk(dt,yaw,.18+.07*alert+.05*nearNet*alert+.05*low,serving ? -.12 : .05,low*Math.sign(side || 1));

        // Pick the pose to move toward.
        const stride = local(feet[0].x,feet[0].z,yaw)[1]-local(feet[1].x,feet[1].z,yaw)[1];
        const contactHeight = clamp(meet,.4,1.1);
        let pose, rate = 9;
        if (serving) {
          const progress = game.toss?.progress ?? 0, wind = Math.sin(Math.PI*progress), strike = progress**3;
          pose = {
            l:[serveHold.x-.09*wind,serveHold.y-.105-.27*progress,serveHold.z+.22*progress],
            r:[serveContact.x-.251+.1*wind,serveContact.y-.09*(1-strike)-.16*wind,serveContact.z+.086+.27*(1-strike)+.18*wind],
            turn:root.quaternion.clone().setFromAxisAngle(new V(0,0,1),-Math.PI/2-.58*wind),
            yaw:-.3*(1-strike), pitch:-.2};
          // The ball leaves this hand, so it has to be exactly there.
          rate = sinceStage < .25 && !game.toss ? 16 : 60;
        } else if (striking) {
          const contact = sinceHit < .055;
          pose = strokePose(contact ? "contact" : "follow",stroke.kind,stroke.side,stroke.height,stroke.fore);
          rate = contact ? 55 : 15;
        } else if (over && sinceStage > .3 && game.rallyWinner) {
          const won = game.rallyWinner === player.side, pump = Math.abs(Math.sin(sinceStage*7))*Math.max(0,1-sinceStage/1.8);
          pose = !won
            ? {r:[.33,.8,-.12], tip:[.1,-.75,-.6], face:[1,0,0], l:[-.31,.8,-.08], yaw:.05, pitch:-.24}
            : game.stage === "gameOver"
            ? {r:[.42,1.78+.07*pump,-.12], tip:[.2,1,0], face:[0,0,-1], l:[-.42,1.8+.07*pump,-.12], yaw:0, pitch:.03}
            : {r:[.32,.98,-.28], tip:[-.05,.75,-.6], face:[1,0,0], l:[-.27,1.38+.2*pump,-.32], yaw:-.16, pitch:-.02};
          rate = 7;
        } else {
          // Paddle up and both hands in front, or arms pumping during a run.
          const breathe = .008*Math.sin(time*2.6+player.index*2);
          const swingArm = clamp(stride,-.7,.7)*run;
          const r = [.25+.1*run,1.1+breathe-.06*run,-.42+.17*run], l = [-.1-.24*run,1.08+breathe-.04*run,-.43+.24*run];
          pose = {r:[r[0],r[1]+Math.abs(swingArm)*.08,r[2]+swingArm*.42], l:[l[0],l[1]+Math.abs(swingArm)*.1,l[2]-swingArm*.5],
            tip:[-.25+.2*run,.9,-.3-.4*run], face:[-.2,0,-1], yaw:-swingArm*.22, pitch:-.2-.1*run};
          if (!alert) { pose.r = [.33,.95+breathe,-.3]; pose.tip = [0,.35,-.9]; pose.l = [-.3,.86+breathe,-.14]; pose.pitch = -.08; }
          if (windup > .02) {
            const kind = high ? "smash" : soft ? "dink" : "drive";
            const back = strokePose("back",kind,passing,contactHeight,forehand || high), t = windup;
            for (const key of ["r","l"]) pose[key] = pose[key].map((v,i) => v+(back[key][i]-v)*t);
            pose.turn = aim(pose.tip,pose.face).slerp(aim(back.tip,back.face),t);
            pose.yaw += (back.yaw-pose.yaw)*t;
            pose.pitch += (back.pitch-pose.pitch)*t;
            rate = 13;
          }
        }
        moveTo(pose,jumped ? 1 : dt,rate);

        // Hips sink when moving, waiting and bending, and dip between steps.
        const lifted = Math.max(feet[0].lift,feet[1].lift);
        const down = .045*alert*(1-.3*run)+.03*run+.035*nearNet*alert+.17*low+.045*land;
        height += (.955-down-height)*ease(dt,18);
        const drive = [(vx*f*Math.cos(facing)-vz*f*Math.sin(facing)), (vx*f*Math.sin(facing)+vz*f*Math.cos(facing))];
        lean.roll += (clamp(-drive[0]*.035,-.16,.16)-lean.roll)*ease(dt,9);
        body.position.set(0,height+lifted*.22+spring*.035,0);
        body.rotation.set(lean.pitch-.2*low+clamp(drive[1]*.022,-.1,.08),lean.yaw,lean.roll);

        // Eyes on the ball, within what a neck can do.
        const [lx,lz] = local(ball.x,ball.z,yaw), away = Math.hypot(lx,lz);
        const settled = over && sinceStage > .3 && game.rallyWinner, sad = settled && game.rallyWinner !== player.side;
        const lookY = clamp(-Math.atan2(lx,Math.max(.25,-lz))-lean.yaw,-1,1);
        const lookX = sad ? -.35 : settled ? .06 : clamp(Math.atan2(ball.y-height-.7,Math.max(.6,away)),-.55,.5);
        const k = ease(dt,11);
        gaze.y += ((settled ? 0 : lookY)-gaze.y)*k;
        gaze.x += (lookX-gaze.x)*k;
        head.rotation.set(clamp(gaze.x-body.rotation.x*.8,-.6,.7),gaze.y,-lean.roll*.6);

        inverseBody.copy(body.quaternion).invert();
        feet.forEach((foot,i) => {
          const [x,z] = local(foot.x,foot.z,yaw);
          arms[i].reach(new V(x,.108+foot.lift+spring*.03,z),foot.pitch,i ? right : left);
        });
      },
      // Standing on the character screen, turned toward the camera.
      display(x, z, turn, time) {
        root.position.set(x,0,z);
        root.rotation.y = Math.PI+turn;
        // Shift weight from one leg to the other, slowly.
        const sway = Math.sin(time*.8);
        body.position.set(.018*sway,.978+.004*Math.sin(time*2),0);
        body.rotation.set(-.02,.1+.03*Math.sin(time*.6),-.02*sway);
        head.rotation.set(.02+.03*Math.sin(time*1.1),-.1+.14*Math.sin(time*.7),.02*sway);
        inverseBody.copy(body.quaternion).invert();
        const breath = .006*Math.sin(time*2);
        grip.turn.copy(aim([-.5,.82,-.3],[-.45,0,-.9]));
        arms[0].reach(new V(-.14,.108,.03),0,new V(-.21*w,.99,.02));
        arms[1].reach(new V(.145,.108,-.05),0,new V(.33*w,1.05+breath,-.2));
        px = pz = undefined;
      },
      dispose() {
        root.parent?.remove(root);
        for (const thing of owned) thing.dispose();
      },
    };
  }

  // The face occupies the middle of a texture wrapped around the head.
  function paintFace(c, a) {
    const X = angle => 256+angle/(2*Math.PI)*512, Y = y => 512-(y+.135)/.27*512;
    c.fillStyle = css(a.skin); c.fillRect(0,0,512,512);
    const tint = (x,y,r,color,alpha) => {
      const g = c.createRadialGradient(x,y,0,x,y,r);
      g.addColorStop(0,color+alpha); g.addColorStop(1,color+"00");
      c.fillStyle = g; c.fillRect(x-r,y-r,2*r,2*r);
    };
    const deep = css(shade(a.skin,.62)), brow = css(shade(a.hairColor,.8));
    for (const d of [-1,1]) {
      const x = X(d*.37), y = Y(.012);
      tint(X(d*.62),Y(-.045),44,"#e0604a","38");
      tint(x,y-6,34,deep,"50");
      c.save(); c.translate(x,y); c.scale(d,1);
      // Almond-shaped eye with iris, catchlight, lash line and brow.
      c.beginPath(); c.moveTo(-15,3); c.quadraticCurveTo(-3,-13,16,-3); c.quadraticCurveTo(3,11,-15,3); c.closePath();
      c.fillStyle = "#fbf7f2"; c.fill();
      c.save(); c.clip();
      c.fillStyle = "#4a2f20"; c.beginPath(); c.ellipse(0,-1,6.6,9,0,0,7); c.fill();
      c.fillStyle = "#120c0a"; c.beginPath(); c.ellipse(0,-1,3.3,4.6,0,0,7); c.fill();
      c.fillStyle = "#ffffff"; c.beginPath(); c.ellipse(-2*d,-5,1.8,2.4,0,0,7); c.fill();
      c.restore();
      c.strokeStyle = "#1c1210"; c.lineWidth = 3.4; c.lineCap = "round";
      c.beginPath(); c.moveTo(-15,2); c.quadraticCurveTo(-3,-14,17,-4); c.stroke();
      c.strokeStyle = deep; c.globalAlpha = .5; c.lineWidth = 1.6;
      c.beginPath(); c.moveTo(-13,5); c.quadraticCurveTo(3,13,14,0); c.stroke();
      c.globalAlpha = 1; c.strokeStyle = brow; c.lineWidth = 7;
      c.beginPath(); c.moveTo(-15,-27); c.quadraticCurveTo(2,-39,20,-28); c.stroke();
      c.restore();
    }
    tint(256,Y(-.05),15,deep,"70");
    for (const d of [-1,1]) { c.fillStyle = deep; c.beginPath(); c.ellipse(256+d*5,Y(-.047),2.6,2.6,0,0,7); c.fill(); }
    // A light smile.
    const my = Y(-.076), lip = css(shade(a.skin,.72));
    tint(256,my+18,24,deep,"38");
    c.fillStyle = "#b4544c"; c.globalAlpha = .72;
    c.beginPath(); c.moveTo(231,my-3); c.quadraticCurveTo(246,my-6,256,my-3); c.quadraticCurveTo(266,my-6,281,my-3);
    c.quadraticCurveTo(256,my+19,231,my-3); c.fill();
    c.globalAlpha = 1; c.strokeStyle = lip; c.lineWidth = 2.6;
    c.beginPath(); c.moveTo(228,my-5); c.quadraticCurveTo(256,my+8,284,my-5); c.stroke();
  }

  Object.assign(PB,{createAthlete});
})(globalThis);
