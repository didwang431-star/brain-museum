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
    this.scene.fog = new THREE.FogExp2(0x060a14, 0.068);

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
    this.renderer.toneMappingExposure = 1.18;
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
    const hemi = new THREE.HemisphereLight(0xbddaff, 0x162238, 0.85);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff5eb, 1.55);
    key.position.set(5, 6, 5);
    this.scene.add(key);

    const fill = new THREE.DirectionalLight(0x6ec5ff, 0.72);
    fill.position.set(-5, 2, 3);
    this.scene.add(fill);

    // 冷色轮廓背光，勾勒暗部脑沟轮廓
    const rim = new THREE.DirectionalLight(0x4ef2d2, 0.85);
    rim.position.set(-2, 4, -6);
    this.scene.add(rim);

    const bottom = new THREE.PointLight(0x3a64b0, 0.9, 12);
    bottom.position.set(0, -3.2, 0);
    this.scene.add(bottom);
  }

  private setupVitrineBackdrop(): void {
    // 展柜底部全息光环（紧贴脑干下方，烘托漂浮展品感）
    const ringGeo = new THREE.RingGeometry(1.18, 1.21, 96);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x5ec8ff,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -1.2;
    this.pedestalRing = ring;
    this.scene.add(ring);

    const outerRingGeo = new THREE.RingGeometry(1.56, 1.575, 96);
    const outerRingMat = new THREE.MeshBasicMaterial({
      color: 0x4ef2d2,
      transparent: true,
      opacity: 0.12,
      side: THREE.DoubleSide,
    });
    const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = -1.2;
    this.scene.add(outerRing);

    // 圆形柔光尘埃贴图，避免方形像素点
    const dotCanvas = document.createElement('canvas');
    dotCanvas.width = 32;
    dotCanvas.height = 32;
    const dotCtx = dotCanvas.getContext('2d');
    if (dotCtx) {
      const grad = dotCtx.createRadialGradient(16, 16, 0, 16, 16, 16);
      grad.addColorStop(0, 'rgba(180, 230, 255, 1)');
      grad.addColorStop(0.45, 'rgba(120, 200, 255, 0.45)');
      grad.addColorStop(1, 'rgba(120, 200, 255, 0)');
      dotCtx.fillStyle = grad;
      dotCtx.fillRect(0, 0, 32, 32);
    }
    const dotTexture = new THREE.CanvasTexture(dotCanvas);

    // 柔和漂浮尘埃粒子，营造暗黑博物馆展柜景深
    const particleCount = 120;
    const positions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      const r = 2.8 + Math.random() * 5.0;
      const theta = Math.random() * Math.PI * 2;
      const y = (Math.random() - 0.45) * 4.2;
      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(theta) * r;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const pMat = new THREE.PointsMaterial({
      map: dotTexture,
      color: 0x93d5ff,
      size: 0.065,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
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

    // 计算每个展品脑区的真实包围盒中心，用于镜头精准飞近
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
          color: accent.clone().lerp(new THREE.Color(0xeaf8ff), 0.18),
          emissive: accent.clone(),
          emissiveIntensity: 0.65,
          roughness: 0.24,
          metalness: 0.15,
          transparent: false,
          opacity: 1,
          depthWrite: true,
        });
      }
      // 外层展品脑区：保留脑沟真实光影质感，轻微融入展品主色
      return new THREE.MeshStandardMaterial({
        color: new THREE.Color(0x9cb7d6).lerp(accent, 0.34),
        emissive: accent.clone(),
        emissiveIntensity: 0.12,
        roughness: 0.45,
        metalness: 0.08,
        transparent: true,
        opacity: this.cortexOpacity,
      });
    }

    if (isOuterCortex) {
      return new THREE.MeshStandardMaterial({
        color: new THREE.Color(0x88a2c4),
        emissive: new THREE.Color(0x0b1a33),
        emissiveIntensity: 0.16,
        roughness: 0.52,
        metalness: 0.08,
        transparent: true,
        opacity: this.cortexOpacity,
      });
    }

    // 非展品深层/小脑/脑干结构
    const tintByCategory: Record<string, number> = {
      cerebellum: 0x6f84a3,
      brainstem: 0x6c7c96,
      diencephalon: 0x7b98b8,
      deep_grey: 0x6a9bb0,
      white_matter: 0xaabed4,
      arteries: 0xd15b6d,
      veins_sinuses: 0x4c79c7,
      cranial_nerves: 0xd8c37a,
      tracts: 0x7ac7c4,
      ventricles: 0x57b8ff,
      meninges_dura: 0x6d7d96,
    };

    const hex = tintByCategory[category] ?? 0x7a92b0;
    const isSoftOverlay = category === 'meninges_dura' || category === 'ventricles';

    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(hex),
      emissive: new THREE.Color(hex).multiplyScalar(0.1),
      emissiveIntensity: 0.18,
      roughness: 0.55,
      metalness: 0.08,
      transparent: isSoftOverlay,
      opacity: isSoftOverlay ? 0.35 : 0.92,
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
      this.applyMaterialStates();
      this.callbacks.onSelectRegion(null);
      return;
    }

    const exhibit = this.regionMap.get(regionId);
    if (!exhibit) return;

    // 选中深层结构时自动变透；从深层切回外层皮层展品时自动恢复清晰度
    if (exhibit.isDeepStructure && this.cortexOpacity > exhibit.recommendedCortexOpacity) {
      this.targetCortexOpacity = exhibit.recommendedCortexOpacity;
      this.callbacks.onOpacityAutoChange?.(exhibit.recommendedCortexOpacity);
    } else if (!exhibit.isDeepStructure && this.cortexOpacity < 0.65) {
      this.targetCortexOpacity = exhibit.recommendedCortexOpacity;
      this.callbacks.onOpacityAutoChange?.(exhibit.recommendedCortexOpacity);
    }

    const center = this.regionCenters.get(regionId) ?? DEFAULT_TARGET;
    const [ox, oy, oz] = exhibit.cameraOffset;
    const endPos = center.clone().add(new THREE.Vector3(ox * 1.28, oy * 1.22, oz * 1.28));

    // 当右侧弹出阅读卡时，稍微把观察点向右偏移一点，使脑区舒适落在画面中央空白区
    const viewDir = new THREE.Vector3().subVectors(center, endPos).normalize();
    const rightVec = new THREE.Vector3().crossVectors(viewDir, new THREE.Vector3(0, 1, 0)).normalize();
    const adjustedTarget = center.clone().addScaledVector(rightVec, 0.42);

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
    const selectedExhibit = this.selectedRegionId ? this.regionMap.get(this.selectedRegionId) ?? null : null;
    const focusingDeep = Boolean(selectedExhibit?.isDeepStructure);

    for (const m of this.meshMetas) {
      const exhibit = m.exhibitId ? this.regionMap.get(m.exhibitId) ?? null : null;
      const isSelected = Boolean(m.exhibitId && m.exhibitId === this.selectedRegionId);
      const isHovered = Boolean(m.exhibitId && m.exhibitId === this.hoveredRegionId);

      if (m.isOuterCortex) {
        // 如果某个外层展品正被选中或悬停，适当保留更高可见度
        let targetOpacity = this.cortexOpacity;
        if (isSelected && exhibit) {
          targetOpacity = Math.max(this.cortexOpacity, 0.88);
        } else if (isHovered && exhibit) {
          targetOpacity = Math.max(this.cortexOpacity, 0.72);
        }

        // 多层重叠脑沟在低透明度下会叠加发白，采用平滑指数曲线让透明外壳像通透玻璃罩
        const visualOpacity =
          targetOpacity >= 0.88 ? targetOpacity : Math.pow(targetOpacity, 1.65) * 0.82;

        m.material.opacity = visualOpacity;
        m.material.transparent = cortexTransparent || visualOpacity < 0.99;
        m.material.depthWrite = visualOpacity >= 0.86;
        m.mesh.visible = targetOpacity > 0.02;
        m.mesh.renderOrder = visualOpacity < 0.86 ? 2 : 0;
      } else if (!exhibit && !m.isSecondary) {
        // 聚焦深层展品（海马体/胼胝体）时，把周围非展品深层核团轻轻调淡，让主角如宝石般浮现
        if (focusingDeep && this.cortexOpacity <= PASSTHROUGH_THRESHOLD) {
          m.material.transparent = true;
          m.material.opacity = 0.24;
          m.material.depthWrite = false;
        } else {
          const isSoftOverlay = m.category === 'meninges_dura' || m.category === 'ventricles';
          m.material.transparent = isSoftOverlay;
          m.material.opacity = m.baseOpacity;
          m.material.depthWrite = !isSoftOverlay;
        }
      }

      if (exhibit?.isDeepStructure) {
        m.mesh.renderOrder = isSelected ? 5 : 1;
        m.material.depthTest = !isSelected;
      }

      if (exhibit) {
        const accent = new THREE.Color(exhibit.color);
        if (isSelected) {
          m.material.emissive.copy(accent);
          m.material.emissiveIntensity = exhibit.isDeepStructure ? 1.05 : 0.45;
          m.material.color.copy(m.baseColor).lerp(accent, exhibit.isDeepStructure ? 0.45 : 0.28);
        } else if (isHovered) {
          m.material.emissive.copy(accent);
          m.material.emissiveIntensity = exhibit.isDeepStructure ? 0.82 : 0.32;
          m.material.color.copy(m.baseColor).lerp(accent, 0.18);
        } else {
          m.material.emissive.copy(m.baseEmissive);
          m.material.emissiveIntensity = m.baseEmissiveIntensity;
          m.material.color.copy(m.baseColor);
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

    // 轻微呼吸悬浮感，增添博物馆全息展品氛围
    if (this.brainGroup) {
      this.brainGroup.position.y = Math.sin(elapsed * 0.7) * 0.025;
    }
    if (this.pedestalRing) {
      const mat = this.pedestalRing.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.18 + Math.sin(elapsed * 1.1) * 0.04;
    }

    // 深层选中展品轻微脉动光晕
    if (this.selectedRegionId) {
      const exhibit = this.regionMap.get(this.selectedRegionId);
      if (exhibit?.isDeepStructure) {
        const pulse = 0.86 + Math.sin(elapsed * 2.8) * 0.18;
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
