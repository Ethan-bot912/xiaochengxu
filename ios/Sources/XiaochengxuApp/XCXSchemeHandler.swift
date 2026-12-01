import WebKit

/// Serves the bundled web client over the custom `xcx://` scheme, plus one
/// extra route for locally-stored shop photos. Replaces the standalone
/// project's Express static-file + `/blobs/*` routes: there is no HTTP server
/// here, WKURLSchemeHandler intercepts the request in-process instead.
///
/// `xcx://app/<path>` -> file `<path>` inside the `WebDist` bundle resource
/// folder (defaults to `index.html` for `/` or empty path).
/// `xcx://app/blobs/<key>` -> `FileBlobStore` lookup via `XCXAppEnvironment`.
final class XCXSchemeHandler: NSObject, WKURLSchemeHandler {
    private static let mimeTypesByExt: [String: String] = [
        "html": "text/html",
        "js": "application/javascript",
        "mjs": "application/javascript",
        "css": "text/css",
        "json": "application/json",
        "woff2": "font/woff2",
        "woff": "font/woff",
        "webp": "image/webp",
        "png": "image/png",
        "jpg": "image/jpeg",
        "jpeg": "image/jpeg",
        "svg": "image/svg+xml",
        "ico": "image/x-icon",
    ]

    /// Resolved once: the on-disk URL of the bundled `WebDist` resource folder.
    private static let webDistRoot: URL? = Bundle.main.url(forResource: "WebDist", withExtension: nil)

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(URLError(.badURL))
            return
        }
        var path = url.path
        if path.isEmpty { path = "/" }

        if path.hasPrefix("/blobs/") {
            let key = String(path.dropFirst("/blobs/".count))
            guard let (data, contentType) = try? XCXAppEnvironment.shared.blobs.read(key) else {
                urlSchemeTask.didFailWithError(URLError(.fileDoesNotExist))
                return
            }
            respond(urlSchemeTask, url: url, data: data, mimeType: contentType)
            return
        }

        guard let root = Self.webDistRoot else {
            urlSchemeTask.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let relative = (path == "/") ? "index.html" : String(path.dropFirst())
        let fileURL = root.appendingPathComponent(relative)
        guard let data = try? Data(contentsOf: fileURL) else {
            urlSchemeTask.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let ext = fileURL.pathExtension.lowercased()
        let mime = Self.mimeTypesByExt[ext] ?? "application/octet-stream"
        respond(urlSchemeTask, url: url, data: data, mimeType: mime)
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        // Requests are served synchronously above; nothing to cancel.
    }

    private func respond(_ task: WKURLSchemeTask, url: URL, data: Data, mimeType: String) {
        let response = URLResponse(url: url, mimeType: mimeType, expectedContentLength: data.count, textEncodingName: "utf-8")
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }
}
