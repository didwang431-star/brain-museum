import type { MeshCatalogEntry, RegionExhibit, RegionsConfig } from '../types';

interface UICallbacks {
  onSelectRegion: (regionId: string) => void;
  onOpacityChange: (opacity: number) => void;
  onToggleSecondary: (visible: boolean) => void;
  onReset: () => void;
  onCloseCard: () => void;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export class MuseumUI {
  private config: RegionsConfig;
  private callbacks: UICallbacks;

  private navEl = document.getElementById('region-nav')!;
  private dockEl = document.getElementById('control-dock')!;
  private mobileDockBtn = document.getElementById('btn-mobile-dock');
  private mobileDockLabel = document.getElementById('mobile-dock-label');
  private sliderEl = document.getElementById('cortex-opacity') as HTMLInputElement;
  private sliderValueEl = document.getElementById('cortex-opacity-value')!;
  private passthroughHintEl = document.getElementById('passthrough-hint')!;
  private tooltipEl = document.getElementById('hover-tooltip')!;
  private cardEl = document.getElementById('reading-card')!;
  private cardContentEl = document.getElementById('reading-card-content')!;
  private loadingOverlay = document.getElementById('loading-overlay')!;
  private loadingText = document.getElementById('loading-text')!;
  private loadingSubtext = document.getElementById('loading-subtext')!;

  private devModal = document.getElementById('dev-modal')!;
  private devSummary = document.getElementById('dev-modal-summary')!;
  private devFilter = document.getElementById('dev-mesh-filter') as HTMLInputElement;
  private devList = document.getElementById('dev-mesh-list')!;
  private mascotEl = document.getElementById('brain-mascot');
  private mascotBubbleEl = document.getElementById('mascot-bubble');
  private mascotTimer = 0;
  private mascotIdx = 0;
  private readonly mascotQuotes = [
    '当意识凝视大脑，深渊也在凝视自己。',
    '在颅腔的永夜里，微弱的电光拼出了整座宇宙。',
    '它没有痛觉神经，却能梦出世间一切痛与美。',
    '两亿根纤维一旦沉默，一个灵魂便可能一分为二。',
    '你所确信的“此刻”，或许只是大脑迟到的剪辑。',
    '拉低左侧透明度滑块，窥见皮层之下的隐秘器官。',
  ];

  private catalog: MeshCatalogEntry[] = [];
  private pillButtons = new Map<string, HTMLButtonElement>();

  constructor(config: RegionsConfig, callbacks: UICallbacks) {
    this.config = config;
    this.callbacks = callbacks;

    this.renderNav();
    this.injectSecondaryToggle();
    this.initMobileDock();
    this.bindEvents();
    this.updateOpacityUI(Number(this.sliderEl.value) / 100);
  }

  private isMobileViewport(): boolean {
    return window.innerWidth <= 900;
  }

  private setMobileDockOpen(open: boolean): void {
    this.dockEl.classList.toggle('mobile-open', open);
    this.mobileDockBtn?.setAttribute('aria-expanded', String(open));
    if (this.mobileDockLabel) {
      this.mobileDockLabel.textContent = open ? '收起目录' : '九大脑区目录 · 透明度';
    }
  }

  private initMobileDock(): void {
    this.setMobileDockOpen(false);
    this.mobileDockBtn?.addEventListener('click', () => {
      const willOpen = !this.dockEl.classList.contains('mobile-open');
      this.setMobileDockOpen(willOpen);
    });
    window.addEventListener('resize', () => {
      if (!this.isMobileViewport()) {
        this.setMobileDockOpen(false);
      }
    });
  }

  private renderNav(): void {
    this.navEl.innerHTML = '';
    for (const region of this.config.regions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'region-pill';
      btn.style.setProperty('--pill-color', region.color);
      btn.innerHTML = `
        <span class="region-dot"></span>
        <span class="region-pill-text">
          <span class="region-pill-title">
            <span>${escapeHtml(region.name)}${region.isDeepStructure ? '<span class="deep-badge">深层</span>' : ''}</span>
            <span class="region-pill-no">${escapeHtml(region.exhibitNo)}</span>
          </span>
          <span class="region-pill-case">${escapeHtml(region.caseName)}</span>
        </span>
      `;
      btn.addEventListener('click', () => {
        if (this.isMobileViewport()) {
          this.setMobileDockOpen(false);
        }
        this.callbacks.onSelectRegion(region.id);
      });
      this.navEl.appendChild(btn);
      this.pillButtons.set(region.id, btn);
    }
  }

  private injectSecondaryToggle(): void {
    const sliderSection = this.sliderEl.closest('.dock-slider-section');
    if (!sliderSection) return;

    const label = document.createElement('label');
    label.className = 'dock-toggle-row';
    label.innerHTML = `
      <span>显示血管 / 颅神经 / 纤维束</span>
      <input id="toggle-secondary" type="checkbox" />
    `;
    sliderSection.appendChild(label);

    const checkbox = label.querySelector('#toggle-secondary') as HTMLInputElement;
    checkbox.addEventListener('change', () => {
      this.callbacks.onToggleSecondary(checkbox.checked);
    });
  }

  private bindEvents(): void {
    this.sliderEl.addEventListener('input', () => {
      const opacity = Number(this.sliderEl.value) / 100;
      this.updateOpacityUI(opacity);
      this.callbacks.onOpacityChange(opacity);
    });

    document.getElementById('btn-reset')?.addEventListener('click', () => {
      this.callbacks.onReset();
    });

    document.getElementById('btn-close-card')?.addEventListener('click', () => {
      this.callbacks.onCloseCard();
    });

    document.getElementById('btn-dev')?.addEventListener('click', () => {
      this.openDevModal();
    });

    document.getElementById('btn-close-dev')?.addEventListener('click', () => {
      this.devModal.classList.add('hidden');
    });

    this.devModal.addEventListener('click', (e) => {
      if (e.target === this.devModal) {
        this.devModal.classList.add('hidden');
      }
    });

    this.devFilter.addEventListener('input', () => {
      this.renderDevMeshList(this.devFilter.value.trim().toLowerCase());
    });

    document.getElementById('btn-export-json')?.addEventListener('click', () => {
      this.downloadMeshJson();
    });

    const triggerMascot = () => {
      if (!this.mascotEl || !this.mascotBubbleEl) return;
      this.mascotIdx = (this.mascotIdx + 1) % this.mascotQuotes.length;
      this.mascotBubbleEl.textContent = this.mascotQuotes[this.mascotIdx];
      this.mascotEl.classList.remove('hopping');
      void this.mascotEl.offsetWidth;
      this.mascotEl.classList.add('hopping', 'show-bubble');
      window.clearTimeout(this.mascotTimer);
      this.mascotTimer = window.setTimeout(() => {
        this.mascotEl?.classList.remove('show-bubble');
      }, 3600);
    };

    this.mascotEl?.addEventListener('click', triggerMascot);
    this.mascotEl?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        triggerMascot();
      }
    });
  }

  public updateOpacityUI(opacity: number): void {
    const pct = Math.round(opacity * 100);
    this.sliderEl.value = String(pct);
    this.sliderValueEl.textContent = `${pct}%`;

    if (opacity <= 0.55) {
      this.passthroughHintEl.textContent = '✓ 已开启穿透点击：鼠标可直接穿过外层选中海马体与胼胝体';
      this.passthroughHintEl.classList.add('passthrough-active');
    } else {
      this.passthroughHintEl.textContent = '拖动至 55% 以下可穿透外层，直接点击深层结构';
      this.passthroughHintEl.classList.remove('passthrough-active');
    }
  }

  public setActiveRegion(region: RegionExhibit | null): void {
    for (const [id, btn] of this.pillButtons) {
      btn.classList.toggle('active', Boolean(region && region.id === id));
    }

    if (!region) {
      this.cardEl.classList.add('hidden');
      this.mascotEl?.classList.remove('card-open');
      this.mobileDockBtn?.classList.remove('hidden');
      return;
    }

    this.mascotEl?.classList.add('card-open');
    if (this.isMobileViewport()) {
      this.setMobileDockOpen(false);
      this.mobileDockBtn?.classList.add('hidden');
    }

    this.cardEl.style.setProperty('--card-accent', region.color);
    const timelineHtml = region.timeline
      .map(
        (item) => `
        <li class="timeline-item">
          <span class="timeline-year">${escapeHtml(item.year)}</span>
          <p class="timeline-event">${escapeHtml(item.event)}</p>
        </li>
      `,
      )
      .join('');

    const refsHtml = region.references
      .map(
        (ref) => `
        <div class="ref-item">
          <p class="ref-title">${escapeHtml(ref.title)}</p>
          <p class="ref-meta">${escapeHtml(ref.authors)} · ${escapeHtml(ref.year)} · ${escapeHtml(ref.venue)}</p>
          <div class="ref-actions">
            ${
              ref.doi && ref.doi !== '待核实'
                ? `<span class="ref-doi ref-doi-verified">DOI：${escapeHtml(ref.doi)}</span>`
                : ''
            }
            ${
              ref.url
                ? `<a class="ref-link" href="${escapeHtml(ref.url)}" target="_blank" rel="noopener noreferrer">打开文献 / 资料 ↗</a>`
                : `<span class="ref-doi">DOI：${escapeHtml(ref.doi)}</span>`
            }
          </div>
          ${ref.note ? `<p class="ref-note">${escapeHtml(ref.note)}</p>` : ''}
        </div>
      `,
      )
      .join('');

    const experimentHtml = region.experiment
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => `<p class="card-body">${escapeHtml(p)}</p>`)
      .join('');

    this.cardContentEl.innerHTML = `
      <header class="card-header">
        <div class="card-eyebrow" style="color: ${escapeHtml(region.color)}">
          EXHIBIT ${escapeHtml(region.exhibitNo)} · ${escapeHtml(region.englishName)}
        </div>
        <h2 class="card-title">${escapeHtml(region.name)}</h2>
        <p class="card-subtitle">代表案例：${escapeHtml(region.caseName)}</p>
      </header>

      <section class="card-section">
        <h3 class="card-section-title">卷首题记</h3>
        <p class="card-tagline">${escapeHtml(region.tagline)}</p>
      </section>

      <section class="card-section">
        <h3 class="card-section-title">历史发现脉络</h3>
        <ol class="timeline">${timelineHtml}</ol>
      </section>

      <section class="card-section">
        <h3 class="card-section-title">经典实验与病例纪实</h3>
        ${experimentHtml}
      </section>

      <section class="card-section">
        <h3 class="card-section-title">延伸文献与档案</h3>
        <div class="ref-list">${refsHtml}</div>
      </section>

      <p class="card-mesh-footnote">
        当前映射子网格数：${region.meshNames.length} 个（数据来源：<code>src/data/regions.json</code>）
      </p>
    `;

    this.cardEl.classList.remove('hidden');
    this.cardEl.scrollTop = 0;
  }

  public showHoverTooltip(region: RegionExhibit | null, clientX: number, clientY: number): void {
    if (!region) {
      this.tooltipEl.classList.add('hidden');
      return;
    }
    this.tooltipEl.innerHTML = `<span class="tooltip-dot" style="background:${escapeHtml(region.color)}"></span>${escapeHtml(region.name)} · ${escapeHtml(region.caseName)}`;
    this.tooltipEl.style.left = `${clientX}px`;
    this.tooltipEl.style.top = `${clientY}px`;
    this.tooltipEl.classList.remove('hidden');
  }

  public setLoadProgress(percent: number): void {
    this.loadingText.textContent = `正在加载仿真 3D 解剖脑模型… ${percent}%`;
  }

  public hideLoading(): void {
    this.loadingOverlay.classList.add('fade-out');
    window.setTimeout(() => {
      this.loadingOverlay.classList.add('hidden');
    }, 480);
  }

  public showLoadError(message: string): void {
    this.loadingText.textContent = '模型加载失败';
    this.loadingSubtext.textContent = message;
  }

  public setMeshCatalog(catalog: MeshCatalogEntry[]): void {
    this.catalog = catalog;
    const mapped = catalog.filter((c) => c.mappedRegionId !== null).length;
    this.devSummary.textContent = `共检测到 ${catalog.length} 个真实子网格，当前已映射展品：${mapped} 个。更换新模型后可导出 JSON 用于更新 src/data/regions.json。`;
  }

  private openDevModal(): void {
    this.devModal.classList.remove('hidden');
    this.renderDevMeshList(this.devFilter.value.trim().toLowerCase());
  }

  private renderDevMeshList(query: string): void {
    const filtered = query
      ? this.catalog.filter(
          (item) =>
            item.name.toLowerCase().includes(query) ||
            item.label.toLowerCase().includes(query) ||
            item.region.toLowerCase().includes(query) ||
            item.category.toLowerCase().includes(query) ||
            (item.mappedRegionName ?? '').toLowerCase().includes(query),
        )
      : this.catalog;

    const preview = filtered.slice(0, 260);
    this.devList.innerHTML = preview
      .map(
        (item) => `
        <div class="dev-mesh-row">
          <span class="dev-mesh-name">${escapeHtml(item.name)}</span>
          <span class="dev-mesh-meta">${escapeHtml(item.category)}</span>
          <span class="dev-mesh-meta">${escapeHtml(item.region)}</span>
          <span>${item.mappedRegionName ? `<span class="dev-mesh-mapped">${escapeHtml(item.mappedRegionName)}</span>` : '<span class="dev-mesh-meta">未映射</span>'}</span>
        </div>
      `,
      )
      .join('');

    if (filtered.length > preview.length) {
      this.devList.innerHTML += `<div class="dev-mesh-row"><span class="dev-mesh-meta">仅预览前 ${preview.length} 条（共 ${filtered.length} 条），点击“导出 JSON”查看完整列表。</span></div>`;
    }
  }

  private downloadMeshJson(): void {
    const blob = new Blob([JSON.stringify(this.catalog, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'brain-mesh-catalog.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  public isDevModalOpen(): boolean {
    return !this.devModal.classList.contains('hidden');
  }

  public closeDevModal(): void {
    this.devModal.classList.add('hidden');
  }
}
