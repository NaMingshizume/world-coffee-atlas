# 世界咖啡档案 · World Coffee Atlas

一部中文优先的交互式咖啡风土百科。沿世界地图进入具体产区，看山地地形、品种谱系和鲜果到生豆的处理工序。

**[在线体验](https://world-coffee-terroir-atlas.resoluteigloo16.chatgpt.site/)** · [三维地形](https://world-coffee-terroir-atlas.resoluteigloo16.chatgpt.site/#map/region/haraz) · [品种树](https://world-coffee-terroir-atlas.resoluteigloo16.chatgpt.site/#varieties) · [处理法](https://world-coffee-terroir-atlas.resoluteigloo16.chatgpt.site/#process)

[![也门哈拉兹山间的农业梯田](dist/photos/haraz.webp)](https://world-coffee-terroir-atlas.resoluteigloo16.chatgpt.site/#map/region/haraz)

<sub>也门哈拉兹 · [Rod Waddington / Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Haraz_Mountains,_Yemen_(12633745063).jpg) · [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/) · 图像已缩放并转换为 WebP。</sub>

- **看产地**：从全球地图放大到具体产区，旋转三维地形，查阅海拔、土壤和采收档案。
- **追谱系**：点选品种分支，查看有来源的连线。手机端可把相关分支集中到一屏查看。
- **查处理法**：搜索水洗、日晒、蜜处理及其变体，按步骤阅读工序，并对照庄园或研究案例。

现有地图记录涉及 87 个国家和地区，含具名产区及种植分布估计。档案收录 100 项处理法。品种、产区和处理法都可用全站搜索按中文名、原名或别名查找。

## 本地查看

```powershell
py -3.12 -m http.server 8043 --bind 127.0.0.1 --directory dist
```

在浏览器打开 [本地预览](http://127.0.0.1:8043/)。页面和地形数据都在 `dist/`。

## 更新档案

初版深度产区与批次对照存放在 `dist/data/atlas.json`，结构见同目录的 `atlas.schema.json`。手工增加的具名产区在 `editorial-origins.json`，中文显示名、原名别名与称谓差异在 `names-zh.json`。地区使用固定 ID，局部视窗通过 `parent` 指向所属产区。

处理法的分类和索引在 `processes.json`。工序、变体及带来源的庄园案例在按需读取的 `process-dossiers.json`。品种树的关系和对照预设在 `variety-tree.json`，名录性状在 `variety-dossiers.json`。安装 lxml 后可运行 `py -3.12 scripts/import-variety-dossiers.py <本地快照目录> --refresh` 刷新公开名录资料。

`primary-dossiers.json` 以产区 ID 关联机构资料、登记名称和采收记录。同阶段可以保留多个采收范围，每条各带来源。既有竞赛记录保存在 `archive/competition/`，与网站部署目录分开。档案保留 Anacafé 与 Cup of Excellence 的原始称谓、赛事分组、分数和分包编号。仅在来源给出可对照产区名时关联具名产区。公开拍卖表缺失的字段保留为空。

可用 `py -3.12 scripts/import-anacafe-lots.py <原始HTML文件>` 重建 Anacafé 数据。安装 lxml 后运行 `py -3.12 scripts/import-coe-lots.py <本地快照目录> --refresh`，从主办方索引下载缺少的届次快照并重建 Cup of Excellence 数据。省略 `--refresh` 时使用本地快照，`--from-year` 可限定下载届次。

全球地图的 `coverage.json` 用 FAOSTAT 产量和 MapSPAM 模型数据生成。`grids/` 以 ISO 数字代码保存模型单元，只有进入国家或地区后才读取对应文件。模型网格表达栽培面积估计，具名产区的轮廓和参考点保留来源精度。稍后可按国家补充品种、季节、栽培和批次原始证据。

数据刷新使用 `scripts/build-coverage.py`、`scripts/build-origins.py` 与 `scripts/build-variety-index.py`，各脚本接收包含原始下载材料的本地目录。材料的原始入口与许可见 [数据来源](dist/data/data-credits.txt)。

新增产区或修改地形中心点后，可用安装了 Pillow 的 Python 重新采样。命令可接一个或多个产区 ID，省略时更新全部网格。

```powershell
py -3.12 scripts/build-terrain.py boquete
node scripts/check-atlas.mjs
node scripts/check-global.mjs
```

用 `--index coverage`、`--index open-origins`、`--index editorial-origins` 或 `--index primary-dossiers` 刷新对应的地图图层。加 `--missing` 会复用坐标和范围一致的既有网格。

高程来自 Mapzen Terrarium / AWS 公开数据。页面按产区载入站点内的采样网格。底图为 Natural Earth 的 1:110m 国家边界。
