import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import type { MeshCatalogEntry, RegionExhibit, RegionsConfig } from '../types';

interface MeshMeta {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  baseEmissive: THREE.Color;
  baseEmissiveIntensity: number;
  baseOpacity: number;
  category: string;
  region: string;
  side: string;
  label: string;
  isOuterCortex: boolean;
  isSecondary: boolean;
  exhibitId: string | null;
}

interface SceneCallbacks {
  onSelectRegion: (region: RegionExhibit | null) => void;
  onHoverRegion: (region: RegionExhibit | null, clientX: number, clientY: number) => void;
  onOpacityAutoChange?: (opacity: number) => void;
  onLoadProgress?: (percent: number) => void;
  onLoaded?: (catalog: MeshCatalogEntry[]) => void;
  onError?: (err: unknown) => void;
}

const DEFAULT_CAMERA_POS = new THREE.Vector3(3.85, 1.15, 3.75);
const DEFAULT_TARGET = new THREE.Vector3(0, 0.02, 0);
const PASSTHROUGH_THRESHOLD = 0.55;

function normalizeKey(str: string): string {
  return str.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

export class BrainScene {
  private container: HTMLElement;
  private config: RegionsConfig;
  private callbacks: SceneCallbacks;

  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private controls: OrbitControls;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2(-999, -999);

  private meshMetas: MeshMeta[] = [];
  private regionMap = new Map<string, RegionExhibit>();
  private regionMeshes = new Map<string, MeshMeta[]>();
  private regionCenters = new Map<string, THREE.Vector3>();
  private catalog: MeshCatalogEntry[] = [];

  private cortexOpacity = 0.85;
  private targetCortexOpacity = 0.85;
  private showSecondaryLayers = false;

  private hoveredRegionId: string | null = null;
  private selectedRegionId: string | null = null;

  private cameraAnim: {
    startPos: THREE.Vector3;
    endPos: THREE.Vector3;
    startTarget: THREE.Vector3;
    endTarget: THREE.Vector3;
    startTime: number;
    duration: number;
  } | null = null;

  private pointerDownPos = { x: 0, y: 0 };
  private brainGroup: THREE.Group | null = null;
  private pedestalRing: THREE.Mesh | null = null;
  private rafId = 0;
  private clock = new THREE.Clock();

  constructor(container: HTMLElement, config: RegionsConfig, callbacks: SceneCallbacks) {
    this.container = container;
    this.config = config;
    this.callbacks = callbacks;

    for (const region of config.regions) {
      this.regionMap.set(region.id, region);
      this.regionMeshes.set(region.id, []);
    }

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xb39870, 0.038);

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.05, 80);
    this.camera.position.copy(DEFAULT_CAMERA_POS);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.minDistance = 1.25;
    this.controls.maxDistance = 9.5;
    this.controls.target.copy(DEFAULT_TARGET);
    this.controls.addEventListener('start', () => {
      this.cameraAnim = null;
    });

    this.setupLighting();
    this.setupVitrineBackdrop();
    this.bindEvents();
    this.loadModel();
    this.animate();
  }

  private setupLighting(): void {
    // 达芬奇 / 卡哈尔暖旧羊皮纸手稿打光：温润天光 + 深棕案头反射，雕刻感脑沟阴影
    const hemi = new THREE.HemisphereLight(0xfff4df, 0x735636, 1.08);
    this.scene.add(hemi);

    // 主光：暖杏色书房窗光，刻画版画般立体的脑回明暗
    const key = new THREE.DirectionalLight(0xfff1d6, 1.52);
    key.position.set(4.5, 6.2, 4.8);
    this.scene.add(key);

    // 侧辅光：微暖灰褐补光，防止阴影死黑
    const fill = new THREE.DirectionalLight(0xc2a988, 0.65);
    fill.position.set(-5.2, 2.2, 3.0);
    this.scene.add(fill);

    // 轮廓背光：淡赭红暖金逆光，让象牙褐脑体从古羊皮纸上优雅浮起
    const rim = new THREE.DirectionalLight(0xe0bc89, 0.85);
    rim.position.set(-2.5, 3.8, -5.5);
    this.scene.add(rim);

    const bottom = new THREE.PointLight(0xb89566, 0.65, 12);
    bottom.position.set(0, -3.0, 0);
    this.scene.add(bottom);
  }

  private setupVitrineBackdrop(): void {
    // 古典铜版画深褐 + 赭红同心刻度环
    const ringGeo = new THREE.RingGeometry(1.16, 1.185, 96);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x3b2615,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -1.2;
    this.pedestalRing = ring;
    this.scene.add(ring);

    const outerRingGeo = new THREE.RingGeometry(1.54, 1.552, 96);
    const outerRingMat = new THREE.MeshBasicMaterial({
      color: 0x7d2517,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
    });
    const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = -1.2;
    this.scene.add(outerRing);

    const innerRingGeo = new THREE.RingGeometry(0.76, 0.77, 72);
    const innerRingMat = new THREE.MeshBasicMaterial({
      color: 0x3b2615,
      transparent: true,
      opacity: 0.26,
      side: THREE.DoubleSide,
    });
    const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = -1.2;
    this.scene.add(innerRing);

    // 十字方位细线（仿古达芬奇解剖图谱坐标线）
    const crossMat = new THREE.LineBasicMaterial({
      color: 0x3b2615,
      transparent: true,
      opacity: 0.24,
    });
    const crossPts = [
      new THREE.Vector3(-1.82, -1.2, 0),
      new THREE.Vector3(1.82, -1.2, 0),
      new THREE.Vector3(0, -1.2, -1.82),
      new THREE.Vector3(0, -1.2, 1.82),
    ];
    const crossGeo = new THREE.BufferGeometry().setFromPoints(crossPts);
    this.scene.add(new THREE.LineSegments(crossGeo, crossMat));

    // 柔和圆形金棕墨尘
    const dotCanvas = document.createElement('canvas');
    dotCanvas.width = 32;
    dotCanvas.height = 32;
    const dotCtx = dotCanvas.getContext('2d');
    if (dotCtx) {
      const grad = dotCtx.createRadialGradient(16, 16, 0, 16, 16, 16);
      grad.addColorStop(0, 'rgba(62, 38, 18, 0.55)');
      grad.addColorStop(0.5, 'rgba(125, 37, 23, 0.18)');
      grad.addColorStop(1, 'rgba(125, 37, 23, 0)');
      dotCtx.fillStyle = grad;
      dotCtx.fillRect(0, 0, 32, 32);
    }
    const dotTexture = new THREE.CanvasTexture(dotCanvas);

    const particleCount = 70;
    const positions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      const r = 2.8 + Math.random() * 4.8;
      const theta = Math.random() * Math.PI * 2;
      const y = (Math.random() - 0.45) * 4.0;
      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(theta) * r;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const pMat = new THREE.PointsMaterial({
      map: dotTexture,
      color: 0x5c3a1e,
      size: 0.055,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.scene.add(new THREE.Points(pGeo, pMat));
  }

  private buildNameLookup(): Map<string, RegionExhibit> {
    const map = new Map<string, RegionExhibit>();
    for (const region of this.config.regions) {
      for (const name of region.meshNames) {
        map.set(name, region);
        map.set(normalizeKey(name), region);
      }
    }
    return map;
  }

  private loadModel(): void {
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath(this.config.meta.dracoPath);

    const loader = new GLTFLoader();
    loader.setDRACOLoader(dracoLoader);

    loader.load(
      this.config.meta.modelPath,
      (gltf) => {
        const root = gltf.scene;
        this.processLoadedModel(root);
        dracoLoader.dispose();
      },
      (xhr) => {
        if (xhr.total > 0) {
          this.callbacks.onLoadProgress?.(Math.min(100, Math.round((xhr.loaded / xhr.total) * 100)));
        }
      },
      (err) => {
        console.error('加载 brain.glb 失败:', err);
        dracoLoader.dispose();
        this.callbacks.onError?.(err);
      },
    );
  }

  private resolveAnatomicalMeta(obj: THREE.Object3D, root: THREE.Object3D): {
    nodeName: string;
    category: string;
    region: string;
    side: string;
    label: string;
  } {
    // 多材质 glTF 节点会被 GLTFLoader 拆成 Group(含 extras) + 子 Mesh(extras 为空)，
    // 因此需要向上回溯最近包含 bx_cat / bx_region 的节点。
    let curr: THREE.Object3D | null = obj;
    while (curr && curr !== root) {
      const ud = curr.userData ?? {};
      if (ud.bx_cat || ud.bx_region || ud.bx_label) {
        return {
          nodeName: curr.name || obj.name,
          category: String(ud.bx_cat ?? 'unknown'),
          region: String(ud.bx_region ?? 'unknown'),
          side: String(ud.bx_side ?? ''),
          label: String(ud.bx_label ?? (curr.name || obj.name)),
        };
      }
      curr = curr.parent;
    }
    return {
      nodeName: obj.name,
      category: 'unknown',
      region: 'unknown',
      side: '',
      label: obj.name,
    };
  }

  private processLoadedModel(root: THREE.Group): void {
    const outerRegionSet = new Set(this.config.outerCortexRegions);
    const secondaryCatSet = new Set(this.config.secondaryCategories);
    const lookup = this.buildNameLookup();
    const seenCatalogNodes = new Set<string>();

    // 第一遍：绑定材质、匹配展品、记录分类（只统计核心脑体用于居中缩放）
    root.updateMatrixWorld(true);
    const coreBox = new THREE.Box3();
    let hasCoreBox = false;

    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;

      const { nodeName, category, region, side, label } = this.resolveAnatomicalMeta(obj, root);

      // 优先精准匹配名称，其次标准化名称（规避 Three.js 替换空格/括号/点号）
      const sideSuffix = side === 'left' ? '.l' : side === 'right' ? '.r' : '';
      const exhibit =
        lookup.get(nodeName) ??
        lookup.get(normalizeKey(nodeName)) ??
        lookup.get(obj.name) ??
        lookup.get(normalizeKey(obj.name)) ??
        lookup.get(label + sideSuffix) ??
        lookup.get(normalizeKey(label + sideSuffix)) ??
        null;

      const isOuterCortex =
        category === 'cortex' &&
        outerRegionSet.has(region) &&
        !(exhibit?.isDeepStructure ?? false);

      const isSecondary = !exhibit && secondaryCatSet.has(category);

      const material = this.createExhibitMaterial(category, exhibit, isOuterCortex);
      obj.material = material;
      obj.visible = !isSecondary || this.showSecondaryLayers;

      if (!isSecondary) {
        coreBox.expandByObject(obj);
        hasCoreBox = true;
      }

      const meta: MeshMeta = {
        mesh: obj,
        material,
        baseColor: material.color.clone(),
        baseEmissive: material.emissive.clone(),
        baseEmissiveIntensity: material.emissiveIntensity,
        baseOpacity: material.opacity,
        category,
        region,
        side,
        label,
        isOuterCortex,
        isSecondary,
        exhibitId: exhibit?.id ?? null,
      };

      this.meshMetas.push(meta);

      if (exhibit) {
        this.regionMeshes.get(exhibit.id)?.push(meta);
      }

      // 网格目录按逻辑解剖节点去重，保持与 export-meshes.mjs 的 437 个命名一致
      const catalogKey = `${nodeName}|${category}|${region}|${side}`;
      if (!seenCatalogNodes.has(catalogKey)) {
        seenCatalogNodes.add(catalogKey);
        this.catalog.push({
          name: nodeName || label,
          category,
          region,
          side,
          label,
          mappedRegionId: exhibit?.id ?? null,
          mappedRegionName: exhibit?.name ?? null,
        });
      }
    });

    // 使用核心脑组织（不含底部延长的脊髓动脉等隐藏辅助层）居中并缩放到展柜黄金比例
    if (!hasCoreBox) {
      coreBox.setFromObject(root);
    }
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    coreBox.getSize(size);
    coreBox.getCenter(center);

    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    const scale = 2.45 / maxDim;
    root.scale.setScalar(scale);
    root.position.sub(center.multiplyScalar(scale));
    root.position.y += 0.04;

    const wrapper = new THREE.Group();
    wrapper.add(root);
    this.brainGroup = wrapper;
    this.scene.add(wrapper);

    // 计算每个展品脑区的真实包围盒中心
    this.scene.updateMatrixWorld(true);
    for (const exhibit of this.config.regions) {
      const list = this.regionMeshes.get(exhibit.id) ?? [];
      if (list.length === 0) {
        console.warn(`[brain-museum] 展品 "${exhibit.name}" 未匹配到任何子网格:`, exhibit.meshNames);
        continue;
      }
      const box = new THREE.Box3();
      for (const m of list) {
        box.expandByObject(m.mesh);
      }
      const c = new THREE.Vector3();
      box.getCenter(c);
      this.regionCenters.set(exhibit.id, c);
    }

    this.applyMaterialStates();
    this.callbacks.onLoaded?.(this.catalog);
  }

  private createExhibitMaterial(
    category: string,
    exhibit: RegionExhibit | null,
    isOuterCortex: boolean,
  ): THREE.MeshStandardMaterial {
    if (exhibit) {
      const accent = new THREE.Color(exhibit.color);
      if (exhibit.isDeepStructure) {
        return new THREE.MeshStandardMaterial({
          color: accent.clone().lerp(new THREE.Color(0xf6efe0), 0.14),
          emissive: accent.clone(),
          emissiveIntensity: 0.28,
          roughness: 0.36,
          metalness: 0.08,
          transparent: false,
          opacity: 1,
          depthWrite: true,
        });
      }
      // 外层展品脑区：复古手绘水彩晕染感，叠加于象牙石膏解剖脑表面
      return new THREE.MeshStandardMaterial({
        color: new THREE.Color(0xdccfb6).lerp(accent, 0.56),
        emissive: accent.clone(),
        emissiveIntensity: 0.06,
        roughness: 0.58,
        metalness: 0.04,
        transparent: true,
        opacity: this.cortexOpacity,
      });
    }

    if (isOuterCortex) {
      // 达芬奇钢笔淡彩象牙石膏质感，在深旧羊皮纸上层次分明
      return new THREE.MeshStandardMaterial({
        color: new THREE.Color(0xd1be9e),
        emissive: new THREE.Color(0x302112),
        emissiveIntensity: 0.05,
        roughness: 0.66,
        metalness: 0.02,
        transparent: true,
        opacity: this.cortexOpacity,
      });
    }

    // 非展品深层/小脑/脑干结构（复古博物志矿物水彩配色）
    const tintByCategory: Record<string, number> = {
      cerebellum: 0xbba98a,
      brainstem: 0xafa084,
      diencephalon: 0xc2b396,
      deep_grey: 0x99aba0,
      white_matter: 0xe6dcc8,
      arteries: 0xa13b35,
      veins_sinuses: 0x3b5973,
      cranial_nerves: 0xb38c40,
      tracts: 0x4b7f76,
      ventricles: 0x4b7b94,
      meninges_dura: 0xa89b84,
    };

    const hex = tintByCategory[category] ?? 0xc4b69b;
    const isSoftOverlay = category === 'meninges_dura' || category === 'ventricles';

    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(hex),
      emissive: new THREE.Color(hex).multiplyScalar(0.06),
      emissiveIntensity: 0.08,
      roughness: 0.62,
      metalness: 0.03,
      transparent: isSoftOverlay,
      opacity: isSoftOverlay ? 0.35 : 0.94,
      depthWrite: !isSoftOverlay,
    });
  }

  public setCortexOpacity(value: number, syncTarget = true): void {
    const clamped = Math.max(0, Math.min(1, value));
    this.cortexOpacity = clamped;
    if (syncTarget) {
      this.targetCortexOpacity = clamped;
    }
    this.applyMaterialStates();
  }

  public setSecondaryLayersVisible(visible: boolean): void {
    this.showSecondaryLayers = visible;
    for (const m of this.meshMetas) {
      if (m.isSecondary) {
        m.mesh.visible = visible;
      }
    }
  }

  public selectRegion(regionId: string | null): void {
    this.selectedRegionId = regionId;

    if (!regionId) {
      this.targetCortexOpacity = 0.85;
      this.callbacks.onOpacityAutoChange?.(0.85);
      this.applyMaterialStates();
      this.callbacks.onSelectRegion(null);
      return;
    }

    const exhibit = this.regionMap.get(regionId);
    if (!exhibit) return;

    // 聚光灯模式：选中任意展品时，把外层皮层提示滑块同步至半透明态，突出主角
    const autoOpacity = exhibit.isDeepStructure ? 0.18 : 0.24;
    this.targetCortexOpacity = autoOpacity;
    this.callbacks.onOpacityAutoChange?.(autoOpacity);

    // 镜头温和飞近：桌面端微偏右避让右侧阅读卡，手机竖屏拉远并把目标点下移，让完整高亮脑区停在上半屏正中
    const center = this.regionCenters.get(regionId) ?? DEFAULT_TARGET;
    const [ox, oy, oz] = exhibit.cameraOffset;
    const isMobile = window.innerWidth <= 900;
    const distMul = isMobile ? 1.88 : 1.28;
    const endPos = center.clone().add(new THREE.Vector3(ox * distMul, oy * (isMobile ? 1.55 : 1.24), oz * distMul));

    const adjustedTarget = center.clone();
    if (isMobile) {
      adjustedTarget.y -= 0.78;
    } else {
      const viewDir = new THREE.Vector3().subVectors(center, endPos).normalize();
      const rightVec = new THREE.Vector3().crossVectors(viewDir, new THREE.Vector3(0, 1, 0)).normalize();
      adjustedTarget.addScaledVector(rightVec, 0.32);
    }

    this.animateCameraTo(endPos, adjustedTarget, 820);
    this.applyMaterialStates();
    this.callbacks.onSelectRegion(exhibit);
  }

  public resetView(): void {
    this.selectedRegionId = null;
    this.hoveredRegionId = null;
    this.targetCortexOpacity = 0.85;
    this.callbacks.onOpacityAutoChange?.(0.85);
    this.animateCameraTo(DEFAULT_CAMERA_POS.clone(), DEFAULT_TARGET.clone(), 780);
    this.applyMaterialStates();
    this.callbacks.onSelectRegion(null);
  }

  public getMeshCatalog(): MeshCatalogEntry[] {
    return this.catalog;
  }

  public isPassthroughActive(): boolean {
    return this.cortexOpacity <= PASSTHROUGH_THRESHOLD;
  }

  private animateCameraTo(endPos: THREE.Vector3, endTarget: THREE.Vector3, duration: number): void {
    this.cameraAnim = {
      startPos: this.camera.position.clone(),
      endPos,
      startTarget: this.controls.target.clone(),
      endTarget,
      startTime: performance.now(),
      duration,
    };
  }

  private applyMaterialStates(): void {
    const cortexTransparent = this.cortexOpacity < 0.96;
    const hasSelection = Boolean(this.selectedRegionId);

    for (const m of this.meshMetas) {
      const exhibit = m.exhibitId ? this.regionMap.get(m.exhibitId) ?? null : null;
      const isSelected = Boolean(m.exhibitId && m.exhibitId === this.selectedRegionId);
      const isHovered = Boolean(m.exhibitId && m.exhibitId === this.hoveredRegionId);

      if (m.isOuterCortex) {
        let targetOpacity = this.cortexOpacity;
        if (isSelected && exhibit) {
          targetOpacity = 1;
        } else if (hasSelection) {
          // 其余外皮化作优雅通透的淡米色描图纸半透明轮廓
          targetOpacity = Math.min(this.cortexOpacity, 0.22);
        } else if (isHovered && exhibit) {
          targetOpacity = Math.max(this.cortexOpacity, 0.78);
        }

        const visualOpacity =
          isSelected
            ? 0.999
            : hasSelection
              ? Math.pow(targetOpacity, 1.35) * 0.42
              : targetOpacity >= 0.88
                ? targetOpacity
                : Math.pow(targetOpacity, 1.55) * 0.78;

        m.material.opacity = visualOpacity;
        m.material.transparent = isSelected || cortexTransparent || visualOpacity < 0.99;
        m.material.depthWrite = isSelected || visualOpacity >= 0.86;
        m.mesh.visible = isSelected || targetOpacity > 0.02;
        m.mesh.renderOrder = isSelected ? 999 : visualOpacity < 0.86 ? 2 : 0;
      } else if (!isSelected && !m.isSecondary) {
        if (hasSelection) {
          m.material.transparent = true;
          m.material.opacity = 0.12;
          m.material.depthWrite = false;
          m.mesh.renderOrder = 1;
        } else {
          const isSoftOverlay = m.category === 'meninges_dura' || m.category === 'ventricles';
          m.material.transparent = isSoftOverlay;
          m.material.opacity = m.baseOpacity;
          m.material.depthWrite = !isSoftOverlay;
          m.mesh.renderOrder = 0;
        }
      }

      if (exhibit?.isDeepStructure) {
        m.mesh.renderOrder = isSelected ? 999 : hasSelection ? 1 : 2;
        m.material.depthTest = true;
      }

      if (exhibit) {
        const accent = new THREE.Color(exhibit.color);
        if (isSelected) {
          // 聚光灯主角：使用 transparent:true + opacity:0.999 + renderOrder:999，
          // 确保它永远渲染在半透明轮廓之上，色彩浓郁清晰、绝不被白雾蒙住
          m.material.emissive.copy(accent);
          m.material.emissiveIntensity = exhibit.isDeepStructure ? 0.36 : 0.2;
          m.material.color.copy(accent).lerp(new THREE.Color(0xf6efe0), exhibit.isDeepStructure ? 0.05 : 0.14);
          m.material.transparent = true;
          m.material.opacity = 0.999;
          m.material.depthWrite = true;
          m.mesh.renderOrder = 999;
        } else if (hasSelection) {
          m.material.emissive.setHex(0x2a2218);
          m.material.emissiveIntensity = 0.02;
          m.material.color.copy(m.baseColor).lerp(new THREE.Color(0xdccfb8), 0.62);
          m.material.transparent = true;
          m.material.opacity = 0.13;
          m.material.depthWrite = false;
          m.mesh.renderOrder = 1;
        } else if (isHovered) {
          m.material.emissive.copy(accent);
          m.material.emissiveIntensity = exhibit.isDeepStructure ? 0.28 : 0.14;
          m.material.color.copy(m.baseColor).lerp(accent, 0.2);
        } else {
          m.material.emissive.copy(m.baseEmissive);
          m.material.emissiveIntensity = m.baseEmissiveIntensity;
          m.material.color.copy(m.baseColor);
          if (exhibit.isDeepStructure) {
            m.material.transparent = false;
            m.material.opacity = 1;
            m.material.depthWrite = true;
          }
        }
      }
    }
  }

  private getPickableMeshes(): THREE.Object3D[] {
    const passthrough = this.isPassthroughActive();
    const list: THREE.Object3D[] = [];
    for (const m of this.meshMetas) {
      if (!m.mesh.visible) continue;
      if (!m.exhibitId) continue;
      // 透明度低于阈值时，外层皮层射线穿透，可直接点中海马体和胼胝体
      if (passthrough && m.isOuterCortex) continue;
      list.push(m.mesh);
    }
    return list;
  }

  private pickExhibit(clientX: number, clientY: number): RegionExhibit | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointer, this.camera);
    const targets = this.getPickableMeshes();
    if (targets.length === 0) return null;

    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length === 0) return null;

    const hitMesh = hits[0].object;
    const found = this.meshMetas.find((m) => m.mesh === hitMesh);
    if (!found?.exhibitId) return null;
    return this.regionMap.get(found.exhibitId) ?? null;
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;

    const onResize = () => {
      const width = this.container.clientWidth || window.innerWidth;
      const height = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(width, height);
    };

    const onPointerMove = (e: PointerEvent) => {
      const exhibit = this.pickExhibit(e.clientX, e.clientY);
      const newId = exhibit?.id ?? null;
      if (newId !== this.hoveredRegionId) {
        this.hoveredRegionId = newId;
        this.applyMaterialStates();
        dom.style.cursor = newId ? 'pointer' : 'grab';
      }
      this.callbacks.onHoverRegion(exhibit, e.clientX, e.clientY);
    };

    const onPointerLeave = () => {
      if (this.hoveredRegionId !== null) {
        this.hoveredRegionId = null;
        this.applyMaterialStates();
      }
      this.callbacks.onHoverRegion(null, 0, 0);
    };

    const onPointerDown = (e: PointerEvent) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      const dx = e.clientX - this.pointerDownPos.x;
      const dy = e.clientY - this.pointerDownPos.y;
      if (Math.hypot(dx, dy) > 6) return; // 拖拽旋转不触发点击

      const exhibit = this.pickExhibit(e.clientX, e.clientY);
      if (exhibit) {
        this.selectRegion(exhibit.id);
      }
    };

    window.addEventListener('resize', onResize);
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerleave', onPointerLeave);
    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointerup', onPointerUp);

    this.cleanupEvents = () => {
      window.removeEventListener('resize', onResize);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerleave', onPointerLeave);
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointerup', onPointerUp);
    };
  }

  private cleanupEvents = () => {};

  private animate = (): void => {
    this.rafId = requestAnimationFrame(this.animate);
    const elapsed = this.clock.getElapsedTime();

    // 平滑过渡外层皮层透明度（例如点选海马体时自动变透）
    if (Math.abs(this.cortexOpacity - this.targetCortexOpacity) > 0.004) {
      this.cortexOpacity += (this.targetCortexOpacity - this.cortexOpacity) * 0.1;
      this.applyMaterialStates();
    } else if (this.cortexOpacity !== this.targetCortexOpacity) {
      this.cortexOpacity = this.targetCortexOpacity;
      this.applyMaterialStates();
    }

    // 轻微呼吸悬浮感，增添博物馆展品氛围
    if (this.brainGroup) {
      this.brainGroup.position.y = Math.sin(elapsed * 0.7) * 0.025;
    }
    if (this.pedestalRing) {
      const mat = this.pedestalRing.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.34 + Math.sin(elapsed * 0.9) * 0.08;
    }

    // 深层选中展品柔和脉动（复古手稿克制微光）
    if (this.selectedRegionId) {
      const exhibit = this.regionMap.get(this.selectedRegionId);
      if (exhibit?.isDeepStructure) {
        const pulse = 0.34 + Math.sin(elapsed * 2.2) * 0.1;
        const list = this.regionMeshes.get(exhibit.id) ?? [];
        for (const m of list) {
          m.material.emissiveIntensity = pulse;
        }
      }
    }

    // 镜头平滑飞近
    if (this.cameraAnim) {
      const t = Math.min(1, (performance.now() - this.cameraAnim.startTime) / this.cameraAnim.duration);
      const eased = easeOutCubic(t);
      this.camera.position.lerpVectors(this.cameraAnim.startPos, this.cameraAnim.endPos, eased);
      this.controls.target.lerpVectors(this.cameraAnim.startTarget, this.cameraAnim.endTarget, eased);
      if (t >= 1) {
        this.cameraAnim = null;
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.cleanupEvents();
    this.controls.dispose();
    this.renderer.dispose();
  }
}
