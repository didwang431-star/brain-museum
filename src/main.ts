import './style.css';
import rawConfig from './data/regions.json';
import type { RegionsConfig } from './types';
import { BrainScene } from './scene/BrainScene';
import { MuseumUI } from './ui/MuseumUI';

const config = rawConfig as RegionsConfig;

const container = document.getElementById('canvas-container')!;

const scene = new BrainScene(container, config, {
  onSelectRegion(region) {
    ui.setActiveRegion(region);
  },
  onHoverRegion(region, x, y) {
    ui.showHoverTooltip(region, x, y);
  },
  onOpacityAutoChange(opacity) {
    ui.updateOpacityUI(opacity);
  },
  onLoadProgress(percent) {
    ui.setLoadProgress(percent);
  },
  onLoaded(catalog) {
    ui.setMeshCatalog(catalog);
    ui.hideLoading();
  },
  onError() {
    ui.showLoadError('请确认 public/models/brain.glb 与 public/draco/ 解码器文件已就绪。');
  },
});

const ui = new MuseumUI(config, {
  onSelectRegion(regionId) {
    scene.selectRegion(regionId);
  },
  onOpacityChange(opacity) {
    scene.setCortexOpacity(opacity);
  },
  onToggleSecondary(visible) {
    scene.setSecondaryLayersVisible(visible);
  },
  onReset() {
    scene.resetView();
  },
  onCloseCard() {
    scene.selectRegion(null);
  },
});

// 快捷键支持
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
  if (e.key === 'Escape') {
    if (ui.isDevModalOpen()) {
      ui.closeDevModal();
    } else {
      scene.selectRegion(null);
    }
  } else if (e.key === 'r' || e.key === 'R') {
    scene.resetView();
  }
});
