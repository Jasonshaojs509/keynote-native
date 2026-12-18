import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import zipfile


BRIDGE = Path(__file__).with_name("native.js")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def fields(obj, allowed):
    require(isinstance(obj, dict), "需要 JSON 对象")
    unknown = set(obj) - set(allowed.split())
    require(not unknown, f"不支持的字段 {sorted(unknown)}")


def read_plan(path, editing):
    plan = json.loads(path.read_text(encoding="utf-8"))
    fields(plan, "slides" if editing else "theme width height slides")
    if "theme" in plan:
        require(isinstance(plan["theme"], str) and plan["theme"].strip(), "主题名称无效")
    for axis in ("width", "height"):
        if axis in plan:
            require(type(plan[axis]) is int and plan[axis] > 0, f"{axis} 应为正整数")
    require(isinstance(plan.get("slides"), list) and plan["slides"], "需要非空 slides 数组")
    for number, page in enumerate(plan["slides"], 1):
        fields(page, "edit duplicate delete layout title body notes transition set add")
        selectors = set(page) & {"edit", "duplicate", "delete"}
        require(len(selectors) <= 1, f"第 {number} 步的操作冲突")
        require(not selectors or editing or number > 1, "新建文稿的第一步需要创建页面")
        for selector in selectors:
            require(type(page[selector]) is int and page[selector] > 0, "页码从 1 开始")
        require("delete" not in page or len(page) == 1, "删除页面须单独执行")
        for key in ("layout", "title", "body", "notes"):
            if key in page:
                require(isinstance(page[key], str), f"{key} 应为文本")
        if "transition" in page:
            transition = page["transition"]
            fields(transition, "effect duration auto delay")
            require(transition.get("effect") in ("magic move", "dissolve", "push", "wipe",
                    "fade through color", "no transition effect"), "不支持的转场名称")
            require(type(transition.get("auto", False)) is bool, "auto 应为布尔值")
            for field in ("duration", "delay"):
                value = transition.get(field, 1)
                require(type(value) in (float, int) and value >= 0 and
                        (field == "delay" or value > 0), f"{field} 无效")
        for action in ("set", "add"):
            require(isinstance(page.get(action, []), list), f"{action} 应为数组")
            for obj in page.get(action, []):
                fields(obj, "kind index expect text font size color x y w h opacity path rows")
                kind = obj.get("kind")
                require(kind in ("text", "image", "shape", "table"), "未知对象类型")
                if action == "set":
                    require(type(obj.get("index")) is int and obj["index"] > 0, "需要对象编号 index")
                    require(not {"path", "rows"} & obj.keys(), "现有图片和表格只支持调整几何属性")
                else:
                    require(not {"index", "expect"} & obj.keys(), "新增对象不能指定 index 或 expect")
                    require("x" in obj and "y" in obj, "新增对象需指定 x 和 y")
                if kind not in ("text", "shape"):
                    require(not {"text", "font", "size", "color", "expect"} & obj.keys(), "文字属性只适用于文本或形状")
                for field in ("text", "expect", "font"):
                    if field in obj:
                        require(isinstance(obj[field], str), f"{field} 应为文本")
                for field in ("x", "y", "w", "h", "size", "opacity"):
                    if field in obj:
                        require(type(obj[field]) is int, f"{field} 应为整数")
                require(min(obj.get(field, 1) for field in ("w", "h", "size")) > 0, "尺寸必须大于零")
                require(0 <= obj.get("opacity", 100) <= 100, "不透明度范围为 0 到 100")
                require(kind != "table" or "opacity" not in obj, "不支持表格透明度")
                require(kind != "text" or "h" not in obj, "文本高度由 Keynote 自动计算")
                require(kind == "image" or "path" not in obj, "path 只用于图片")
                require(kind == "table" or "rows" not in obj, "rows 只用于表格")
                if kind == "text" and action == "add":
                    require(obj.get("text"), "新文本不能为空")
                if kind == "image" and action == "add":
                    image = (path.parent / obj["path"]).resolve(strict=True)
                    require(image.is_file(), "图片路径无效")
                    obj["path"] = str(image)
                if kind == "table" and action == "add":
                    rows = obj["rows"]
                    require(isinstance(rows, list) and rows and all(isinstance(row, list)
                            and row and len(row) == len(rows[0]) for row in rows), "需要矩形二维表")
                    for row in rows:
                        for value in row:
                            require(type(value) in (str, int, float) and not str(value).lstrip().startswith("="),
                                    "表格只接收文本和数字，不执行公式")
    return plan


def native(*args):
    if args[0] == "render":
        command = ["/usr/bin/osascript", BRIDGE.with_name("render.applescript"), *args[1:]]
    else:
        command = ["/usr/bin/osascript", "-l", "JavaScript", BRIDGE, *args]
    result = subprocess.run(command, capture_output=True, text=True)
    require(result.returncode == 0, result.stderr.strip() or "Keynote 无响应")
    return json.loads(result.stdout)


def verify_export(path, pages):
    suffix = path.suffix.lower()
    if suffix == ".pdf":
        with path.open("rb") as stream:
            require(stream.read(5) == b"%PDF-", "PDF 文件无效")
    elif suffix == ".pptx":
        with zipfile.ZipFile(path) as archive:
            require("ppt/presentation.xml" in archive.namelist(), "PowerPoint 文件无效")
    elif suffix == ".m4v":
        with path.open("rb") as stream:
            require(stream.read(8)[4:] == b"ftyp" and path.stat().st_size > 1024, "视频文件无效")
    else:
        images = sorted(path.glob("*.[pP][nN][gG]"))
        require(len(images) == pages and pages > 0, f"应导出 {pages} 页，实际得到 {len(images)} 张 PNG")
        for image in images:
            with image.open("rb") as stream:
                require(stream.read(8) == b"\x89PNG\r\n\x1a\n", f"图片无效 {image.name}")


def execute(args):
    if args.action == "status":
        return native("status")
    if args.action == "inspect" and not args.source:
        return native("front")
    source = args.source.expanduser().resolve(strict=True) if args.source else None
    if source:
        require(source.suffix.lower() == ".key", "只接受 .key 源文件")
    editing = args.action == "build"
    if editing:
        plan = read_plan(args.plan.resolve(strict=True), bool(source))
    output = args.output.expanduser().absolute() if args.output else None
    if output:
        require(not os.path.lexists(output), f"目标已存在，未覆盖 {output}")
        require(output.parent.is_dir(), "输出目录不存在")
        require(not source or source not in output.resolve().parents, "不能写入源文稿包内部")
        suffixes = (".key",) if editing else (".pdf", ".pptx", ".m4v", "")
        require(output.suffix.lower() in suffixes, "请使用 .key、.pdf、.pptx、.m4v 或无后缀的图片目录")
    with tempfile.TemporaryDirectory(prefix="kn-", dir=output.parent if output else None) as folder:
        root = Path(folder).resolve()
        deck = root / "draft.key"
        if source:
            if source.is_dir():
                require(not any(item.is_symlink() for item in source.rglob("*")), "文稿包含符号链接")
                shutil.copytree(source, deck)
            else:
                shutil.copyfile(source, deck)
        if not output:
            return native("inspect", deck)
        if editing:
            request = root / "plan.json"
            request.write_text(json.dumps(plan, ensure_ascii=False, allow_nan=False), encoding="utf-8")
            written = native("edit" if source else "create", deck, request)
            report = native("inspect", deck)
            require(report["count"] == written["count"], "重新打开后的页数不符")
            staged = deck
        else:
            staged = root / ("preview" + output.suffix.lower())
            if staged.suffix in ("", ".m4v"):
                report = native("render", deck, staged)
                report["format"] = "1080p M4V" if staged.suffix else "PNG"
            else:
                report = native("export", deck, staged)
            verify_export(staged, report["visible"])
        native("publish", staged, output)
        require(not staged.exists() and output.exists(), "目标被占用，未发布")
        report["path"] = str(output)
        return report


def main():
    parser = argparse.ArgumentParser(description="Keynote 原生编辑与检查，所有写入都生成新文件")
    parser.set_defaults(output=None, source=None)
    commands = parser.add_subparsers(dest="action", required=True)
    commands.add_parser("status")
    inspect = commands.add_parser("inspect")
    inspect.add_argument("source", type=Path, nargs="?")
    build = commands.add_parser("build")
    build.add_argument("plan", type=Path)
    build.add_argument("output", type=Path)
    build.add_argument("--source", type=Path)
    export = commands.add_parser("export")
    export.add_argument("source", type=Path)
    export.add_argument("output", type=Path)
    try:
        print(json.dumps(execute(parser.parse_args()), ensure_ascii=False, indent=2))
    except (ValueError, OSError, KeyError, TypeError, zipfile.BadZipFile, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Keynote 操作未完成。{error}\n")


if __name__ == "__main__":
    main()
