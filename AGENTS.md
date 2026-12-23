# AGENTS.md — 大脑奇闻录（Brain Curiosities Museum）

## 项目定位
一个纯前端、静态可部署的交互式 3D 神经科学奇闻博物馆网页，以“复古博物志 / 医学手稿”为视觉风格（暖米纸色背景、墨绿与暗金配色），用真实解剖 3D 大脑模型承载神经科学史上的经典案例与诡异实验。

## 技术栈
- 构建工具：Vite + TypeScript（原生 DOM/CSS，不引入重型前端框架，保持新手可读易改）
- 3D 渲染：Three.js（`OrbitControls`、`GLTFLoader`、`DRACOLoader`）
- 静态部署：纯前端项目，不搭后端数据库；Draco 解码器随项目本地存放于 `public/draco/`，避免运行时强依赖外网 CDN

## 目录红线（代码与内容严格分离）
- `public/models/brain.glb`：3D 脑解剖模型（Draco 压缩 GLB）
- `public/draco/`：本地 Draco 解码器文件
- `src/data/regions.json`：**唯一的故事内容与脑区映射数据源**
  - 所有脑区文案（名称、一句话人设、历史发现时间线、经典实验过程、延伸文献占位、`meshNames` 真实子网格映射、颜色、镜头角度提示）都必须放在这里，禁止硬编码进 3D 或 UI 代码。
- `scripts/export-meshes.mjs`：用于读取 `.glb` 并导出真实子网格（Mesh）名称列表的辅助脚本
- `src/scene/`：Three.js 场景、灯光、模型加载、悬停高亮、透明度与射线穿透、镜头平滑聚焦逻辑
- `src/ui/`：侧边阅读卡、透明度控制条、图例与开发辅助面板（导出现有模型网格名单）

## 交互与内容原则
1. **悬停与点击**：鼠标悬停脑区微发光并提示名称；点击选中后镜头平滑飞近对应区域，弹出侧边阅读卡；支持一键重置全景。
2. **透明度与点击穿透**：提供“外层皮层透明度滑块”。当皮层透明到一定阈值以下时，射线检测必须自动穿透外层皮层，确保用户能够顺畅选中深层结构（如海马体、胼胝体）。
3. **侧边阅读卡固定 4 个板块**：
   - 卷首题记（精炼优雅的展品导语）
   - 历史发现脉络
   - 经典实验与病例纪实（兼顾细节与神经科学哲学意味）
   - 延伸文献与档案（**严禁编造假的论文 DOI 或虚假链接**；只写入已核实的真实 DOI 或权威资料链接）
4. **开源模型署名（CC BY-SA 4.0）**：
   - 只要使用 `itayinbarr/brainproject` 的 `brain.glb`（源自 Z-Anatomy 与 BodyParts3D/DBCLS），页面角落必须保留清晰的 CC BY-SA 4.0 来源署名与链接。

## 协作习惯
- 修改或新增脑区故事时，优先只改动 `src/data/regions.json`。
- 更换新 `.glb` 模型时，先运行子网格导出脚本（`npm run export-meshes`）确认真实 Mesh 名称，再更新 `src/data/regions.json` 的 `meshNames`。
