# 大脑奇闻与实验博物馆（Museum of Brain Curiosities）

一个纯前端、静态可部署的交互式 3D 神经科学奇闻博物馆网页。以暗黑全息展柜为视觉风格，用真实解剖 3D 大脑模型承载神经科学史上的经典案例与诡异实验。

## 在线预览与交互

- 自由拖拽旋转、滚轮缩放、右键平移、一键重置全景（`R`）
- **外层皮层透明度滑块**：拉至 `55%` 以下自动开启穿透点击，可直接穿过外层皮层选中深层的**海马体**与**胼胝体**
- 左侧导航点击深层展品时，镜头平滑飞近并自动调整外层透明度；右侧弹出固定四段式阅读卡（一句话人设、历史发现时间线、经典/诡异实验过程、延伸文献占位）
- 右上角**「网格名单」**可检索并导出模型中全部 437 个真实解剖子网格名称，便于后续扩充展品映射

## 首发常设展品

1. **海马体**（病人 H.M. / 亨利·莫莱森）
2. **前额叶**（菲尼亚斯·盖奇）
3. **胼胝体**（裂脑实验）
4. **颞叶**（潘菲尔德清醒开颅电极刺激）

> 注：初版卡片中的论文 DOI 均标为“待核实”，未编造任何虚假链接。

## 如何修改内容或模型

- **修改文案 / 新增脑区故事**：只需编辑 `src/data/regions.json`（代码与内容严格分离）。
- **更换 3D 模型**：将新 `.glb` 放入 `public/models/brain.glb`，运行 `npm run export-meshes` 导出真实子网格名称列表，再对齐更新 `src/data/regions.json` 中的 `meshNames`。

## 本地运行

```bash
npm install
npm run dev
```

构建生产静态文件：

```bash
npm run build
```

## 开源模型署名（CC BY-SA 4.0）

本项目使用的 3D 脑解剖模型（`public/models/brain.glb`）来自开源项目 [itayinbarr/brainproject](https://github.com/itayinbarr/brainproject)（源自 **Z-Anatomy** 与 **BodyParts3D / DBCLS**），依据 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 协议使用与署名。
