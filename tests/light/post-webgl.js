/**
 * Passes for WebGLRenderer. Three.js r188 has bloom, smoothing and cascades for it, but no
 * contact shade and no screen reflections any more, so those two are written here.
 */
import * as THREE from 'three';
import { CSM } from '../../lib/three-addons/csm/CSM.js';
import { FullScreenQuad } from '../../lib/three-addons/postprocessing/Pass.js';
import { SMAAPass } from '../../lib/three-addons/postprocessing/SMAAPass.js';
import { UnrealBloomPass } from '../../lib/three-addons/postprocessing/UnrealBloomPass.js';
import { FXAAShader } from '../../lib/three-addons/shaders/FXAAShader.js';
import { shared } from '../../src/world/shader-kit.js';
import { SETTINGS } from './effects.js';

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const VIEW_POSITION = `
  varying vec2 vUv;
  uniform sampler2D tDepth;
  uniform mat4 projection, projectionInverse;
  uniform vec2 texel;
  vec3 viewAt(vec2 uv) {
    vec4 p = projectionInverse * vec4(vec3(uv, texture2D(tDepth, uv).r) * 2.0 - 1.0, 1.0);
    return p.xyz / p.w;
  }
  // From the flatter neighbour on each axis, so edges do not smear.
  vec3 normalAt(vec2 uv, vec3 p) {
    vec3 r = viewAt(uv + vec2(texel.x, 0.0)) - p, l = p - viewAt(uv - vec2(texel.x, 0.0));
    vec3 u = viewAt(uv + vec2(0.0, texel.y)) - p, d = p - viewAt(uv - vec2(0.0, texel.y));
    return normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  }`;

const SHADE = `${VIEW_POSITION}
  void main() {
    if (texture2D(tDepth, vUv).r >= 1.0) { gl_FragColor = vec4(1.0); return; }
    vec3 p = viewAt(vUv), n = normalAt(vUv, p);
    float spin = 6.2831 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    vec2 reach = RADIUS * 0.5 * vec2(projection[0][0], projection[1][1]) / -p.z;
    float sum = 0.0;
    for (int i = 0; i < SAMPLES; i++) {
      float a = spin + float(i) * 2.399963, r = sqrt((float(i) + 0.5) / float(SAMPLES));
      vec3 v = viewAt(vUv + vec2(cos(a), sin(a)) * r * reach) - p;
      float far = dot(v, v);
      sum += max(0.0, dot(v, n) / sqrt(far + 1e-4) - 0.08) * max(0.0, 1.0 - far / (RADIUS * RADIUS));
    }
    gl_FragColor = vec4(max(0.0, 1.0 - 2.0 * sum / float(SAMPLES)));
  }`;

const BLUR = `${VIEW_POSITION}
  uniform sampler2D tShade;
  uniform vec2 across;
  void main() {
    float z = viewAt(vUv).z, sum = 0.0, total = 0.0;
    for (int i = -2; i <= 2; i++) {
      vec2 uv = vUv + across * float(i);
      float w = exp(-0.5 * float(i * i)) * exp(-4.0 * abs(viewAt(uv).z - z));
      sum += texture2D(tShade, uv).r * w;
      total += w;
    }
    gl_FragColor = vec4(sum / total);
  }`;

/**
 * The scene's alpha holds 1 minus the share of light a shiny surface mirrors, as its material works
 * it out. The material leaves that light out; here it comes back from what the ray hits, or else
 * from the street picture. Wet road must not keep its own: it mirrors open sky and turns white.
 */
const REFLECT = `${VIEW_POSITION}
  uniform sampler2D tScene;
  uniform samplerCube street;
  uniform mat4 cameraWorld;
  uniform float streetLight;
  vec3 toScreen(vec3 p) {
    vec4 c = projection * vec4(p, 1.0);
    return c.xyz / c.w * 0.5 + 0.5;
  }
  void main() {
    float mirror = 1.0 - texture2D(tScene, vUv).a;
    if (mirror < 0.004 || texture2D(tDepth, vUv).r >= 1.0) { gl_FragColor = vec4(0.0); return; }
    vec3 p = viewAt(vUv), n = normalAt(vUv, p), eye = normalize(p), ray = reflect(eye, n);
    // Start past what one pixel of depth covers, or a far road seen at a flat angle hits itself.
    float start = 0.05 + 4.0 * -p.z * texel.y / projection[1][1] / max(0.01, dot(-eye, n));
    float before = start, found = -1.0, cover = 0.0;
    for (int i = 1; i <= STEPS; i++) {
      float s = float(i) / float(STEPS), t = start + DISTANCE * s * s;
      vec3 q = p + ray * t, at = toScreen(q);
      if (q.z > -0.12 || any(lessThan(at.xy, vec2(0.0))) || any(greaterThan(at.xy, vec2(1.0)))) break;
      float gap = viewAt(at.xy).z - q.z;
      if (gap > 0.0 && gap < 0.3 + (t - before) * 1.5) { found = t; break; }
      before = t;
    }
    vec3 hit = vec3(0.0);
    if (found > 0.0) {
      for (int i = 0; i < 5; i++) {
        float t = (before + found) * 0.5;
        vec3 q = p + ray * t;
        if (viewAt(toScreen(q).xy).z > q.z) found = t; else before = t;
      }
      vec2 uv = toScreen(p + ray * found).xy;
      vec2 edge = smoothstep(0.0, 0.08, uv) * smoothstep(0.0, 0.08, 1.0 - uv);
      if (texture2D(tDepth, uv).r < 1.0) cover = edge.x * edge.y * (1.0 - found / DISTANCE);
      hit = min(texture2D(tScene, uv).rgb, vec3(10.0));
    }
    vec3 shown = textureCube(street, (cameraWorld * vec4(ray, 0.0)).xyz).rgb * streetLight;
    gl_FragColor = vec4(mix(shown, hit, cover) * mirror, 1.0);
  }`;

const GRADE = `
  vec3 grade(vec3 c, vec2 uv) {
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = clamp(mix(c * vec3(0.99, 1.0, 1.01), c * vec3(1.04, 1.0, 0.95), smoothstep(0.0, 0.5, luma)), 0.0, 1.0);
    return c * (1.0 - 0.22 * smoothstep(0.35, 1.1, length(uv - 0.5) * 2.0));
  }`;

const JOIN = `
  varying vec2 vUv;
  uniform sampler2D tScene, tShade, tReflect;
  #ifdef FINISH
    #include <tonemapping_pars_fragment>
    ${GRADE}
  #endif
  void main() {
    vec3 c = texture2D(tScene, vUv).rgb;
    #ifdef SHADE
      c *= texture2D(tShade, vUv).r;
    #endif
    #ifdef REFLECT
      c += texture2D(tReflect, vUv).rgb;
    #endif
    #ifdef FINISH
      c = FINISH(c);
      #ifdef FILM
        c = grade(c, vUv);
      #endif
      c = sRGBTransferOETF(vec4(c, 1.0)).rgb;
    #endif
    gl_FragColor = vec4(c, 1.0);
  }`;

export function createPost(renderer, scene, camera, corner, weather) {
  const pipelines = [];
  const size = new THREE.Vector2();
  let cascades = null, cascadesOn = false;

  // For screen reflections, shiny surfaces leave their share in the picture's alpha. Only then:
  // drawn straight to the page, alpha would let the page show through.
  const marking = { value: 0 };
  const markMirrors = (material) => {
    const inner = Object.hasOwn(material, 'onBeforeCompile') ? material.onBeforeCompile : null;
    material.onBeforeCompile = (shader, r) => {
      inner?.(shader, r);
      shader.uniforms.marking = marking;
      shader.uniforms.uGrade = shared.uGrade; // this hook hides the tone curve's own
      shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'uniform float marking;\nvoid main() {').replace('#include <opaque_fragment>', `
        #ifdef OPAQUE
          float mirrorShare = marking * (1.0 - smoothstep(0.08, ${SETTINGS.reflect.rough.toFixed(2)}, roughnessFactor));
          outgoingLight -= reflectedLight.indirectSpecular * mirrorShare;
          vec2 split = material.dfg;
          mirrorShare *= clamp(dot(material.specularColorBlended, vec3(0.3333)) * split.x + split.y, 0.0, 1.0);
        #endif
        #include <opaque_fragment>
        #ifdef OPAQUE
          gl_FragColor.a = 1.0 - mirrorShare;
        #endif`);
    };
    material.customProgramCacheKey = () => 'light-test-mirror';
    material.needsUpdate = true;
  };
  const materials = new Set();
  scene.traverse((o) => o.material?.isMeshStandardMaterial && materials.add(o.material));
  materials.forEach(markMirrors);

  const quad = (fragmentShader, uniforms, defines = {}) => new FullScreenQuad(new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader, defines, depthTest: false, depthWrite: false, toneMapped: false,
    uniforms: Object.fromEntries(Object.entries(uniforms).map(([name, value]) => [name, { value }])),
  }));
  const target = (options) => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, ...options });

  return {
    setCascades(on) {
      const { sun } = weather;
      const day = weather.hasSun;
      sun.visible = day && !on;
      if (on && !cascades) {
        const { count, size: mapSize, far, margin } = SETTINGS.cascades;
        cascades = new CSM({ camera, parent: scene, cascades: count, maxFar: far, shadowMapSize: mapSize, lightMargin: margin, lightNear: 1, lightFar: 250, shadowBias: 0 });
        cascades.fade = true;
        cascades.updateFrustums();
        for (const { shadow } of cascades.lights) Object.assign(shadow, { normalBias: 0.04, radius: SETTINGS.softRadius });
      }
      if (on !== cascadesOn) {
        cascadesOn = on;
        if (on) for (const m of materials) cascades.setupMaterial(m);
        else cascades.dispose();
        materials.forEach(markMirrors);
      }
      if (!cascades) return;
      cascades.lightDirection.copy(sun.target.position).sub(sun.position).normalize();
      for (const light of cascades.lights) {
        light.visible = day && on;
        light.color.copy(sun.color);
        light.intensity = sun.intensity;
      }
    },
    update() {
      if (!cascadesOn) return;
      camera.updateMatrixWorld();
      cascades.update();
    },
    resize() {
      cascades?.updateFrustums();
      for (const p of pipelines) p.resize();
    },

    createPipeline({ aa, ao, reflect, film }) {
      const samples = aa === '4' ? 4 : aa === '2' ? 2 : 0;
      const needsDepth = ao || reflect;
      const picture = target({ samples, depthBuffer: true, depthTexture: needsDepth ? new THREE.DepthTexture(1, 1) : null });
      const view = { tDepth: picture.depthTexture, projection: camera.projectionMatrix, projectionInverse: camera.projectionMatrixInverse, texel: new THREE.Vector2() };
      const small = { type: THREE.UnsignedByteType, format: THREE.RedFormat };
      const shade = ao && {
        a: target(small), b: target(small),
        make: quad(SHADE, view, { RADIUS: SETTINGS.ao.radius.toFixed(2), SAMPLES: SETTINGS.ao.samples }),
        blur: quad(BLUR, { ...view, tShade: null, across: new THREE.Vector2() }),
      };
      const mirror = reflect && {
        out: target(),
        make: quad(REFLECT, { ...view, tScene: picture.texture, street: null, streetLight: 1, cameraWorld: camera.matrixWorld }, { DISTANCE: SETTINGS.reflect.distance.toFixed(1), STEPS: 40 }),
      };
      const parts = { ...(ao && { SHADE: '' }), ...(reflect && { REFLECT: '' }) };
      const finish = { FINISH: renderer.toneMapping === THREE.CustomToneMapping ? 'CustomToneMapping' : 'LinearToneMapping', ...(film && { FILM: '' }) };
      const inputs = { tShade: shade?.a?.texture ?? null, tReflect: mirror?.out?.texture ?? null, toneMappingExposure: 1, uGrade: shared.uGrade.value };
      // Bloom and SMAA want the joined picture before the tone curve, so they cost one more pass.
      const between = film || aa === 'smaa';
      const joined = between && target();
      const join = between && quad(JOIN, { ...inputs, tScene: picture.texture }, parts);
      const last = quad(JOIN, { ...inputs, tScene: between ? joined.texture : picture.texture }, { ...(between ? {} : parts), ...finish });
      const smaa = aa === 'smaa' && { pass: new SMAAPass(), out: target() };
      const glow = film && new UnrealBloomPass(new THREE.Vector2(1, 1), SETTINGS.bloom.strength, SETTINGS.bloom.radius, SETTINGS.bloom.threshold);
      const fxaa = aa === 'fxaa' && { out: target({ type: THREE.UnsignedByteType }), quad: null };
      if (fxaa) {
        fxaa.quad = quad(FXAAShader.fragmentShader, { tDiffuse: fxaa.out.texture, resolution: new THREE.Vector2() });
      }
      const to = (where, q) => {
        renderer.setRenderTarget(where || null);
        q.render(renderer);
      };

      const pipeline = {
        setStreet(cube, light) {
          if (!mirror) return;
          mirror.make.material.uniforms.street.value = cube;
          mirror.make.material.uniforms.streetLight.value = light;
        },
        resize() {
          const { x, y } = renderer.getDrawingBufferSize(size);
          const half = [Math.round(x * SETTINGS.ao.scale), Math.round(y * SETTINGS.ao.scale)];
          picture.setSize(x, y);
          view.texel.set(1 / x, 1 / y);
          if (shade) for (const t of [shade.a, shade.b]) t.setSize(...half);
          mirror?.out?.setSize(Math.round(x * SETTINGS.reflect.scale), Math.round(y * SETTINGS.reflect.scale));
          joined?.setSize?.(x, y);
          glow?.setSize?.(x, y);
          if (smaa) {
            smaa.out.setSize(x, y);
            smaa.pass.setSize(x, y);
          }
          if (fxaa) {
            fxaa.out.setSize(x, y);
            fxaa.quad.material.uniforms.resolution.value.set(1 / x, 1 / y);
          }
        },
        render() {
          const curve = renderer.toneMapping;
          renderer.setRenderTarget(picture);
          marking.value = reflect ? 1 : 0;
          renderer.render(scene, camera);
          marking.value = 0;
          // The passes apply the curve themselves; left on, the renderer would add its own target.
          renderer.toneMapping = THREE.NoToneMapping;
          if (shade) {
            const u = shade.blur.material.uniforms;
            to(shade.a, shade.make);
            u.tShade.value = shade.a.texture;
            u.across.value.set(1 / shade.a.width, 0);
            to(shade.b, shade.blur);
            u.tShade.value = shade.b.texture;
            u.across.value.set(0, 1 / shade.a.height);
            to(shade.a, shade.blur);
          }
          if (mirror) to(mirror.out, mirror.make);
          if (join) to(joined, join);
          let ready = joined;
          if (smaa) {
            smaa.pass.render(renderer, smaa.out, joined);
            ready = smaa.out;
          }
          if (glow) glow.render(renderer, null, ready);
          if (between) last.material.uniforms.tScene.value = ready.texture;
          to(fxaa && fxaa.out, last);
          if (fxaa) to(null, fxaa.quad);
          renderer.setRenderTarget(null);
          renderer.toneMapping = curve;
        },
      };
      pipeline.resize();
      pipelines.push(pipeline);
      return pipeline;
    },
  };
}
