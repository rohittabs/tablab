// On Stage: the haze and the light beams, drawn by one WebGL shader. Without WebGL the canvas stays
// clear and the CSS gradient behind it shows instead.

const LAMPS = 12;
const VERTEX = 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }';
const FRAGMENT = `precision highp float;
uniform vec2 size; uniform float time, flash, day, horizon, level;
uniform vec3 haze, hot, dark;
uniform vec4 lamp[${LAMPS}]; // x, y, angle, brightness
uniform float spread[${LAMPS}];
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float cloud(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a*noise(p); p = p*2.03 + 17.; a *= .5; } return s; }
void main(){
  vec2 p = gl_FragCoord.xy / size.y; p.y = 1. - p.y;
  float wide = size.x / size.y, grain = hash(gl_FragCoord.xy + fract(time)*61.) - .5;
  if (day > .5) { // an open air stage at sunset
    vec2 s = vec2((p.x/wide - .62)*wide, p.y - horizon + .17); float r = length(s);
    vec3 col = mix(vec3(.98, .36, .42), vec3(1., .63, .4), smoothstep(-.05, horizon*.75, p.y));
    col = mix(col, vec3(1., .86, .62), smoothstep(horizon*.55, horizon*1.02, p.y));
    col += vec3(1., .8, .5)*(.06/(r*r*9. + .12));
    col = mix(col, vec3(1., .985, .93), smoothstep(.128, .122, r));
    float band = smoothstep(.48, .72, cloud(vec2(p.x*1.1 + time*.012, p.y*9.)));
    col = mix(col, vec3(1., .93, .82), band*.34*smoothstep(horizon, .02, p.y));
    gl_FragColor = vec4(col + flash*.12 + grain*.022, 1.);
    return;
  }
  float fog = cloud(vec2(p.x*1.7 - time*.035, p.y*2.4 + time*.02)), smoke = cloud(vec2(p.x*3.4 + time*.06, p.y*4.2 - time*.03));
  vec2 q = vec2((p.x/wide - .5)*1.25, p.y - horizon);
  float glow = exp(-dot(q*vec2(1.35, 2.1), q*vec2(1.35, 2.1)));
  vec3 col = haze*(.15 + .74*glow)*(.42 + 1.2*fog)*level + dark;
  col += mix(haze, hot, .35)*pow(glow, 6.)*(.3 + .5*smoke)*level;
  for (int i = 0; i < ${LAMPS}; i++) {
    float I = lamp[i].w; if (I < .004) continue;
    vec2 v = p - lamp[i].xy, d = vec2(sin(lamp[i].z), cos(lamp[i].z));
    float along = dot(v, d), side = v.x*d.y - v.y*d.x, w = .007 + max(along, 0.)*spread[i];
    float beam = smoothstep(-.004, .01, along)*exp(-side*side/(w*w)*1.5)*exp(-along*1.25)*(.35 + .0065/w)*(.5 + 1.1*smoke);
    float rim = exp(-pow(abs(side)/w - .92, 2.)*18.)*exp(-along*1.6)*.16*step(0., along); // the hard edge of a beam in smoke
    vec3 tint = mix(haze*1.25, hot, clamp(I*.62, 0., 1.));
    col += tint*(beam + rim)*I*2.15 + hot*I*(.0005/(dot(v, v) + .00011)) + hot*I*I*.26*exp(-abs(v.y)*170.)*exp(-abs(v.x)*4.);
  }
  col += hot*flash*(.22 + .5*glow);
  col = 1. - exp(-col*1.28);
  col = mix(dark, col, smoothstep(1.35, .35, length(q*vec2(1.25, .9)))*.86 + .14);
  gl_FragColor = vec4(col + grain*.026, 1.);
}`;

export class Lights {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!this.gl) return;
    this._build();
    // Phones take the graphics away from pages in the background; start again when it comes back.
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.ready = false;
    });
    canvas.addEventListener('webglcontextrestored', () => this._build());
  }

  _build() {
    const gl = this.gl;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    this.ready = !!gl.getProgramParameter(program, gl.LINK_STATUS);
    this.canvas.hidden = !this.ready;
    if (!this.ready) return;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(program, 'a');
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    this.at = {};
    for (const n of ['size', 'time', 'flash', 'day', 'horizon', 'level', 'haze', 'hot', 'dark', 'lamp', 'spread']) this.at[n] = gl.getUniformLocation(program, n);
  }

  /** Haze needs few pixels, so it is drawn small and stretched. */
  resize(w, h) {
    const k = w > 1000 ? 0.62 : w > 600 ? 0.8 : 1.1;
    this.canvas.width = Math.round(w * k);
    this.canvas.height = Math.round(h * k);
    if (this.gl) this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  /** o: { room, time, flash, level, horizon, lamps: Float32Array(48), spread: Float32Array(12) } */
  draw(o) {
    if (!this.ready) return;
    const { gl, at } = this;
    gl.uniform2f(at.size, this.canvas.width, this.canvas.height);
    gl.uniform1f(at.time, o.time);
    gl.uniform1f(at.flash, o.flash);
    gl.uniform1f(at.level, o.level);
    gl.uniform1f(at.horizon, o.horizon);
    gl.uniform1f(at.day, o.room.day ? 1 : 0);
    for (const k of ['haze', 'hot', 'dark']) gl.uniform3fv(at[k], o.room[k]);
    gl.uniform4fv(at.lamp, o.lamps);
    gl.uniform1fv(at.spread, o.spread);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
