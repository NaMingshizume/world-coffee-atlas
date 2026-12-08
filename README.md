# 世界咖啡档案

这是静态 Sites 项目。产区地图按世界、大洲、国家、产区和局部视窗浏览。点选产区或将地图放大并对准产区参考点，会打开三维地形。

## 本地查看

```powershell
py -3.12 -m http.server 8043 --bind 127.0.0.1 --directory dist
```

在浏览器打开 [本地预览](http://127.0.0.1:8043/)。页面和地形数据都在 `dist/`。

## 更新档案

地区、品种、处理法、批次对照与来源存放在 `dist/data/atlas.json`，结构见同目录的 `atlas.schema.json`。地区使用固定 ID，局部视窗通过 `parent` 指向所属产区。需要复核时更新来源及核验日期。未知字段可保留待考证标记，已交叉验证的字段同时记录佐证说明。

新增产区或修改地形中心点后，可用安装了 Pillow 的 Python 重新采样。命令可接一个或多个产区 ID，省略时更新全部网格。

```powershell
py -3.12 scripts/build-terrain.py boquete
node scripts/check-atlas.mjs
```

高程来自 Mapzen Terrarium / AWS 公开数据。页面按产区载入站点内的采样网格。底图为 Natural Earth 的 1:110m 国家边界。
