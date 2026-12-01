import SwiftUI

/// SwiftUI `@main` entry point. The actual UI is one `UIViewController`
/// (`XCXWebViewController`) hosting a full-screen `WKWebView` -- there is no
/// SwiftUI view tree beyond this wrapper, per the task's "SwiftUI @main App +
/// UIViewControllerRepresentable" option.
@main
struct XCXApp: App {
    var body: some Scene {
        WindowGroup {
            XCXWebViewRepresentable()
                .ignoresSafeArea()
                .background(Color(red: 0xFA / 255.0, green: 0xF5 / 255.0, blue: 0xE7 / 255.0))
        }
    }
}

struct XCXWebViewRepresentable: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> XCXWebViewController {
        XCXWebViewController()
    }

    func updateUIViewController(_ uiViewController: XCXWebViewController, context: Context) {
        // Static host; nothing to update from SwiftUI state.
    }
}
