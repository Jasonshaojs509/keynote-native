ObjC.import("Foundation")

const keynote = Application("com.apple.Keynote")
const collections = {text: "textItems", image: "images", shape: "shapes", table: "tables"}
const themes = {dark: "Application/20_BasicBlack/Standard", light: "Application/21_BasicWhite/Standard"}

function check(condition, message) {
    if (!condition) throw Error(message)
}

function layoutFor(deck, name) {
    const names = deck.slideLayouts.name()
    const chosen = name || names.find(value => /^(空白|blank)$/i.test(value))
    check(names.includes(chosen), `找不到布局 ${name || "空白"}，可选 ${names.join("、")}`)
    return deck.slideLayouts.byName(chosen)
}

function atPage(deck, number) {
    check(number > 0 && number <= deck.slides.length, `第 ${number} 页不存在`)
    return deck.slides[number - 1]
}

function addObject(page, data) {
    let item
    if (data.kind === "text") item = keynote.TextItem({objectText: data.text})
    if (data.kind === "shape") item = keynote.Shape({objectText: data.text || ""})
    if (data.kind === "image") item = keynote.Image({file: Path(data.path)})
    if (data.kind === "table") {
        item = keynote.Table({rowCount: data.rows.length, columnCount: data.rows[0].length})
    }
    page[collections[data.kind]].push(item)
    if (data.rows) {
        data.rows.forEach((row, rowIndex) => row.forEach((value, columnIndex) => {
            item.rows[rowIndex].cells[columnIndex].value = value
        }))
    }
    return item
}

function applyObject(page, data, editing) {
    const items = page[collections[data.kind]]
    if (editing) check(data.index <= items.length, `无法找到 ${data.kind} ${data.index}`)
    const item = editing ? items[data.index - 1] : addObject(page, data)
    if (editing) {
        check(!item.locked(), "对象已锁定")
        if (data.expect !== undefined) check(item.objectText() === data.expect, "原文不匹配，已停止")
        if (data.text !== undefined) item.objectText = data.text
    }
    if (data.font) item.objectText.font = data.font
    if (data.size) item.objectText.size = data.size
    if (data.color !== undefined) {
        check(/^#[0-9A-Fa-f]{6}$/.test(data.color), "颜色应为 #RRGGBB")
        item.objectText.color = data.color.slice(1).match(/../g).map(pair => parseInt(pair, 16) * 257)
    }
    if (data.opacity !== undefined) item.opacity = data.opacity
    if (data.w) item.width = data.w
    if (data.h) item.height = data.h
    if (data.x !== undefined || data.y !== undefined) {
        const current = item.position()
        item.position = {x: data.x === undefined ? current.x : data.x,
                         y: data.y === undefined ? current.y : data.y}
    }
}

function applyPage(deck, step, first) {
    if (step.delete) {
        check(deck.slides.length > 1, "不能删除最后一页")
        keynote.delete(atPage(deck, step.delete))
        return
    }
    let page
    if (step.edit) {
        page = atPage(deck, step.edit)
    } else if (step.duplicate) {
        const length = deck.slides.length
        atPage(deck, step.duplicate).duplicate()
        check(deck.slides.length === length + 1, "复制页面失败")
        page = deck.slides[length]
        page.transitionProperties = {transitionEffect: "no transition effect"}
    } else if (first) {
        page = deck.slides[0]
        page.baseLayout = layoutFor(deck, step.layout)
    } else {
        page = keynote.Slide({baseLayout: layoutFor(deck, step.layout)})
        deck.slides.push(page)
    }
    if ((step.edit || step.duplicate) && step.layout) page.baseLayout = layoutFor(deck, step.layout)
    if (step.title !== undefined) {
        page.titleShowing = true
        page.defaultTitleItem.objectText = step.title
    }
    if (step.body !== undefined) {
        page.bodyShowing = true
        page.defaultBodyItem.objectText = step.body
    }
    if (step.notes !== undefined) page.presenterNotes = step.notes
    if (step.transition) {
        const settings = step.transition
        page.transitionProperties = {
            transitionEffect: settings.effect, transitionDuration: settings.duration || 1,
            automaticTransition: settings.auto || false, transitionDelay: settings.delay || 0
        }
        check(page.transitionProperties().transitionEffect === settings.effect, "未能应用转场")
    }
    for (const data of step.set || []) applyObject(page, data, true)
    for (const data of step.add || []) applyObject(page, data, false)
}

function describePage(page, number, width, height, warnings) {
    const objects = []
    const placeholders = new Set()
    for (const kind of Object.keys(collections)) {
        page[collections[kind]]().forEach((item, offset) => {
            const props = kind === "image" ? {
                position: item.position(), width: item.width(), height: item.height(), locked: item.locked()
            } : item.properties()
            if (!props.width && !props.height && !props.objectText) return
            if (kind === "text" && props.pcls === "shape") {
                const signature = JSON.stringify([props.position, props.width, props.height, props.objectText])
                if (placeholders.has(signature)) return
                placeholders.add(signature)
            }
            const box = {kind, index: offset + 1, x: props.position.x, y: props.position.y,
                w: props.width, h: props.height, locked: props.locked}
            if (kind === "text" || kind === "shape") {
                box.text = props.objectText
                if (box.text) {
                    try {
                        box.font = item.objectText.font()
                        box.size = item.objectText.size()
                        box.rgb = item.objectText.color()
                    } catch (error) {
                        warnings.push(`第 ${number} 页 ${kind} ${box.index} 无法完整读取样式`)
                    }
                }
            }
            if (kind === "table") box.dimensions = [props.rowCount, props.columnCount]
            if (box.x < 0 || box.y < 0 || box.x + box.w > width || box.y + box.h > height) {
                warnings.push(`第 ${number} 页 ${kind} ${box.index} 超出画布`)
            }
            if (kind === "table" || box.text) {
                for (const prior of objects.filter(other => other.kind === "table" || other.text)) {
                    const sharedWidth = Math.min(box.x + box.w, prior.x + prior.w) - Math.max(box.x, prior.x)
                    const sharedHeight = Math.min(box.y + box.h, prior.y + prior.h) - Math.max(box.y, prior.y)
                    if (sharedWidth > 2 && sharedHeight > 2) {
                        warnings.push(`第 ${number} 页 ${prior.kind} ${prior.index} 和 ${kind} ${box.index} 可能重叠`)
                    }
                }
            }
            objects.push(box)
        })
    }
    return {number, layout: page.baseLayout.name(), skipped: page.skipped(),
        notes: page.presenterNotes(), transition: page.transitionProperties(),
        groups: page.groups.length, objects}
}

function inspect(deck) {
    const warnings = []
    const width = deck.width()
    const height = deck.height()
    const slides = deck.slides().map((page, offset) => describePage(page, offset + 1, width, height, warnings))
    return {width, height, theme: deck.documentTheme.name(), layouts: deck.slideLayouts.name(),
        count: slides.length, warnings, slides}
}

function operate(args) {
    const [action, path, extra] = args
    if (action === "publish") {
        const error = Ref()
        const moved = $.NSFileManager.defaultManager.moveItemAtPathToPathError(path, extra, error)
        if (!moved) throw Error(ObjC.unwrap(error[0].localizedDescription))
        return {published: true}
    }
    if (action === "status") {
        return {version: keynote.version(), open: keynote.documents.length, themes: keynote.themes.name()}
    }
    if (action === "front") {
        check(keynote.documents.length > 0, "Keynote 当前没有打开的文稿")
        const active = keynote.documents.byId(keynote.documents[0].id())
        return {name: active.name(), modified: active.modified(), document: inspect(active)}
    }
    check(["inspect", "export", "create", "edit"].includes(action), "未知操作")
    const plan = action === "create" || action === "edit"
        ? JSON.parse(ObjC.unwrap($.NSString.stringWithContentsOfFileEncodingError(extra, $.NSUTF8StringEncoding, null)))
        : null
    const openIds = keynote.documents().map(doc => doc.id())
    let deck
    if (action === "create") {
        const key = plan.theme || "light"
        const theme = Object.prototype.hasOwnProperty.call(themes, key)
            ? keynote.themes.byId(themes[key]) : keynote.themes.byName(key)
        check(theme.exists(), `找不到主题 ${key}`)
        deck = keynote.Document({documentTheme: theme, width: plan.width || 1920, height: plan.height || 1080}).make()
    } else {
        deck = keynote.open(Path(path))
    }
    const identity = deck.id()
    check(!openIds.includes(identity), "意外匹配已打开的文稿，已停止")
    deck = keynote.documents.byId(identity)
    try {
        if (action !== "create") check(deck.file().toString().normalize() === path.normalize(), "未能确认临时副本路径")
        if (action === "inspect") return inspect(deck)
        if (action === "export") {
            const format = extra.endsWith(".pdf") ? "PDF" : "Microsoft PowerPoint"
            const visible = deck.slides().filter(page => !page.skipped()).length
            keynote.export(deck, {to: Path(extra), as: format})
            return {format, count: deck.slides.length, visible}
        }
        plan.slides.forEach((step, offset) => {
            try {
                applyPage(deck, step, action === "create" && offset === 0)
            } catch (error) {
                throw Error(`第 ${offset + 1} 步失败。${error.message}`)
            }
        })
        const count = deck.slides.length
        if (action === "create") deck.save({in: Path(path)})
        else deck.save()
        return {count}
    } finally {
        deck.close({saving: "no"})
    }
}

function run(args) {
    return JSON.stringify(operate(args))
}
