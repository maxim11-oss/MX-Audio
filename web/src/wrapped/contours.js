// Ein WebGL-Kontext für alle Formate. Die Leinwand bleibt Quelle für den 2D-Spieler
// und den PNG-Export. Die Farben eines Feldes sind gleichabständige Höhenstufen.
const vertex = `
attribute vec2 point;
varying vec2 uv;
void main(){
  uv = .5 + point * vec2(.5,-.5);
  gl_Position = vec4(point,0.,1.);
}`;

const fragment = `
precision highp float;
varying vec2 uv;
uniform vec2 size;
uniform vec3 fromScene, toScene; // Form, Sekunden, Zeile der Farbtafel
uniform float progress, period;
uniform vec3 shock; // Mitte im Bild, Sekunden seit dem Einschlag (negativ: keiner)
uniform sampler2D ramps;
uniform sampler2D noiseMap;
const float tau = 6.2831853;
vec2 noise(vec2 p) {
  vec2 f = fract(p);
  return texture2D(noiseMap,(floor(p)+f*f*(3.-2.*f)+.5)/256.).rg-.5;
}
mat2 rotation(float a) { return mat2(cos(a),sin(a),-sin(a),cos(a)); }

// Höhe und Helligkeit. Der Raum ist in Einheiten der kurzen Bildschirmseite gemessen.
vec2 field(float shape, vec2 u, float t, float open) {
  bool wide = size.x>size.y;
  vec2 p = (u-.5)*size;
  vec2 n=noise(p*2.65+t*vec2(.23,-.17));
  vec2 b=noise(p*5.1+n*.55-vec2(.16*t,.2*t));
  if (shape<.5) {
    vec2 center = wide ? vec2(.72,.50) : vec2(.5,.394);
    float radius = (wide ? min(.416,size.x*.238) : min(.404,size.y*.203));
    vec2 q = rotation(.29)*((u-mix(center,vec2(.5),open))*size)/(radius*(.76+.24*smoothstep(0.,1.,t)+4.5*open));
    float d=length(q);
    if (d>1.003) {
      // Vom Äquator auslaufende Strömung und abgelöste Wirbel am Bildrand.
      float angle=atan(q.y,q.x);
      float bend=.15*sin(3.*angle+t)+.095*n.x+.054*b.y;
      float ring=d-1.29-bend;
      float flow=q.y-.51*sin(1.59*q.x+t*.56)+.24*n.y+.09*b.x;
      float stream=max(1.-abs(flow)*2.29,.74-abs(flow-.57)*5.);
      float edge=min(u.y,1.-u.y)+.045*sin(u.x*7.+t*.6)+.041*n.y+.018*b.x;
      float skirt=(1.-abs(edge-.028)*9.1)*(wide ? 1. : 1.-smoothstep(.068,.119,1.-u.y)*step(.5,u.y));
      float crown=max(stream,.91-abs(ring)*4.3)*smoothstep(.955,1.12,d);
      float mask=wide ? smoothstep(.445,.565,u.x) : 1.-smoothstep(.537,.626,u.y);
      float h=max(crown*mask,skirt);
      return vec2((h+.075*sin(h*22.)+.09*b.y)*smoothstep(.0,.83,t),1.);
    }
    float z=sqrt(max(0.,1.-d*d));
    vec2 xy=rotation(-.46*t)*vec2(q.x,z);
    // Kugelkoordinaten ohne Naht am Meridian
    vec2 a=xy*2.7+vec2(q.y*1.1,q.y*2.9);
    vec2 n=noise(a+8.);
    vec2 b=noise(a*2.15+.62*n+vec2(.14*t,q.y*2.));
    float land= .235 + n.x*1.22 + n.y*.34 + b.x*.46 + .12*noise(a*5.+b*.8).y;
    land+=.105*sin(6.*xy.y-7.*q.y+4.*n.y);
    float rim = .15*pow(d,10.)+.33*smoothstep(.986,1.,d);
    land+=.033*sin(land*42.);
    return vec2(max(land,rim), (.77+.23*z-.12*q.y)*(1.-smoothstep(.995,1.003,d)));
  }
  if (shape<1.5) {
    // Unabhängige Flanken mit Wirbeln statt eines periodischen Wellenzugs.
    vec2 q=wide ? p.yx : p;
    float axis=wide ? size.x : size.y;
    float x=q.x+.13*n.y, y=abs(q.y)/axis;
    float drift=.047*sin(7.*x+t*.83)+.044*n.x+.019*b.y;
    float wave=y-.13*x*x+drift;
    float core=abs(wave-.395-.049*sin(t*.97+q.y*3.));
    float echo=abs(wave-.287-.052*cos(t*1.13-6.*x)+.027*b.x);
    float h=max(1.05-core*8.4+.22*n.y,.85-echo*15.+.22*b.x);
    h=max(h,.87-abs(wave-.567)*11.+.27*n.y);
    if(period<.5) h*=.86+.25*sin(14.*x+7.*wave-2.8*t);
    if(period>.5 && period<1.5) h+=.13*sin(52.*wave+t*1.6);
    h+=.095*sin(25.*h+x*12.-t)+.047*sin(47.*wave+t*2.)+.15*b.y;
    return vec2(h*smoothstep(.204,.298,y),1.);
  }
  if (shape<2.5) {
    // Eine Strömung spaltet sich in immer kleinere Tropfen.
    vec2 q = wide ? vec2((u.y-.5)*1.13,u.x-.29) : vec2(u.x-.5,(u.y-.325)*1.45);
    q.y+=q.x*.18+.07*n.x+.018*b.y;
    float flow=q.y+.095*sin(q.x*6.+t*.65)+.035*sin(q.x*11.-t);
    float j = floor(flow*5.4+.5);
    float d = length(vec2((fract(flow*5.4+.5)-.5)*2.85,(q.x-.42*sin(j*4.+t*.69))*2.36));
    float h = 1.18-d+.20*n.y+.092*b.x;
    float margin = wide ? 1.-smoothstep(.448,.554,u.x) :
      smoothstep(.035,.18,abs(u.y-.139+.034*sin(u.x*4.+t))) * (1.-smoothstep(.408,.527,u.y));
    if (period<1.5) {
      vec2 local=(u-(wide ? vec2(.288,.514) : vec2(.5,.368)))*size;
      float radius=length(local);
      float rim=radius-.425+.091*n.y+.041*b.x;
      h=max(h,1.-abs(rim)*9.+.14*sin(6.*atan(local.y,local.x)+t));
      margin=wide ? 1.-smoothstep(.46,.538,u.x) : 1.-smoothstep(.497,.611,u.y);
    }
    return vec2((h+.08*sin(18.*d))*margin,1.);
  }
  if (shape<3.5) {
    // Lichtspuren auf einer nach außen laufenden Spiralbahn
    vec2 q=p*(wide ? vec2(.72,1.) : vec2(1.,.72));
    float r=length(q), a=atan(q.y,q.x);
    float lane = (a-.38*r+.036*sin(t)+.019*n.x)*36./tau;
    float seed=texture2D(noiseMap, vec2((mod(floor(lane),36.)+64.5)/256.,.5)).r;
    float tail=fract(r*1.45-t*(.19+seed*.12)+seed*9.);
    float trail = abs(fract(lane)-.5)*8.+abs(tail-.48)*2.9;
    float light=smoothstep(.29,.64,r)*(.18+.21*n.y+.12*sin(5.*a+t));
    float mask = wide ? smoothstep(.036,.16,abs(u.y-.33)+.52*(u.x-.48)) : smoothstep(.041,.125,abs(u.y-.206));
    return vec2(max(light,(1.-trail)*smoothstep(.28,.65,r)*mask),1.);
  }
  if (shape<4.5) {
    vec2 center=wide ? vec2(.313,.5) : vec2(.5,.445);
    vec2 q=(u-center)*size;
    float r=length(q)/(wide ? min(.401,size.x*.245) : min(.446,size.y*.236));
    float a=atan(q.y,q.x);
    float angle = a*7.+t*.83-r*5.8+.87*n.x;
    float petal=sin(angle)*.089+.036*sin(2.*angle-.8*t)+.09*n.y;
    float ridge=abs(r-1.024-petal);
    float h=1.-ridge*5.05+.28*b.x+.18*sin(5.*a-t)+.115*sin(55.*ridge+.84*t);
    h=max(h, (.57+.35*n.y-abs(r-1.29-petal)*9.)*smoothstep(.02,.84,sin(3.*a+t)));
    return vec2(h*(wide ? 1.-smoothstep(.54,.611,u.x) : 1.-smoothstep(.666,.727,u.y)),1.);
  }
  vec2 center=wide ? vec2(.288,.514) : vec2(.5,.368);
  vec2 q=(u-center)*size;
  float r=length(q);
  float a=atan(q.y,q.x);
  float mask=wide ? 1.-smoothstep(.443,.54,u.x+.037*n.y+.013*b.x) : 1.-smoothstep(.518,.624,u.y);
  float drift=.054*n.x+.025*b.y;
  if (shape>13.5) {
    // Die Konturen rahmen die Datenzeichnung. Rechts (hochkant unten) bleibt der Text frei.
    bool right = wide && (shape>17.5 || (shape>15.5 && shape<16.5));
    vec2 v=(u-(wide ? vec2(right?.725:.275,.51) : vec2(.5,.33)))*size;
    float m=wide ? 1.-smoothstep(.414,.542,right?1.-u.x:u.x) : 1.-smoothstep(.45,.577,u.y);
    float h;
    if(shape<14.5) {
      // Schallwellen brechen an den beiden Seiten auf.
      float ray=sin(a*8.+r*5.-t*1.6);
      h=1.-abs(length(v)-.57+.065*ray+drift)*7.4+.2*b.y;
      h*=smoothstep(.1,.45,abs(v.x)+.1*n.x);
    } else if(shape<15.5) {
      float ridge=v.y+.28-.37*abs(v.x)+.084*sin(8.*v.x+t)+drift;
      h=max(.87-abs(ridge)*8.,.78-abs(ridge+.221)*13.);
    } else if(shape<16.5) {
      vec2 z=rotation(.67)*v;
      float fan=z.x+.07*sin(8.*z.y-t)+drift;
      h=1.-abs(fract(fan*4.+.31*t)-.5)*3.-.99*abs(z.y);
      h*=smoothstep(.22,.4,length(v));
    } else if(shape<17.5) {
      float coast=length(v*vec2(.81,1.))+.186*n.y+.089*b.x+.051*sin(6.*a+t);
      h=max(.86-abs(coast-.482)*6.,.73-abs(coast-.713)*13.);
    } else {
      vec2 z=rotation(-.37)*v;
      float orbit=length(z*vec2(.66,1.65))+.051*n.y+drift;
      h=max(1.-abs(orbit-.405)*11.,.79-abs(length(v)-.43+drift)*14.);
    }
    return vec2((h+.091*sin(26.*h)+.08*b.x)*m,1.);
  }
  if (shape>11.5) {
    vec2 v=(u-.5)*(wide ? vec2(1.,.945) : vec2(.786,1.19));
    float theta=atan(v.y,v.x);
    float dist=length(v);
    if(shape<12.5) {
      // Zwei Stränge verflechten sich und umlaufen die Tagespunkte.
      float curve=dist-.453+drift*.55;
      float braid=.062*sin(6.*theta-1.7*t+.82*n.y);
      float strand=min(abs(curve+braid),abs(curve-braid));
      float h=1.-strand*18.+.15*sin(3.*theta+t)+.11*b.x;
      return vec2(h*smoothstep(.34,.389,dist),1.);
    }
    float yy=abs(u.y-.5)+drift+.063*sin(u.x*9.+t);
    float wave=yy+.05*cos(17.*u.x-t+2.*n.y);
    float h=max(1.-abs(wave-.389)*8.,.95-abs(yy-.496)*12.);
    h+=.135*sin(34.*wave+2.*t)+.14*b.x;
    return vec2(h*smoothstep(wide?.164:.108,wide?.303:.24,abs(u.y-.5)),1.);
  }
  if(shape>5.5) {
    float h;
    if(shape<6.5) {
      // Sieben gegeneinander verschobene Bänder
      vec2 v=rotation(-.33)*q;
      float j=clamp(floor(v.x*7.+.5),-3.,3.);
      float dx=v.x*7.-j+.31*n.x+.13*b.x;
      float dy=v.y+.106*sin(j*1.61+t*1.83);
      h=1.07-length(vec2(dx*1.92,dy*1.97))+.21*n.y;
      h*=smoothstep(.115,.262,r);
    } else if(shape<7.5) {
      float twist=sin(3.*a+1.6*t+.7*n.y);
      float path=r-.358-.068*twist+drift;
      h=max(1.03-abs(path)*6.37,.84-abs(path-.184)*15.);
      h+=.127*sin(a*5.+t)+.062*cos(88.*path);
    } else if(shape<8.5) {
      float edge=mix(max(abs(q.x),abs(q.y)),r,.34);
      if (period>.5 && period<1.5) edge=mix(edge,r,.13);
      h=(.973-abs(edge-.49+drift+.069*sin(4.*a+t))*6.32)*smoothstep(.416,.539,edge);
    } else if(shape<9.5) {
      vec2 v=rotation(.48)*q;
      float disk=length(v*vec2(.82,1.35))+.06*n.x;
      h=max(1.1-abs(disk-.465)*8.,.9-abs(disk-.66)*13.)+.13*cos(a*4.-t);
    } else if(shape<10.5) {
      float ray=sin(12.*a+3.*r-t+n.x*1.36);
      float corona=abs(r-.438+drift-.036*ray);
      h=1.03-corona*7.7+.17*sin(a*5.+t)+.17*b.y;
    } else {
      float shell=r-.416+.058*cos(5.*a+1.4*t)+drift;
      h=1.-abs(shell)*7.4+.19*sin(4.*a-t);
      h=max(h,.86-abs(shell-.196)*12.);
    }
    return vec2((h+.067*sin(24.*h)+.08*b.x)*mask,1.);
  }
  q = wide ? vec2(u.x-.24,(u.y-.437)*.61) : vec2(u.x-.5,u.y-.331);
  float curve=q.y+.048*sin(q.x*9.2+t*.64)+.042*n.y+.023*b.x;
  float ribbon=1.-abs(curve)*11.+.17*sin(q.x*10.+t)+.08*cos(94.*curve);
  float edge = 1.-abs(u.y-.995+.029*sin(u.x*9.+t*.6)+.02*n.x)*17.;
  mask = wide ? (1.-smoothstep(.36,.477,u.x))*(1.-smoothstep(.064,.141,abs(q.y))) :
    smoothstep(.229,.289,u.y)*(1.-smoothstep(.404,.472,u.y));
  return vec2(max(ribbon*mask,edge),1.);
}
vec3 lookup(float row,float h){
  float level=clamp(h,0.,1.);
  float seam=smoothstep(.84,1.,fract(level*13.));
  return texture2D(ramps,vec2(level,row)).rgb*(1.-.19*seam)+.034*seam;
}
void main() {
  float k=progress;
  float pulse=4.*k*(1.-k);
  vec2 u=uv;
  if(pulse>0.) {
    vec2 warp=noise(uv*3.6+k);
    u+=pulse*(.129*warp+.089*vec2(sin(uv.y*8.+k*4.),cos(uv.x*6.-k*5.)));
  }
  float wave=0.;
  if(shock.z>0.) {
    // Eine Druckwelle läuft durch die Farbfelder und schiebt die Höhenlinien vor sich her.
    vec2 away=(uv-shock.xy)*size;
    float r=length(away);
    float front=(r-.16-1.5*shock.z)*5.2;
    wave=exp(-front*front-1.55*shock.z);
    u-=away/max(r,.01)*wave*.15/size;
  }
  vec2 f=field(toScene.x,u,toScene.y,0.);
  vec3 rgb;
  if(k<1.) {
    vec2 old=field(fromScene.x,u,fromScene.y,k);
    f=mix(clamp(old,0.,1.),clamp(f,0.,1.),k);
    float tide=noise(u*3.4-k).x;
    f.x+=pulse*(.31+.93*tide+.14*sin(9.*u.y+5.*k));
    // Eine schmale bewegte Front wechselt die Palette ohne graue Mischfarben.
    float front=smoothstep(.457,.543,k+pulse*(.47*tide+.28*(u.x-.5)));
    rgb=mix(lookup(fromScene.z,f.x),lookup(toScene.z,f.x),front);
  } else rgb=lookup(toScene.z,f.x);
  rgb+=wave*(.09+.6*clamp(f.x,0.,1.))*mix(rgb,vec3(1.),.35);
  float grain=texture2D(noiseMap,gl_FragCoord.xy/256.).b-.5;
  gl_FragColor=vec4(rgb*f.y+.044*grain,1.);
}`;

function build() {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('Konturfelder:', gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return null;
  }
  gl.useProgram(program);
  const point = gl.getAttribLocation(program, 'point');
  const vertices = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(point);
  gl.vertexAttribPointer(point, 2, gl.FLOAT, false, 0, 0);
  const uniform = (name) => gl.getUniformLocation(program, name);
  const textures = [];
  function texture(unit, name, wrap) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    textures[unit] = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, textures[unit]);
    gl.uniform1i(uniform(name), unit);
    for (const key of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, key, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  }
  texture(1, 'noiseMap', gl.REPEAT);
  let seed = 121;
  const noise = Uint8Array.from({ length: 256 * 256 * 4 }, () => (seed = Math.imul(seed, 1664525) + 1013904223 | 0) >>> 24);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, noise);
  texture(0, 'ramps', gl.CLAMP_TO_EDGE);
  const table = document.createElement('canvas');
  table.width = 256;
  table.height = 2;
  const pen = table.getContext('2d');
  const period = uniform('period');
  const from = uniform('fromScene'), to = uniform('toScene'), size = uniform('size'), progress = uniform('progress'), shock = uniform('shock');
  let last, next;
  canvas.addEventListener('webglcontextlost', (event) => {
    if (draw === render) event.preventDefault();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    if (draw === render) releaseContours();
  });
  render.close = () => {
    canvas.width = canvas.height = 1;
    if (gl.isContextLost()) return;
    gl.useProgram(null);
    gl.deleteProgram(program);
    gl.deleteBuffer(vertices);
    textures.forEach((tex) => gl.deleteTexture(tex));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  };
  return render;
  function render({ ctx, w, H, t, info, hit, quality = 1, exporting }, scene, before, k) {
    if (gl.isContextLost()) return false;
    const prev = before?.scene ?? scene;
    if (next !== scene || last !== prev) {
      [prev, scene].forEach(({ ramp }, i) => {
        const color = pen.createLinearGradient(0, 0, 256, 0);
        ramp.forEach((value, j) => color.addColorStop(j / (ramp.length - 1), value));
        pen.fillStyle = color;
        pen.fillRect(0, i, 256, 1);
      });
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, table);
      last = prev;
      next = scene;
    }
    const limit = exporting ? 1350000 : (w > H ? 740000 : 480000) * quality ** 2;
    const scale = Math.min(ctx.canvas.width / w, Math.sqrt(limit / (w * H)));
    const width = Math.round(w * scale), height = Math.round(H * scale);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    }
    gl.uniform1f(period, info.kind === 'week' ? 0 : info.kind === 'month' ? 1 : 2);
    gl.uniform2f(size, w / 1080, H / 1080);
    gl.uniform3f(from, prev.shape, (before?.t || 0) + t, .25);
    gl.uniform3f(to, scene.shape, t, .75);
    gl.uniform1f(progress, k);
    gl.uniform3f(shock, hit.x / w, hit.y / H, hit.age > 0 && hit.age < 2.4 ? hit.age : -1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (gl.isContextLost()) return false;
    ctx.drawImage(canvas, 0, 0, w, H);
    return true;
  }
}

let draw;
export function releaseContours() {
  const current = draw;
  draw = undefined;
  current?.close();
}

export function contours(f, scene, before, k) {
  if (draw === undefined) {
    try { draw = build(); } catch { draw = null; }
  }
  if (draw?.(f, scene, before, k)) return;
  fallback(f, scene, before, k);
}

// Ohne WebGL bleiben konzentrische, leicht versetzte Bahnen. Auch beim Kontextverlust
// wird die Szene weiter aus den Originaldaten gezeichnet.
function fallback({ ctx, w, H, wide, t }, scene, before, k) {
  const { shape, ramp } = k < .5 ? before.scene : scene;
  ctx.fillStyle = ramp[0];
  ctx.fillRect(0, 0, w, H);
  const swell = 1 + .68 * Math.sin(Math.PI * k);
  const ring = (x, y, rx, ry, angle, solid = false) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    const colors = solid ? [...ramp, ...ramp.slice().reverse(), ...ramp] : [...ramp, ...ramp.slice().reverse()];
    colors.forEach((color, i) => {
      const h = i / colors.length;
      const r = (1 - (solid ? 1 : .419) * h) * swell;
      ctx.beginPath();
      ctx.ellipse(rx * .075 * Math.sin(7 * h + t), ry * .084 * Math.cos(10 * h + t), rx * r, ry * r, .14 * Math.sin(5 * h + t), 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    });
    ctx.restore();
  };
  if (shape === 0) {
    const r = wide ? Math.min(449, w * .238) : Math.min(436, H * .203);
    const x = w * (wide ? .72 : .5), y = H * (wide ? .5 : .394);
    ring(x, y, r * 1.06, r * 1.06, -.33);
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
    for (let i = 0; i < 4; i++) {
      const a = i * 1.64 + t * .58;
      ring(x + r * Math.cos(a) * .81, y + r * Math.sin(a) * .81, r * .755, r * .423, a + .93, true);
    }
    ctx.restore();
  } else if (shape >= 14) {
    const right = shape === 16 || shape === 18;
    const x = w * (wide ? right ? .725 : .275 : .5);
    const y = H * (wide ? .51 : .33);
    const r = Math.min(w * (wide ? .218 : .49), H * (wide ? .47 : .193));
    ctx.save();
    ctx.beginPath();
    ctx.rect(wide && right ? w * .5 : 0, 0, w * (wide ? .5 : 1), H * (wide ? 1 : .55));
    ctx.clip();
    if (shape === 15) ring(x, y, r, r * .8, -.23);
    else if (shape === 16) ring(x, y, r * .56, r * 1.15, .69);
    else if (shape === 18) ring(x, y, r * 1.46, r * .49, -.37);
    else ring(x, y, r, r * (shape === 17 ? .85 : 1), -.3, shape === 17);
    ctx.restore();
  } else if (shape === 1 || shape >= 12 || shape === 3) {
    if (wide && shape === 1) {
      for (const x of [-w * .245, w * 1.245]) ring(x, H / 2, w * .482, H, 0);
    } else {
      for (const y of [-H * .38, H * 1.38]) ring(w / 2, y, w * .83, H * .534, 0);
    }
  } else if (shape === 5) {
    ring(0, H * .367, w * (wide ? .403 : .65), H * .072, 0);
  } else if (shape === 6) {
    for (let i = -3; i <= 3; i++) {
      ring(w * (wide ? .288 : .5) + i * 136, H * (wide ? .51 : .365) + 71 * Math.sin(t + i), 64, 385, .31, true);
    }
  } else if (shape === 4) {
    const r = wide ? Math.min(433, w * .245) : Math.min(482, H * .236);
    const x = w * (wide ? .313 : .5), y = H * (wide ? .5 : .445);
    ring(x, y, r * 1.236, r * 1.236, .38);
    ctx.beginPath();
    ctx.arc(x, y, r * .812, 0, Math.PI * 2);
    ctx.fillStyle = ramp[0];
    ctx.fill();
  } else {
    const r = Math.min(w * (wide ? .259 : .484), H * (wide ? .464 : .235));
    ring(w * (wide ? .288 : .5), H * (wide ? .51 : shape === 2 ? .328 : .365), r, shape === 2 ? r * .747 : r, .15);
  }
  if (shape === 0 || shape === 5) ring(w * .43, H * 1.19, w * .88, H * .257, 0);
}
