# 命令和计划

`KN` 指向 `scripts/keynote.py`。执行示例时将占位路径换成实际路径。输出必须是全新路径，父目录须存在。命令按顺序运行。状态、检查和构建结果为 JSON，可能包含原文和演讲备注，只在本地工作目录保存。

```sh
KN="${CODEX_HOME:-$HOME/.codex}/skills/keynote-native/scripts/keynote.py"
python3 "$KN" status
python3 "$KN" inspect
python3 "$KN" inspect "原稿.key"
python3 "$KN" build "计划.json" "新版.key" --source "原稿.key"
python3 "$KN" build "$(dirname "$KN")/../references/spacing.json" "字距.key"
python3 "$KN" export "字距.key" "预览"
python3 "$KN" export "字距.key" "演示.pdf"
python3 "$KN" export "字距.key" "演示.pptx"
python3 "$KN" export "字距.key" "演示.m4v"
```

`status` 列出版本、打开文稿数、主题名称。`inspect` 返回实际画布、布局、备注、转场及顶层对象。`index` 是同一页同一 `kind` 内从 1 开始的原生序号，可能跳号。按检查结果定位，不按数组下标猜测。分组仅报告数量。`rgb` 是 Keynote 回读值，通常为 0 到 1 的浮点数组。混合文本的字体、颜色可能只代表部分文字。

## 新建

```json
{
  "theme": "light",
  "width": 1920,
  "height": 1080,
  "slides": [
    {
      "notes": "先交代本次讨论的目的。",
      "add": [
        {"kind":"text","x":110,"y":120,"w":1500,"text":"试点如何进入下一阶段？","size":82,"font":"PingFangSC-Semibold","color":"#182637"},
        {"kind":"table","x":110,"y":340,"w":1150,"h":320,"rows":[["议题","负责人"],["范围","产品组"],["验收","交付组"]]}
      ]
    }
  ]
}
```

默认浅色宽屏。`theme` 取 `light`、`dark` 或本机完整主题名。默认查找「空白」或 `Blank`。其他布局使用 `layout` 指定准确名称。提供 `title`、`body` 时会写入原生标题、正文占位符，需要选择有相应占位符的布局。`notes` 为演讲者备注。

## 改稿和模板

```json
{
  "slides": [
    {"edit":1,"set":[{"kind":"text","index":1,"expect":"季度回顾","text":"年度回顾","x":110}]},
    {"duplicate":1,"notes":"收尾时邀请提问。","set":[{"kind":"text","index":1,"expect":"年度回顾","text":"提问与讨论"}]}
  ]
}
```

- `--source` 模式沿用主题和尺寸。`slides` 是顺序操作，未指定操作的项会追加一页。`edit` 编辑当前页码，`duplicate` 复制指定页至末尾，`{"delete":2}` 删除当前第 2 页。按操作后的页码继续，只在任务需要时删除。使用原稿作为视觉模板时，可先复制所需页再降序删除不需要的样张。
- 每步先设置页面属性，再执行 `set`，最后执行 `add`。修改对象需提供 `kind`、`index`。改文案优先附原文 `expect`，不匹配时停止。`text` 替换整个文本框，可能改变局部字体和链接。只改位置时不传 `text`。新增对象必须给整数 `x`、`y`，以左上角为原点，单位按文稿坐标。
- `text`、`shape` 接受 `text`、`font`、`size`、`color`（文字颜色 `#RRGGBB`）、`w`、`opacity`（0 到 100）。文本框高度自动计算。形状使用主题默认外观，可设 `h`。
- `image` 用 `path` 指向本地图片，支持相对计划文件的位置。一般只给 `w` 或 `h` 保持比例，可设 `opacity`。`table` 使用矩形 `rows` 数组，只写文本和数字。宽高可能受 Keynote 约束，检查读回值。现有表格和图片可移位、调整大小，替换图像或修改单元格内容时另用原生界面。
- `transition` 放在切出的页面。`effect` 可取 `magic move`、`dissolve`、`push`、`wipe`、`fade through color`、`no transition effect`。`duration` 为正秒数，默认 1。`auto` 默认为 `false`，自动时可指定 `delay` 秒。复制页自动清除继承的转场，下一步可重新指定。神奇移动要让复制页紧跟原页，保持对象身份，只改需要变化的属性。

## 导出

无后缀目标生成 PNG 目录，按可见页数核对文件。跳过页不计入常规预览。`.pdf`、`.pptx` 和 1080p `.m4v` 使用 Keynote 原生导出。PowerPoint 兼容性需单独验证，视频采用 Keynote 的播放时序。需要更精细的计时、其他格式或包含跳过页时，在副本中检查「导出」选项。
