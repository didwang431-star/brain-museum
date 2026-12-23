import fs from 'node:fs';
import path from 'node:path';

/**
 * 读取 GLB 文件的 JSON chunk，导出所有节点/子网格名称与 glTF extras 元数据。
 * 无需浏览器或 Draco 解码器，瞬间即可列出真实脑区命名，方便维护 src/data/regions.json。
 */
const root = process.cwd();
const modelPath = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(root, 'public', 'models', 'brain.glb');
const outPath = path.join(root, 'scripts', 'mesh-list.json');

if (!fs.existsSync(modelPath)) {
  console.error(`未找到模型文件: ${modelPath}`);
  console.error('请先将 brain.glb 放到 public/models/brain.glb，或通过参数传入路径。');
  process.exit(1);
}

const buf = fs.readFileSync(modelPath);
if (buf.length < 20) {
  console.error('文件过小，可能下载不完整。');
  process.exit(1);
}

const magic = buf.toString('ascii', 0, 4);
if (magic !== 'glTF') {
  console.error(`不是有效的 GLB 文件（magic="${magic}"）。可能是 HTML 错误页或 Git LFS 指针文件。`);
  process.exit(1);
}

const version = buf.readUInt32LE(4);
const jsonChunkLength = buf.readUInt32LE(12);
const jsonChunkType = buf.toString('ascii', 16, 20);

if (jsonChunkType !== 'JSON') {
  console.error(`未找到 GLB JSON chunk（type="${jsonChunkType}"）。`);
  process.exit(1);
}

const gltf = JSON.parse(buf.toString('utf8', 20, 20 + jsonChunkLength));
const nodes = gltf.nodes ?? [];
const meshes = gltf.meshes ?? [];

const entries = [];
for (let i = 0; i < nodes.length; i++) {
  const node = nodes[i];
  if (node.mesh === undefined) continue;
  const mesh = meshes[node.mesh] ?? {};
  entries.push({
    nodeIndex: i,
    nodeName: node.name ?? '',
    meshName: mesh.name ?? '',
    extras: node.extras ?? mesh.extras ?? null,
    hasDraco: Boolean(
      mesh.primitives?.some((p) => p.extensions?.KHR_draco_mesh_compression),
    ),
  });
}

// 统计常见分类 / subsystem（如果模型自带 glTF extras）
const subsystems = {};
for (const e of entries) {
  const sub = e.extras?.subsystem ?? e.extras?.category ?? e.extras?.system ?? 'unknown';
  subsystems[sub] = (subsystems[sub] ?? 0) + 1;
}

const report = {
  modelPath: path.relative(root, modelPath),
  glbVersion: version,
  fileSizeBytes: buf.length,
  totalMeshNodes: entries.length,
  usesDraco: entries.some((e) => e.hasDraco),
  subsystems,
  entries,
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');

console.log(`已导出 ${entries.length} 个网格节点到: ${path.relative(root, outPath)}`);
console.log(`模型大小: ${(buf.length / 1024 / 1024).toFixed(2)} MB | Draco 压缩: ${report.usesDraco ? '是' : '否'}`);
if (Object.keys(subsystems).length > 1 || !subsystems.unknown) {
  console.log('子系统统计:', subsystems);
}
console.log('前 15 个网格名示例:');
for (const e of entries.slice(0, 15)) {
  const label = e.extras?.label ?? e.extras?.name ?? '';
  console.log(`  - ${e.nodeName || e.meshName}${label ? ` (${label})` : ''}`);
}
