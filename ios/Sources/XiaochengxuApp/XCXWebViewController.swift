import UIKit
import WebKit

/// Full-screen host for the web client. Loads `xcx://app/index.html` through
/// the custom scheme handler and wires the `xcx` RPC bridge. Background is
/// pinned to #FAF5E7 at every layer (view, webView, scrollView) so there is
/// no white/black flash at the safe-area edges while the page loads.
final class XCXWebViewController: UIViewController, WKUIDelegate {
    private var webView: WKWebView!
    // Strongly held so it outlives the configuration closure that wires it
    // up; XCXMessageHandler itself only holds a WEAK back-reference to this
    // controller (see `presenter`) so there is no retain cycle.
    private var messageHandler: XCXMessageHandler!

    private static let backgroundColor = UIColor(red: 0xFA / 255.0, green: 0xF5 / 255.0, blue: 0xE7 / 255.0, alpha: 1)

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Self.backgroundColor

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(XCXSchemeHandler(), forURLScheme: "xcx")
        let messageHandler = XCXMessageHandler(dispatcher: XCXAppEnvironment.shared.dispatcher)
        self.messageHandler = messageHandler
        messageHandler.presenter = self
        config.userContentController.addScriptMessageHandler(messageHandler, contentWorld: .page, name: "xcx")

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.uiDelegate = self
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.isOpaque = true
        webView.backgroundColor = Self.backgroundColor
        webView.scrollView.backgroundColor = Self.backgroundColor
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        self.webView = webView

        view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.topAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
        ])

        if let url = URL(string: "xcx://app/index.html") {
            webView.load(URLRequest(url: url))
        }
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo
    ) async -> Bool {
        await withCheckedContinuation { continuation in
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "继续编辑", style: .cancel) { _ in continuation.resume(returning: false) })
            alert.addAction(UIAlertAction(title: "放弃", style: .destructive) { _ in continuation.resume(returning: true) })
            present(alert, animated: true)
        }
    }

    override var prefersStatusBarHidden: Bool { false }
}
