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

    // Serve targets are in player space, independent of torso lean and footwork.
    let serveWeight = 0, tossProgress = 0;
    let ready = 0, low = 0, shuffle = 0, dink = 0, lift = 0, side = 0, contactY = 0, show = 0;
    const inverseBody = body.quaternion.clone();
    const L = size.limb, sx = .19*w;
    const sides = [-1,1].map(d => {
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
      const palm = baked(hand), grip = d === 1;
      palm.oval(a.skin,0,.026,0,.03,.04,.0185);
      for (let i = 0; i < 4; i++) palm.oval(shade(a.skin,.97),(i-1.5)*.0145,grip ? .05 : .068,grip ? -.021 : -.007,.0078,grip ? .019 : .026,.0085,[grip ? 1.1 : .3,0,0],8);
      palm.oval(a.skin,-d*.031,.032,-.012,.0085,.024,.0095,[.4,0,d*.6],8);
      palm.done();
      return (phase,run,swing,reach) => {
        const stride = d*Math.sin(phase)*run;
        const hip = new V(d*.098*w,body.position.y-.06,0);
        // A wide base and short side steps keep the feet from crossing at the line.
        const width = (.225+.065*ready+.04*low)*(1-show)+.135*show;
        const ankle = foot.position.set(d*(width+shuffle*.075*Math.sin(phase)),
          .108+Math.max(0,d*Math.cos(phase))*run*(.16-.10*ready),
          (d*.098)*(1-show)-show*d*.03+stride*.24*(1-shuffle)-Math.max(0,d*side)*low*.24);
        const k = joint(hip,ankle,new V(d*.3,0,-1),.445);
        knee.position.copy(k); thigh(hip,k); shorts(hip,k,-.12,a.bottom === "skirt" ? .4 : .62);
        calf(k,ankle); sock(k,ankle,.62,1.03);
        const shoulder = new V(d*sx,.415,0);
        const wrist = hand.position.set(d*(.34+.066*run),.083+stride*.17,-.37+stride*.19);
        if (d === 1) {
          wrist.x += reach*.14-swing*.46;
          wrist.y += swing*.47;
          wrist.z -= swing*.19+reach*.07;
          paddle.rotation.set(-.32-swing*.64,.45-swing,-1.28+swing*1.89+reach*.45);
        }
        if (ready > .001) {
          // Hold the paddle up in front, then lower it by bending the knees.
          const guard = ready*(1-swing);
          wrist.lerp(new V(d*.18,.31,-.42),guard);
          if (d === 1) paddle.quaternion.slerp(paddle.quaternion.clone().setFromEuler(
            paddle.rotation.clone().set(-.18,.12,.46)),guard);
        }
        if (low > .001) {
          const backhand = side<.1;
          const target = d<0 ? new V(-.39,1.03+.09*lift,-.28)
            : new V(clamp(side+(backhand ? .19 : -.19),-.22,.47),contactY+.13+.17*lift,-.52-.14*lift);
          target.sub(body.position).applyQuaternion(inverseBody);
          target.sub(shoulder).clampLength(0,.6).add(shoulder);
          wrist.lerp(target,low);
          if (d === 1) {
            const angle = (backhand?1:-1)*(2.12-.35*lift);
            const pose = paddle.quaternion.clone().setFromEuler(paddle.rotation.clone().set(.38,0,angle));
            paddle.quaternion.slerp(pose.premultiply(inverseBody),low);
          }
        }
        if (serveWeight > 0) {
          const wind = Math.sin(Math.PI*tossProgress), strike = tossProgress**3;
          const target = d<0
            ? new V(serveHold.x-.09*wind,serveHold.y-.105-.27*tossProgress,serveHold.z+.22*tossProgress)
            : new V(serveContact.x-.251+.1*wind,serveContact.y-.09*(1-strike)-.16*wind,
                    serveContact.z+.086+.27*(1-strike)+.18*wind);
          wrist.lerp(target.sub(body.position).applyQuaternion(inverseBody),serveWeight);
          if (d === 1) {
            const turn = paddle.quaternion.clone().setFromAxisAngle(new V(0,0,1),-Math.PI/2-.58*wind);
            paddle.quaternion.slerp(turn.premultiply(inverseBody),serveWeight);
          }
        }
        if (show > 0) {
          // Relaxed stance for the character screen: one hand on the hip.
          wrist.lerp(d<0 ? new V(-.2*w,.02,.02) : new V(.33*w,.06,-.2),show);
          if (d === 1) paddle.quaternion.slerp(paddle.quaternion.clone().setFromEuler(
            paddle.rotation.clone().set(-.25,.5,-.62)),show);
        }
        const e = joint(shoulder,wrist,new V(d*.48,-1+show*.6,.75),.3);
        elbow.position.copy(e);
        upper(shoulder,e); sleeve(shoulder,e,-.02,.5);
        lower(e,wrist); band(e,wrist,.8,.95);
        hand.quaternion.setFromUnitVectors(up,wrist.clone().sub(e).normalize());
        // The handle sits in the palm rather than at the wrist.
        if (d === 1) paddle.position.copy(wrist).add(new V(0,.03,-.008).applyQuaternion(hand.quaternion));
      };
    });

    let px, pz, phase = 0, run = 0;
    return {
      root, look,
      update(player, game, time, dt) {
        const home = player.side === "P", f = home ? 1 : -1;
        root.rotation.y = home ? 0 : Math.PI;
        show = 0;
        const dx = player.x-(px ?? player.x), dz = player.z-(pz ?? player.z);
        px = player.x; pz = player.z;
        root.position.set(px,0,pz);
        const distance = Math.hypot(dx,dz);
        run += (Math.min(1,distance/Math.max(.001,dt*3))-run)*Math.min(1,dt*15);
        phase += Math.min(.6,distance*5);
        const live = game.stage === "live", ball = game.ball;
        if (!live) ready = low = 0;
        const near = live ? clamp((4.1-Math.abs(pz))/1.35,0,1) : 0;
        ready += (near-ready)*(1-Math.exp(-dt*16));
        shuffle += ((distance>.001 ? Math.abs(dx)/distance : 0)-shuffle)*(1-Math.exp(-dt*18));
        const incoming = game.rules.lastHitter === (home ? "C" : "P");
        const proximity = clamp((2.5-Math.hypot(ball.x-px,ball.z-pz))/1.45,0,1);
        // Only the teammate who is taking the ball bends down to it.
        const taking = !game.doubles || !game.claim || game.claim === player;
        const prep = incoming && taking ? near*proximity*clamp((1.4-ball.y)/.62,0,1) : 0;
        dink = player.stroke?.kind === "dink" && player.swing > 0 ? clamp(player.swing/.15,0,1) : 0;
        lift = dink ? clamp((.30-player.swing)/.16,0,1) : 0;
        low += (Math.max(prep,dink)-low)*(1-Math.exp(-dt*24));
        if (dink || prep > .05) {
          side = dink ? player.stroke.side : clamp((ball.x-px)*f,-.62,.72);
          contactY = clamp(dink ? player.stroke.height : ball.y,.39,.91);
        }
        const swing = player.stroke?.kind === "dink" ? 0 : Math.sin(Math.PI*player.swing/.3);
        const reach = Math.max(0,1-Math.abs(ball.z-pz)/2)*clamp((ball.x-px)*f*2,-1,1);
        body.position.y = .928+run*.049*Math.abs(Math.cos(phase))+.008*Math.sin(time*3+player.index)-.073*swing-.085*ready-.14*low;
        body.rotation.set(-.275-run*.15-.26*low,.2+.65*swing-.27*reach-.36*side*low,-clamp(dx*2,-.2,.2)*f);
        // Keep the eyes level while the torso leans.
        head.rotation.set(.2+.2*low,-.15-.4*swing,0);
        const waiting = game.stage === "serveWait" || game.stage === "toss";
        serveWeight = game.server !== player ? 0 : waiting ? 1 :
          live && game.rules.hits === 1 ? Math.max(0,(player.swing-.17)/.13) : 0;
        tossProgress = game.toss?.progress ?? (waiting ? 0 : 1);
        if (serveWeight || low > .001) inverseBody.copy(body.quaternion).invert();
        for (const pose of sides) pose(phase,run,swing,reach);
      },
      // Standing on the character screen, turned toward the camera.
      display(x, z, turn, time) {
        show = 1; serveWeight = ready = low = shuffle = 0;
        root.position.set(x,0,z);
        root.rotation.y = Math.PI+turn;
        body.position.y = .985+.004*Math.sin(time*2);
        body.rotation.set(-.02,.1+.02*Math.sin(time*.9),0);
        head.rotation.set(.02+.02*Math.sin(time*1.1),-.1+.1*Math.sin(time*.7),0);
        for (const pose of sides) pose(0,0,0,0);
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
