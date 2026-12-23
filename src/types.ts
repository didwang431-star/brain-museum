export interface TimelineItem {
  year: string;
  event: string;
}

export interface ReferenceItem {
  title: string;
  authors: string;
  year: string;
  venue: string;
  doi: string;
  url?: string;
  note?: string;
}

export interface RegionExhibit {
  id: string;
  exhibitNo: string;
  name: string;
  englishName: string;
  caseName: string;
  isDeepStructure: boolean;
  recommendedCortexOpacity: number;
  color: string;
  cameraOffset: [number, number, number];
  /** 选中后从大脑剥离弹出的世界空间位移向量 */
  pullOffset?: [number, number, number];
  /** 左右对称结构是否向两侧分开弹出（如颞叶） */
  splitBilateral?: boolean;
  meshNames: string[];
  tagline: string;
  timeline: TimelineItem[];
  experiment: string;
  references: ReferenceItem[];
}

export interface AttributionInfo {
  project: string;
  projectUrl: string;
  sources: string;
  license: string;
  licenseUrl: string;
}

export interface RegionsConfig {
  meta: {
    title: string;
    subtitle: string;
    modelPath: string;
    dracoPath: string;
    attribution: AttributionInfo;
  };
  outerCortexRegions: string[];
  secondaryCategories: string[];
  regions: RegionExhibit[];
}

export interface MeshCatalogEntry {
  name: string;
  category: string;
  region: string;
  side: string;
  label: string;
  mappedRegionId: string | null;
  mappedRegionName: string | null;
}
