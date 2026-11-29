// Pixel Maker for Mac: a thin native shell around web/index.html (no Electron, no network, no dependencies).
// The page does all the work. This file adds: the window, a native open panel, a native save panel,
// Open With / drop-on-icon, and a small menu so Cmd-O, Cmd-S, Cmd-V and Cmd-Q behave.
import Cocoa
import WebKit
import UniformTypeIdentifiers

final class App: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate {
    var window: NSWindow!
    var web: WKWebView!
    var loaded = false
    var pending: [URL] = []
    let diagnostics = CommandLine.arguments.contains("--diagnostics")

    func applicationDidFinishLaunching(_ n: Notification) {
        let cfg = WKWebViewConfiguration()
        cfg.userContentController.add(self, name: "pmSave")
        web = WKWebView(frame: .zero, configuration: cfg)
        web.uiDelegate = self
        web.navigationDelegate = self
        web.setValue(false, forKey: "drawsBackground")

        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1060, height: 720),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Pixel Maker"
        window.appearance = NSAppearance(named: .darkAqua)
        window.backgroundColor = NSColor(srgbRed: 10/255, green: 13/255, blue: 12/255, alpha: 1)
        window.titlebarAppearsTransparent = true
        window.minSize = NSSize(width: 420, height: 560)
        window.contentView = web
        window.setFrameAutosaveName("PixelMakerMain")
        if !window.setFrameUsingName("PixelMakerMain") { window.center() }

        buildMenu()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        if let url = Bundle.main.url(forResource: "index", withExtension: "html"),
           FileManager.default.isReadableFile(atPath: url.path) {
            if diagnostics { NSLog("PixelMaker loading bundled HTML; frame=%@", NSStringFromRect(web.frame)) }
            web.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        } else {
            showLoadError()
        }
        if diagnostics {
            DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
                NSLog("PixelMaker view frame=%@ loading=%d hidden=%d visible=%d", NSStringFromRect(self.web.frame), self.web.isLoading, self.web.isHidden, self.window.isVisible)
                if let dir = ProcessInfo.processInfo.environment["PIXEL_MAKER_DIAGNOSTIC_DIR"] {
                    self.web.takeSnapshot(with: nil) { image,error in
                        if let tiff=image?.tiffRepresentation, let rep=NSBitmapImageRep(data:tiff), let data=rep.representation(using:.png,properties:[:]) {
                            try? data.write(to:URL(fileURLWithPath:dir).appendingPathComponent("native-webview.png"))
                        }
                        NSLog("PixelMaker snapshot error=%@",String(describing:error))
                    }
                }
                self.web.evaluateJavaScript("JSON.stringify({ready:document.readyState, width:innerWidth, height:innerHeight, title:document.title, app:typeof window.pmSave, rendered:typeof res!=='undefined' && res ? [res.W,res.H] : null, worker:typeof renderWorker!=='undefined' && !!renderWorker})") { value,error in
                    NSLog("PixelMaker diagnostic=%@ error=%@", String(describing:value), String(describing:error))
                }
            }
        }
    }

    func showLoadError() {
        loaded = false
        let alert = NSAlert()
        alert.messageText = "Pixel Maker could not open the editor"
        alert.informativeText = "Rebuild the app with app/build.sh, then open the complete PixelMaker.app bundle."
        alert.addButton(withTitle: "Quit")
        alert.beginSheetModal(for: window) { _ in NSApp.terminate(nil) }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { true }

    // Open With / drop a photo on the Dock icon
    func application(_ app: NSApplication, open urls: [URL]) {
        if loaded { urls.first.map(openPhoto) } else { pending = urls }
    }
    func webView(_ w: WKWebView, didFail nav: WKNavigation!, withError e: Error) { NSLog("PixelMaker load failed (code %ld)", (e as NSError).code); showLoadError() }
    func webView(_ w: WKWebView, didFailProvisionalNavigation nav: WKNavigation!, withError e: Error) { NSLog("PixelMaker load failed (code %ld)", (e as NSError).code); showLoadError() }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { NSLog("PixelMaker web process ended, reloading"); w.reload() }
    func webView(_ w: WKWebView, didFinish nav: WKNavigation!) {
        if diagnostics { NSLog("PixelMaker navigation finished") }
        loaded = true
        if let u = pending.first { openPhoto(u) }
        pending = []
        if diagnostics, let path=ProcessInfo.processInfo.environment["PIXEL_MAKER_DIAGNOSTIC_IMAGE"] {
            openPhoto(URL(fileURLWithPath:path))
        }
    }

    func openPhoto(_ url: URL) {
        guard let data = try? Data(contentsOf: url) else { return }
        let type = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "image/png"
        web.callAsyncJavaScript("await window.pmOpenB64(b64, mime); return 'loaded';",
            arguments: ["b64": data.base64EncodedString(), "mime": type], in: nil, in: .page) { result in
                if self.diagnostics {
                    switch result {
                    case .success: NSLog("PixelMaker photo bridge completed")
                    case .failure(let error): NSLog("PixelMaker photo bridge failed: %@", error.localizedDescription)
                    }
                }
            }
    }

    @objc func openDialog() {
        let p = NSOpenPanel()
        p.allowedContentTypes = [.image]
        p.allowsMultipleSelection = false
        p.message = "Choose a photo"
        if p.runModal() == .OK, let u = p.url { openPhoto(u) }
    }
    @objc func savePNG() { web.evaluateJavaScript("window.pmSave && window.pmSave()", completionHandler: nil) }

    // <input type=file> inside the page
    func webView(_ w: WKWebView, runOpenPanelWith params: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo,
                 completionHandler: @escaping ([URL]?) -> Void) {
        let p = NSOpenPanel()
        p.allowedContentTypes = [.image]
        p.allowsMultipleSelection = false
        p.begin { completionHandler($0 == .OK ? p.urls : nil) }
    }

    // Native save panel: the page posts {name, data(base64)}
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard let d = m.body as? [String: Any], let name = d["name"] as? String, let b64 = d["data"] as? String,
              let bytes = Data(base64Encoded: b64) else { return }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = name
        panel.canCreateDirectories = true
        if let t = UTType(filenameExtension: (name as NSString).pathExtension) { panel.allowedContentTypes = [t] }
        panel.begin { r in
            guard r == .OK, let url = panel.url else { return }
            do { try bytes.write(to: url) }
            catch { NSAlert(error: error).runModal() }
        }
    }

    func buildMenu() {
        let main = NSMenu()
        func item(_ title: String, _ sel: Selector?, _ key: String = "", target: AnyObject? = nil) -> NSMenuItem {
            let i = NSMenuItem(title: title, action: sel, keyEquivalent: key); i.target = target; return i
        }
        let appM = NSMenu()
        appM.addItem(item("About Pixel Maker", #selector(NSApplication.orderFrontStandardAboutPanel(_:))))
        appM.addItem(.separator())
        appM.addItem(item("Hide Pixel Maker", #selector(NSApplication.hide(_:)), "h"))
        appM.addItem(.separator())
        appM.addItem(item("Quit Pixel Maker", #selector(NSApplication.terminate(_:)), "q"))
        let fileM = NSMenu(title: "File")
        fileM.addItem(item("Open Photo…", #selector(openDialog), "o", target: self))
        fileM.addItem(item("Save PNG…", #selector(savePNG), "s", target: self))
        fileM.addItem(.separator())
        fileM.addItem(item("Close", #selector(NSWindow.performClose(_:)), "w"))
        let editM = NSMenu(title: "Edit")
        editM.addItem(item("Copy", #selector(NSText.copy(_:)), "c"))
        editM.addItem(item("Paste", #selector(NSText.paste(_:)), "v"))
        editM.addItem(item("Select All", #selector(NSText.selectAll(_:)), "a"))
        let winM = NSMenu(title: "Window")
        winM.addItem(item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"))
        for (t, m) in [("Pixel Maker", appM), ("File", fileM), ("Edit", editM), ("Window", winM)] {
            let top = NSMenuItem(); top.submenu = m; m.title = t; main.addItem(top)
        }
        NSApp.mainMenu = main
        NSApp.windowsMenu = winM
    }
}

let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
