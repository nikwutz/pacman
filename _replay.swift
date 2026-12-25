// Temporary tool: draws a recorded canvas drawing (a JSON file made by _shots.js) as a PNG picture.
// It uses the same drawing library as Safari, so the picture looks like the game in a browser.
// Build: swiftc -O _replay.swift -o /tmp/linetag_replay
// Usage: linetag_replay <recording.json> <out.png> [outScale] [cropX cropY cropW cropH]
//   outScale 0.5 gives a picture of half the pixel size. The crop box is in pixels of the main canvas.

import Foundation
import CoreGraphics
import CoreText
import ImageIO

// ---------- Colours ----------

struct RGBA {
    var r: CGFloat
    var g: CGFloat
    var b: CGFloat
    var a: CGFloat
}

let srgb = CGColorSpace(name: CGColorSpace.sRGB)!

func cgColor(_ c: RGBA) -> CGColor {
    return CGColor(colorSpace: srgb, components: [c.r, c.g, c.b, c.a])!
}

func hue(_ p: CGFloat, _ q: CGFloat, _ t0: CGFloat) -> CGFloat {
    var t = t0
    if t < 0 { t += 1 }
    if t > 1 { t -= 1 }
    if t < 1.0 / 6.0 { return p + (q - p) * 6 * t }
    if t < 0.5 { return q }
    if t < 2.0 / 3.0 { return p + (q - p) * (2.0 / 3.0 - t) * 6 }
    return p
}

// Understands #rgb, #rrggbb, #rrggbbaa, rgb(), rgba(), hsl(), hsla() and "transparent"
func parseColor(_ raw: String) -> RGBA? {
    let s = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    if s.isEmpty { return nil }
    if s == "transparent" { return RGBA(r: 0, g: 0, b: 0, a: 0) }
    if s.hasPrefix("#") {
        var hex = String(s.dropFirst())
        if hex.count == 3 || hex.count == 4 {
            hex = hex.map { ch in String(repeating: ch, count: 2) }.joined()
        }
        guard (hex.count == 6 || hex.count == 8), let v = UInt64(hex, radix: 16) else { return nil }
        if hex.count == 6 {
            return RGBA(r: CGFloat((v >> 16) & 255) / 255, g: CGFloat((v >> 8) & 255) / 255, b: CGFloat(v & 255) / 255, a: 1)
        }
        return RGBA(r: CGFloat((v >> 24) & 255) / 255, g: CGFloat((v >> 16) & 255) / 255,
                    b: CGFloat((v >> 8) & 255) / 255, a: CGFloat(v & 255) / 255)
    }
    guard let open = s.firstIndex(of: "("), let close = s.lastIndex(of: ")"), open < close else { return nil }
    let name = String(s[s.startIndex..<open])
    let inner = String(s[s.index(after: open)..<close])
    let parts = inner.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }
    func num(_ i: Int, _ full: CGFloat) -> CGFloat {
        guard i < parts.count else { return 0 }
        let p = parts[i]
        if p.hasSuffix("%") { return CGFloat(Double(p.dropLast()) ?? 0) / 100 * full }
        return CGFloat(Double(p) ?? 0)
    }
    func alpha(_ i: Int) -> CGFloat {
        guard i < parts.count else { return 1 }
        if parts[i].hasSuffix("%") { return min(1, max(0, num(i, 1))) }
        return min(1, max(0, CGFloat(Double(parts[i]) ?? 1)))
    }
    if name == "rgb" || name == "rgba" {
        return RGBA(r: num(0, 255) / 255, g: num(1, 255) / 255, b: num(2, 255) / 255, a: alpha(3))
    }
    if name == "hsl" || name == "hsla" {
        let h = num(0, 360) / 360
        let sat = min(1, max(0, num(1, 1)))
        let light = min(1, max(0, num(2, 1)))
        let q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat
        let p = 2 * light - q
        return RGBA(r: hue(p, q, h + 1.0 / 3.0), g: hue(p, q, h), b: hue(p, q, h - 1.0 / 3.0), a: alpha(3))
    }
    return nil
}

// ---------- Recorded values ----------

struct GradientDef {
    var radial: Bool
    var p: [CGFloat]
    var stops: [(CGFloat, RGBA)]
}

enum Paint {
    case color(RGBA)
    case gradient(GradientDef)
}

struct State {
    var fill: Paint = .color(RGBA(r: 0, g: 0, b: 0, a: 1))
    var stroke: Paint = .color(RGBA(r: 0, g: 0, b: 0, a: 1))
    var lineWidth: CGFloat = 1
    var lineCap: CGLineCap = .butt
    var lineJoin: CGLineJoin = .miter
    var miterLimit: CGFloat = 10
    var dash: [CGFloat] = []
    var dashOffset: CGFloat = 0
    var alpha: CGFloat = 1
    var blend: CGBlendMode = .normal
    var font: String = "10px sans-serif"
    var textAlign: String = "start"
    var textBaseline: String = "alphabetic"
    var shadowColor = RGBA(r: 0, g: 0, b: 0, a: 0)
    var shadowBlur: CGFloat = 0
    var shadowX: CGFloat = 0
    var shadowY: CGFloat = 0
}

final class Surface {
    let id: Int
    let w: Int
    let h: Int
    let main: Bool
    let calls: [[Any]]
    var image: CGImage?
    init(id: Int, w: Int, h: Int, main: Bool, calls: [[Any]]) {
        self.id = id
        self.w = w
        self.h = h
        self.main = main
        self.calls = calls
    }
}

// ---------- The drawing ----------

final class Replayer {
    let ctx: CGContext
    let base: CGAffineTransform
    let imageFor: (Int) -> CGImage?
    var state = State()
    var stack: [State] = []
    var path = CGMutablePath()
    var hasPoint = false
    var unknown = Set<String>()

    init(ctx: CGContext, base: CGAffineTransform, imageFor: @escaping (Int) -> CGImage?) {
        self.ctx = ctx
        self.base = base
        self.imageFor = imageFor
    }

    func n(_ v: Any?) -> CGFloat {
        return (v as? NSNumber).map { CGFloat($0.doubleValue) } ?? 0
    }

    func s(_ v: Any?) -> String {
        return (v as? String) ?? ""
    }

    func flag(_ v: Any?) -> Bool {
        return (v as? NSNumber)?.boolValue ?? false
    }

    func paint(_ v: Any?) -> Paint {
        if let d = v as? [String: Any], let g = d["grad"] as? [String: Any] {
            let radial = (g["type"] as? String) == "radial"
            let p = (g["p"] as? [Any])?.map { n($0) } ?? []
            var stops: [(CGFloat, RGBA)] = []
            for st in (g["stops"] as? [Any]) ?? [] {
                if let pair = st as? [Any], pair.count >= 2 {
                    stops.append((n(pair[0]), parseColor(s(pair[1])) ?? RGBA(r: 0, g: 0, b: 0, a: 1)))
                }
            }
            return .gradient(GradientDef(radial: radial, p: p, stops: stops))
        }
        return .color(parseColor(s(v)) ?? RGBA(r: 0, g: 0, b: 0, a: 1))
    }

    // The shadow offsets and the blur of a canvas are in screen pixels, so undo the zoom of the picture
    func applyShadow() {
        if state.shadowBlur > 0 && state.shadowColor.a > 0 {
            let ctm = ctx.ctm
            let inv = ctm.inverted()
            let dx = state.shadowX
            let dy = state.shadowY
            let ux = inv.a * dx + inv.c * dy
            let uy = inv.b * dx + inv.d * dy
            let zoom = sqrt(abs(ctm.a * ctm.d - ctm.b * ctm.c))
            ctx.setShadow(offset: CGSize(width: ux, height: uy), blur: state.shadowBlur / max(zoom, 0.0001),
                          color: cgColor(state.shadowColor))
        } else {
            ctx.setShadow(offset: .zero, blur: 0, color: nil)
        }
    }

    func drawGradient(_ g: GradientDef) {
        if g.stops.isEmpty { return }
        let colors = g.stops.map { cgColor($0.1) } as CFArray
        let locations = g.stops.map { $0.0 }
        guard let grad = CGGradient(colorsSpace: srgb, colors: colors, locations: locations) else { return }
        let options: CGGradientDrawingOptions = [.drawsBeforeStartLocation, .drawsAfterEndLocation]
        if g.radial {
            guard g.p.count >= 6 else { return }
            ctx.drawRadialGradient(grad, startCenter: CGPoint(x: g.p[0], y: g.p[1]), startRadius: g.p[2],
                                   endCenter: CGPoint(x: g.p[3], y: g.p[4]), endRadius: g.p[5], options: options)
        } else {
            guard g.p.count >= 4 else { return }
            ctx.drawLinearGradient(grad, start: CGPoint(x: g.p[0], y: g.p[1]), end: CGPoint(x: g.p[2], y: g.p[3]),
                                   options: options)
        }
    }

    func fillPath(_ p: CGPath, evenOdd: Bool) {
        if p.isEmpty { return }
        ctx.setBlendMode(state.blend)
        ctx.setAlpha(state.alpha)
        applyShadow()
        switch state.fill {
        case .color(let col):
            ctx.setFillColor(cgColor(col))
            ctx.addPath(p)
            ctx.fillPath(using: evenOdd ? .evenOdd : .winding)
        case .gradient(let g):
            // The shadow belongs to the whole shape, so draw the gradient inside a layer
            ctx.saveGState()
            ctx.beginTransparencyLayer(auxiliaryInfo: nil)
            ctx.addPath(p)
            ctx.clip(using: evenOdd ? .evenOdd : .winding)
            drawGradient(g)
            ctx.endTransparencyLayer()
            ctx.restoreGState()
        }
    }

    func strokePath(_ p: CGPath) {
        if p.isEmpty || state.lineWidth <= 0 { return }
        ctx.setBlendMode(state.blend)
        ctx.setAlpha(state.alpha)
        ctx.setLineWidth(state.lineWidth)
        ctx.setLineCap(state.lineCap)
        ctx.setLineJoin(state.lineJoin)
        ctx.setMiterLimit(state.miterLimit)
        ctx.setLineDash(phase: state.dashOffset, lengths: state.dash)
        applyShadow()
        switch state.stroke {
        case .color(let col):
            ctx.setStrokeColor(cgColor(col))
            ctx.addPath(p)
            ctx.strokePath()
        case .gradient(let g):
            ctx.saveGState()
            ctx.beginTransparencyLayer(auxiliaryInfo: nil)
            ctx.addPath(p)
            ctx.replacePathWithStrokedPath()
            ctx.clip()
            drawGradient(g)
            ctx.endTransparencyLayer()
            ctx.restoreGState()
        }
    }

    func lineTo(_ point: CGPoint) {
        if !hasPoint {
            path.move(to: point)
            hasPoint = true
        } else {
            path.addLine(to: point)
        }
    }

    // An arc or an ellipse as a row of short straight lines
    func addArc(cx: CGFloat, cy: CGFloat, rx: CGFloat, ry: CGFloat, rotation: CGFloat,
                from a0: CGFloat, to a1: CGFloat, ccw: Bool) {
        let twoPi = CGFloat.pi * 2
        var sweep = a1 - a0
        if ccw {
            while sweep > 0 { sweep -= twoPi }
            if sweep <= -twoPi { sweep = -twoPi }
        } else {
            while sweep < 0 { sweep += twoPi }
            if sweep >= twoPi { sweep = twoPi }
        }
        if rx <= 0 || ry <= 0 { return }
        let steps = max(2, Int(ceil(abs(sweep) / (CGFloat.pi / 120))))
        let cosR = cos(rotation)
        let sinR = sin(rotation)
        for i in 0...steps {
            let t = a0 + sweep * CGFloat(i) / CGFloat(steps)
            let ex = rx * cos(t)
            let ey = ry * sin(t)
            lineTo(CGPoint(x: cx + ex * cosR - ey * sinR, y: cy + ex * sinR + ey * cosR))
        }
        if abs(sweep) >= twoPi { path.closeSubpath() }
    }

    func makeFont(_ spec: String) -> CTFont {
        var weight = 400.0
        var size = 10.0
        for part in spec.split(separator: " ") {
            let p = String(part)
            if p.hasSuffix("px"), let v = Double(p.dropLast()) {
                size = v
            } else if let v = Double(p), v >= 100 {
                weight = v
            } else if p == "bold" {
                weight = 700
            }
        }
        let name: String
        if weight >= 700 { name = "HelveticaNeue-Bold" }
        else if weight >= 600 { name = "HelveticaNeue-Medium" }
        else { name = "HelveticaNeue" }
        return CTFontCreateWithName(name as CFString, CGFloat(size), nil)
    }

    func drawText(_ text: String, x: CGFloat, y: CGFloat, stroke: Bool) {
        if text.isEmpty { return }
        let font = makeFont(state.font)
        var attrs: [NSAttributedString.Key: Any] = [NSAttributedString.Key(kCTFontAttributeName as String): font]
        if stroke {
            let col: RGBA
            if case .color(let c) = state.stroke { col = c } else { col = RGBA(r: 0, g: 0, b: 0, a: 1) }
            attrs[NSAttributedString.Key(kCTStrokeColorAttributeName as String)] = cgColor(col)
            attrs[NSAttributedString.Key(kCTStrokeWidthAttributeName as String)] = NSNumber(value: Double(state.lineWidth))
        } else {
            let col: RGBA
            if case .color(let c) = state.fill { col = c } else { col = RGBA(r: 0, g: 0, b: 0, a: 1) }
            attrs[NSAttributedString.Key(kCTForegroundColorAttributeName as String)] = cgColor(col)
        }
        let line = CTLineCreateWithAttributedString(NSAttributedString(string: text, attributes: attrs))
        var ascent: CGFloat = 0
        var descent: CGFloat = 0
        var leading: CGFloat = 0
        let width = CGFloat(CTLineGetTypographicBounds(line, &ascent, &descent, &leading))
        var ox = x
        switch state.textAlign {
        case "center": ox -= width / 2
        case "right", "end": ox -= width
        default: break
        }
        var oy = y
        switch state.textBaseline {
        case "middle": oy += (ascent - descent) / 2
        case "top": oy += ascent
        case "hanging": oy += ascent * 0.8
        case "bottom": oy -= descent
        default: break
        }
        ctx.setBlendMode(state.blend)
        ctx.setAlpha(state.alpha)
        applyShadow()
        ctx.saveGState()
        ctx.textMatrix = .identity
        ctx.translateBy(x: ox, y: oy)
        ctx.scaleBy(x: 1, y: -1) // Text is drawn the right way up in a picture that grows downwards
        ctx.textPosition = .zero
        CTLineDraw(line, ctx)
        ctx.restoreGState()
    }

    func drawImage(_ ref: Any?, _ call: [Any]) {
        guard let d = ref as? [String: Any], let idNum = d["surf"] as? NSNumber else { return }
        guard let image = imageFor(idNum.intValue) else { return }
        let dx = n(call.count > 2 ? call[2] : nil)
        let dy = n(call.count > 3 ? call[3] : nil)
        let dw = call.count > 4 ? n(call[4]) : CGFloat(image.width)
        let dh = call.count > 5 ? n(call[5]) : CGFloat(image.height)
        if dw <= 0 || dh <= 0 { return }
        ctx.setBlendMode(state.blend)
        ctx.setAlpha(state.alpha)
        ctx.saveGState()
        ctx.translateBy(x: dx, y: dy + dh)
        ctx.scaleBy(x: 1, y: -1)
        ctx.interpolationQuality = .high
        ctx.draw(image, in: CGRect(x: 0, y: 0, width: dw, height: dh))
        ctx.restoreGState()
    }

    func run(_ calls: [[Any]]) {
        for call in calls {
            guard let name = call.first as? String else { continue }
            let a: Any? = call.count > 1 ? call[1] : nil
            let b: Any? = call.count > 2 ? call[2] : nil
            let c: Any? = call.count > 3 ? call[3] : nil
            let d: Any? = call.count > 4 ? call[4] : nil
            let e: Any? = call.count > 5 ? call[5] : nil
            let f: Any? = call.count > 6 ? call[6] : nil
            let g: Any? = call.count > 7 ? call[7] : nil
            let h: Any? = call.count > 8 ? call[8] : nil
            switch name {
            // State
            case "save":
                ctx.saveGState()
                stack.append(state)
            case "restore":
                if let last = stack.popLast() { state = last }
                ctx.restoreGState()
            case "setTransform":
                ctx.concatenate(ctx.ctm.inverted())
                ctx.concatenate(base)
                ctx.concatenate(CGAffineTransform(a: n(a), b: n(b), c: n(c), d: n(d), tx: n(e), ty: n(f)))
            case "resetTransform":
                ctx.concatenate(ctx.ctm.inverted())
                ctx.concatenate(base)
            case "translate": ctx.translateBy(x: n(a), y: n(b))
            case "scale": ctx.scaleBy(x: n(a), y: n(b))
            case "rotate": ctx.rotate(by: n(a))
            // Paint and lines
            case "fillStyle": state.fill = paint(a)
            case "strokeStyle": state.stroke = paint(a)
            case "lineWidth": state.lineWidth = n(a)
            case "lineCap": state.lineCap = ["round": CGLineCap.round, "square": CGLineCap.square][s(a)] ?? .butt
            case "lineJoin": state.lineJoin = ["round": CGLineJoin.round, "bevel": CGLineJoin.bevel][s(a)] ?? .miter
            case "miterLimit": state.miterLimit = n(a)
            case "setLineDash": state.dash = (a as? [Any])?.map { n($0) } ?? []
            case "lineDashOffset": state.dashOffset = n(a)
            case "globalAlpha": state.alpha = min(1, max(0, n(a)))
            case "globalCompositeOperation":
                state.blend = ["lighter": CGBlendMode.plusLighter, "screen": CGBlendMode.screen,
                               "multiply": CGBlendMode.multiply][s(a)] ?? .normal
            case "font": state.font = s(a)
            case "textAlign": state.textAlign = s(a)
            case "textBaseline": state.textBaseline = s(a)
            case "shadowColor": state.shadowColor = parseColor(s(a)) ?? RGBA(r: 0, g: 0, b: 0, a: 0)
            case "shadowBlur": state.shadowBlur = n(a)
            case "shadowOffsetX": state.shadowX = n(a)
            case "shadowOffsetY": state.shadowY = n(a)
            // Paths
            case "beginPath":
                path = CGMutablePath()
                hasPoint = false
            case "closePath": path.closeSubpath()
            case "moveTo":
                path.move(to: CGPoint(x: n(a), y: n(b)))
                hasPoint = true
            case "lineTo": lineTo(CGPoint(x: n(a), y: n(b)))
            case "quadraticCurveTo":
                path.addQuadCurve(to: CGPoint(x: n(c), y: n(d)), control: CGPoint(x: n(a), y: n(b)))
            case "bezierCurveTo":
                path.addCurve(to: CGPoint(x: n(e), y: n(f)), control1: CGPoint(x: n(a), y: n(b)),
                              control2: CGPoint(x: n(c), y: n(d)))
            case "arc":
                addArc(cx: n(a), cy: n(b), rx: n(c), ry: n(c), rotation: 0, from: n(d), to: n(e), ccw: flag(f))
            case "ellipse":
                addArc(cx: n(a), cy: n(b), rx: n(c), ry: n(d), rotation: n(e), from: n(f), to: n(g), ccw: flag(h))
            case "rect": path.addRect(CGRect(x: n(a), y: n(b), width: n(c), height: n(d)))
            case "fill": fillPath(path, evenOdd: s(a) == "evenodd")
            case "stroke": strokePath(path)
            case "clip":
                ctx.addPath(path)
                ctx.clip(using: s(a) == "evenodd" ? .evenOdd : .winding)
            case "fillRect":
                fillPath(CGMutablePath(rect: CGRect(x: n(a), y: n(b), width: n(c), height: n(d)), transform: nil), evenOdd: false)
            case "strokeRect":
                strokePath(CGMutablePath(rect: CGRect(x: n(a), y: n(b), width: n(c), height: n(d)), transform: nil))
            case "clearRect":
                ctx.clear(CGRect(x: n(a), y: n(b), width: n(c), height: n(d)))
            // Text
            case "fillText": drawText(s(a), x: n(b), y: n(c), stroke: false)
            case "strokeText": drawText(s(a), x: n(b), y: n(c), stroke: true)
            // Pictures
            case "drawImage": drawImage(a, call)
            default:
                unknown.insert(name)
            }
        }
    }
}

// ---------- Start ----------

let args = CommandLine.arguments
if args.count < 3 {
    print("usage: linetag_replay <recording.json> <out.png> [outScale] [cropX cropY cropW cropH]")
    exit(2)
}
let inPath = args[1]
let outPath = args[2]
let outScale = args.count > 3 ? (Double(args[3]) ?? 1) : 1
var crop: CGRect?
if args.count >= 8 {
    crop = CGRect(x: Double(args[4]) ?? 0, y: Double(args[5]) ?? 0,
                  width: Double(args[6]) ?? 0, height: Double(args[7]) ?? 0)
}

func fail(_ message: String) -> Never {
    FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
    exit(1)
}

guard let data = FileManager.default.contents(atPath: inPath),
      let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
      let list = root["surfaces"] as? [Any] else {
    fail("cannot read the recording " + inPath)
}

var surfaces: [Int: Surface] = [:]
var mainSurface: Surface?
for item in list {
    guard let d = item as? [String: Any] else { continue }
    let id = (d["id"] as? NSNumber)?.intValue ?? 0
    let surface = Surface(id: id,
                          w: (d["w"] as? NSNumber)?.intValue ?? 300,
                          h: (d["h"] as? NSNumber)?.intValue ?? 150,
                          main: (d["main"] as? NSNumber)?.boolValue ?? false,
                          calls: d["calls"] as? [[Any]] ?? [])
    surfaces[id] = surface
    if surface.main { mainSurface = surface }
}

func makeContext(_ w: Int, _ h: Int) -> CGContext? {
    return CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: srgb,
                     bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue).rawValue)
}

var reported = Set<String>()

func renderSurface(_ id: Int) -> CGImage? {
    guard let surface = surfaces[id] else { return nil }
    if let image = surface.image { return image }
    guard let ctx = makeContext(max(1, surface.w), max(1, surface.h)) else { return nil }
    // The origin is at the top left corner and y grows downwards, like on a canvas
    let base = CGAffineTransform(translationX: 0, y: CGFloat(surface.h)).scaledBy(x: 1, y: -1)
    ctx.concatenate(base)
    let replayer = Replayer(ctx: ctx, base: base, imageFor: renderSurface)
    replayer.run(surface.calls)
    let image = ctx.makeImage()
    surface.image = image
    let missing = replayer.unknown.subtracting(reported).sorted()
    if !missing.isEmpty {
        reported.formUnion(missing)
        FileHandle.standardError.write(("calls that are not drawn: " + missing.joined(separator: ", ") + "\n").data(using: .utf8)!)
    }
    return image
}

guard let main = mainSurface else { fail("the recording has no main canvas") }
guard let full = renderSurface(main.id) else { fail("cannot draw the main canvas") }
let box = crop ?? CGRect(x: 0, y: 0, width: CGFloat(main.w), height: CGFloat(main.h))
guard let cut = full.cropping(to: box) else { fail("the crop box is outside the picture") }
let outW = max(1, Int((box.width * CGFloat(outScale)).rounded()))
let outH = max(1, Int((box.height * CGFloat(outScale)).rounded()))
guard let out = makeContext(outW, outH) else { fail("cannot make the picture") }
out.interpolationQuality = .high
out.draw(cut, in: CGRect(x: 0, y: 0, width: outW, height: outH))
guard let result = out.makeImage() else { fail("cannot make the picture") }
guard let dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: outPath) as CFURL, "public.png" as CFString, 1, nil) else {
    fail("cannot write " + outPath)
}
CGImageDestinationAddImage(dest, result, nil)
if !CGImageDestinationFinalize(dest) { fail("cannot write " + outPath) }
print("wrote \(outPath) \(outW)x\(outH) from \(main.w)x\(main.h) with \(main.calls.count) calls")
