export type Tone = readonly [number, number, number];
export type SphereLook = Readonly<{
  flow: number;
  level: number;
  think: number;
  talk: number;
  hear: number;
  dim: number;
  tones: readonly [Tone, Tone, Tone];
}>;

export const SPREAD = 1.45;
const LARGEST = 640;

const vertex = `attribute vec2 a;varying vec2 v;void main(){v=a;gl_Position=vec4(a,0.,1.);}`;
const fragment = `precision highp float;
varying vec2 v;
uniform float flow,level,think,talk,hear,dim,texel;
uniform vec3 one,two,three;
float hash(vec3 p){p=fract(p*.3183099+vec3(.1,.17,.13));p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*f*(f*(f*6.-15.)+10.);
return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
const mat3 turn=mat3(0.,.8,.6,-.8,.36,-.48,-.6,-.48,.64);
float fbm(vec3 p){float s=0.,k=.5;for(int i=0;i<3;i++){s+=k*noise(p);p=turn*p*2.03;k*=.5;}return s/.875;}
void main(){
vec2 p=v*${SPREAD.toFixed(2)};
float r=length(p);
vec2 way=r>0.?p/r:vec2(1.,0.);
float wave=noise(vec3(way*1.7,flow*1.1))-.5+.5*(noise(vec3(way*3.4,flow*1.9+4.))-.5);
float R=1.+level*(.05+.2*hear+.1*talk)*wave+level*talk*.035-think*.045;
float d=r/R;
float mask=smoothstep(R+texel,R-texel,r);
vec3 col=vec3(0.);
if(mask>0.){
vec3 n=vec3(p/R,sqrt(max(0.,1.-d*d)));
float spin=flow*.45+think*(1.-d)*2.6;
float cs=cos(spin),sn=sin(spin);
vec3 q=vec3(cs*n.x+sn*n.z,n.y,cs*n.z-sn*n.x);
float tilt=.45+.25*sin(flow*.21);
q.yz=mat2(cos(tilt),-sin(tilt),sin(tilt),cos(tilt))*q.yz;
vec3 w=vec3(noise(q*1.5+flow*.32),noise(q*1.5+vec3(5.2,1.3,8.1)-flow*.26),noise(q*1.5+vec3(9.7,4.6,2.4)+flow*.2));
float f=fbm(q*.95+1.7*w);
float g=fbm(q*1.45-1.4*w.zxy+3.);
col=mix(two,one,smoothstep(.3,.66,f));
col=mix(col,three,smoothstep(.5,.82,g)*(.62+.2*level));
float fold=pow(1.-abs(2.*fract(f*1.5+g*.35)-1.),7.);
col+=three*fold*(.12+.16*level*(talk+hear));
vec3 sun=normalize(vec3(-.42,.68,.6));
float lit=dot(n,sun);
col*=.5+.62*smoothstep(-.75,1.,lit);
float edge=1.-n.z;
vec3 film=.5+.5*cos(6.2831*(vec3(0.,.33,.67)+edge*1.25+f*.7+flow*.03));
col=mix(col,film*.72+one*.4,pow(edge,2.2)*.5);
col+=three*pow(edge,5.)*.55*smoothstep(-.3,1.,lit);
col+=mix(one,three,.6)*exp(-d*d*4.5)*level*(talk*.42+hear*.22);
float shine=max(dot(reflect(-sun,n),vec3(0.,0.,1.)),0.);
col+=vec3(1.)*(pow(shine,60.)*.55+pow(shine,9.)*.12);
}
float halo=exp(-max(0.,r-R)*6.)*(.1+.5*level)*(1.-mask)*smoothstep(${SPREAD.toFixed(2)},1.05,r);
gl_FragColor=vec4(clamp(col,0.,1.)*mask+one*halo,mask+halo*.85)*dim;
}`;

const inputs = [
  "flow",
  "level",
  "think",
  "talk",
  "hear",
  "dim",
  "texel",
  "one",
  "two",
  "three",
] as const;

class SphereRenderer {
  private readonly canvas = document.createElement("canvas");
  private readonly gl: WebGLRenderingContext;
  private readonly at = new Map<string, WebGLUniformLocation | null>();

  constructor() {
    const gl = this.canvas.getContext("webgl", {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
    });
    if (!gl) throw new Error("webgl");
    this.gl = gl;
    const program = gl.createProgram();
    for (const [kind, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(kind);
      if (!shader) throw new Error("webgl");
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error("webgl");
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW,
    );
    const corner = gl.getAttribLocation(program, "a");
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    for (const name of inputs)
      this.at.set(name, gl.getUniformLocation(program, name));
  }

  get lost() {
    return this.gl.isContextLost();
  }

  draw(target: HTMLCanvasElement, look: SphereLook) {
    const { gl } = this;
    const size = target.width;
    if (this.canvas.width !== size) {
      this.canvas.width = size;
      this.canvas.height = size;
    }
    gl.viewport(0, 0, size, size);
    const { tones, ...numbers } = look;
    for (const [name, value] of Object.entries(numbers))
      gl.uniform1f(this.at.get(name) ?? null, value);
    gl.uniform1f(this.at.get("texel") ?? null, (2 * SPREAD) / size);
    (["one", "two", "three"] as const).forEach((name, index) =>
      gl.uniform3f(this.at.get(name) ?? null, ...tones[index]),
    );
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const paper = target.getContext("2d");
    if (!paper) return;
    paper.clearRect(0, 0, size, size);
    paper.drawImage(this.canvas, 0, 0);
  }
}

let shared: SphereRenderer | null = null;
let broken = false;

export function drawSphere(
  target: HTMLCanvasElement,
  look: SphereLook,
): boolean {
  if (broken) return false;
  try {
    if (!shared || shared.lost) shared = new SphereRenderer();
    const size = Math.min(
      LARGEST,
      Math.round(target.clientWidth * window.devicePixelRatio),
    );
    if (size > 0 && target.width !== size) {
      target.width = size;
      target.height = size;
    }
    if (size > 0) shared.draw(target, look);
    return true;
  } catch {
    broken = true;
    return false;
  }
}

export const toTone = (hex: string): Tone => {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
};

export const stillness = () => {
  const { motion } = document.documentElement.dataset;
  return (
    motion === "reduced" ||
    (motion !== "full" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches)
  );
};
