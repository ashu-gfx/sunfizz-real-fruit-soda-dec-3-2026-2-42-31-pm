import * as THREE from 'three';

export interface BgUniforms {
  [uniform: string]: THREE.IUniform;
  uTop: THREE.IUniform<THREE.Color>;
  uBot: THREE.IUniform<THREE.Color>;
  uGlowCol: THREE.IUniform<THREE.Color>;
  uGlowPos: THREE.IUniform<THREE.Vector2>;
  uGlowAmt: THREE.IUniform<number>;
  uGlowRad: THREE.IUniform<number>;
  uClouds: THREE.IUniform<number>;
  uFloor: THREE.IUniform<number>;
  uAspect: THREE.IUniform<number>;
  uRes: THREE.IUniform<THREE.Vector2>;
  uTime: THREE.IUniform<number>;
  uTxtSharpTex: THREE.IUniform<THREE.Texture>;
  uTxtSoftTex: THREE.IUniform<THREE.Texture>;
  uTxtAmt: THREE.IUniform<number>;
  uTxtSharp: THREE.IUniform<number>;
  uTxtY: THREE.IUniform<number>;
  uTxtW: THREE.IUniform<number>;
  uTxtOffsetX: THREE.IUniform<number>;
}

export function createBackgroundMaterial(
  sharpTex: THREE.Texture,
  softTex: THREE.Texture
): { material: THREE.ShaderMaterial; uniforms: BgUniforms } {
  const uniforms: BgUniforms = {
    uTop: { value: new THREE.Color('#EE9F84') },
    uBot: { value: new THREE.Color('#F7BBA2') },
    uGlowCol: { value: new THREE.Color('#FFD8C4') },
    uGlowPos: { value: new THREE.Vector2(0.5, 0.2) },
    uGlowAmt: { value: 0.42 },
    uGlowRad: { value: 2.4 },
    uClouds: { value: 0 },
    uFloor: { value: 0 },
    uAspect: { value: 1 },
    uRes: { value: new THREE.Vector2(1440, 900) },
    uTime: { value: 0 },
    uTxtSharpTex: { value: sharpTex },
    uTxtSoftTex: { value: softTex },
    uTxtAmt: { value: 0 },
    uTxtSharp: { value: 0 },
    uTxtY: { value: 0.5 },
    uTxtW: { value: 0.92 },
    uTxtOffsetX: { value: 0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop;
      uniform vec3 uBot;
      uniform vec3 uGlowCol;
      uniform vec2 uGlowPos;
      uniform float uGlowAmt;
      uniform float uGlowRad;
      uniform float uClouds;
      uniform float uFloor;
      uniform float uAspect;
      uniform vec2 uRes;
      uniform float uTime;

      uniform sampler2D uTxtSharpTex;
      uniform sampler2D uTxtSoftTex;
      uniform float uTxtAmt;
      uniform float uTxtSharp;
      uniform float uTxtY;
      uniform float uTxtW;
      uniform float uTxtOffsetX;

      varying vec2 vUv;

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 5; i++) {
          v += a * noise(p);
          p = rot * p * 2.02;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 uv = vUv;
        vec3 col = mix(uBot, uTop, uv.y);

        // Glow
        vec2 gd = (uv - uGlowPos) * vec2(uAspect, 1.0);
        col += uGlowCol * uGlowAmt * exp(-dot(gd, gd) * uGlowRad);

        // Floor sheen
        col += uGlowCol * uFloor * smoothstep(0.5, 0.0, uv.y) * 0.55;

        // Clouds (fbm 5 octaves + second fbm at x1.8 with weight 0.32)
        if (uClouds > 0.001) {
          vec2 cp = vec2(uv.x * uAspect, uv.y) * 1.35 + vec2(0.022, 0.011) * uTime;
          float n = (fbm(cp) + fbm(cp * 1.8) * 0.32) / 1.32;
          float cloud = smoothstep(0.42, 0.86, n) * uClouds;
          vec3 cloudCol = vec3(1.0, 0.799, 0.708); // #FFE6DA in linear
          col = mix(col, cloudCol, cloud * 0.5);
        }

        // Manifesto type
        if (uTxtAmt > 0.001) {
          float boxH = uTxtW * uAspect * 0.5;
          vec2 tuv = vec2(
            (uv.x - (0.5 + uTxtOffsetX)) / uTxtW + 0.5,
            (uv.y - uTxtY) / boxH + 0.5
          );
          if (tuv.x >= 0.0 && tuv.x <= 1.0 && tuv.y >= 0.0 && tuv.y <= 1.0) {
            float sharpA = texture2D(uTxtSharpTex, tuv).a;
            float softA = texture2D(uTxtSoftTex, tuv).a;
            float txt = mix(softA, sharpA, uTxtSharp);
            float grain = 0.82 + 0.36 * hash(uv * uRes + fract(uTime * 19.7) * 100.0);
            vec3 txtCol = vec3(1.0, 0.888, 0.815); // #FFF1E8 in linear
            col = mix(col, txtCol, clamp(txt * uTxtAmt * 0.78 * grain, 0.0, 1.0));
          }
        }

        // Global film grain +-0.0225
        float g = (hash(uv * uRes + fract(uTime * 59.3) * 137.0) - 0.5) * 0.045;
        col += g;

        gl_FragColor = vec4(max(col, 0.0), 1.0);
        #include <colorspace_fragment>
      }
    `,
  });

  return { material, uniforms };
}

export function patchGlassMaterial(mat: THREE.MeshPhysicalMaterial) {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      /* glsl */ `
      float fresnelRim = pow(1.0 - abs(dot(geometryNormal, geometryViewDir)), 2.2);
      float specMax = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));
      diffuseColor.a = clamp(diffuseColor.a + fresnelRim * 0.3 + smoothstep(0.22, 1.1, specMax) * 0.9, 0.0, 1.0);
      #include <opaque_fragment>
      `
    );
  };
  mat.customProgramCacheKey = () => 'sunfizz-glass-v1';
}

export interface BackLabelUniforms {
  uRowP: THREE.IUniform<THREE.Vector3>;
  uDim: THREE.IUniform<number>;
  uStreakPos: THREE.IUniform<number>;
  uStreakInt: THREE.IUniform<number>;
  uStreakRowMask: THREE.IUniform<THREE.Vector3>;
}

export function patchBackLabelMaterial(
  mat: THREE.MeshPhysicalMaterial
): BackLabelUniforms {
  const uniforms: BackLabelUniforms = {
    uRowP: { value: new THREE.Vector3(0, 0, 0) },
    uDim: { value: 0 },
    uStreakPos: { value: -0.2 },
    uStreakInt: { value: 0 },
    uStreakRowMask: { value: new THREE.Vector3(0, 0, 0) },
  };

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRowP = uniforms.uRowP;
    shader.uniforms.uDim = uniforms.uDim;
    shader.uniforms.uStreakPos = uniforms.uStreakPos;
    shader.uniforms.uStreakInt = uniforms.uStreakInt;
    shader.uniforms.uStreakRowMask = uniforms.uStreakRowMask;

    shader.fragmentShader =
      /* glsl */ `
      uniform vec3 uRowP;
      uniform float uDim;
      uniform float uStreakPos;
      uniform float uStreakInt;
      uniform vec3 uStreakRowMask;
      ` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      /* glsl */ `
      #include <map_fragment>
      #ifdef USE_MAP
      {
        float u = vMapUv.x;
        float v = vMapUv.y;
        float cy = (1.0 - v) * 700.0;
        float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        float paper = smoothstep(0.72, 0.90, luma);

        float r0 = smoothstep(170.0, 178.0, cy) * (1.0 - smoothstep(312.0, 320.0, cy));
        float r1 = smoothstep(320.0, 328.0, cy) * (1.0 - smoothstep(462.0, 470.0, cy));
        float r2 = smoothstep(470.0, 478.0, cy) * (1.0 - smoothstep(612.0, 620.0, cy));
        float anyRow = clamp(r0 + r1 + r2, 0.0, 1.0);

        float endFeather = smoothstep(0.12, 0.30, u) * smoothstep(0.90, 0.72, u);

        float p0 = uRowP.x;
        float p1 = uRowP.y;
        float p2 = uRowP.z;

        float edge0 = mix(0.12, 0.90, p0);
        float edge1 = mix(0.12, 0.90, p1);
        float edge2 = mix(0.12, 0.90, p2);

        float s0 = (1.0 - smoothstep(edge0 - 0.03, edge0, u)) * smoothstep(0.0, 0.05, p0) * r0;
        float s1 = (1.0 - smoothstep(edge1 - 0.03, edge1, u)) * smoothstep(0.0, 0.05, p1) * r1;
        float s2 = (1.0 - smoothstep(edge2 - 0.03, edge2, u)) * smoothstep(0.0, 0.05, p2) * r2;

        float activeSweep = clamp(s0 + s1 + s2, 0.0, 1.0) * endFeather;

        float rowActiveAmt = clamp(r0 * p0 + r1 * p1 + r2 * p2, 0.0, 1.0);
        float inactiveMask = anyRow * (1.0 - rowActiveAmt) * smoothstep(0.12, 0.22, u) * smoothstep(0.90, 0.80, u);
        vec3 creamLinear = vec3(1.0, 0.896, 0.839);
        diffuseColor.rgb = mix(diffuseColor.rgb, creamLinear, inactiveMask * uDim * 0.66);

        vec3 litPaper = mix(diffuseColor.rgb, vec3(1.0), activeSweep * 0.85 * paper);
        vec3 deepInk = diffuseColor.rgb * (1.0 - activeSweep * 0.25);
        diffuseColor.rgb = mix(deepInk, litPaper, paper);

        float rowLocalV = r0 * ((cy - 175.0) / 140.0) + r1 * ((cy - 325.0) / 140.0) + r2 * ((cy - 475.0) / 140.0);
        float streakRow = r0 * uStreakRowMask.x + r1 * uStreakRowMask.y + r2 * uStreakRowMask.z;
        float diag = u - (rowLocalV - 0.5) * 0.14;
        float streak = exp(-pow((diag - uStreakPos) / 0.055, 2.0)) * uStreakInt * streakRow * endFeather;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), clamp(streak * paper, 0.0, 1.0));
      }
      #endif
      `
    );
  };
  mat.customProgramCacheKey = () => 'sunfizz-backlabel-v1';

  return uniforms;
}
