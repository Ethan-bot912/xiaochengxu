// swift-tools-version: 6.0
import PackageDescription

// This package exists to let `swift test` exercise the core SQLite/business-logic
// layer (ios/Sources/XCXCore) on the host Mac, independent of the iOS app target
// in Xiaochengxu.xcodeproj (which compiles the SAME source files directly via a
// file-system-synchronized group, so there is no duplicated logic -- only dual
// compilation membership). Platforms are macOS-only here; the Xcode project sets
// its own iOS 18.0 deployment target separately.
let package = Package(
    name: "XCXCore",
    platforms: [.macOS(.v14)],
    products: [
        .library(name: "XCXCore", targets: ["XCXCore"]),
    ],
    targets: [
        .target(
            name: "XCXCore",
            dependencies: [],
            linkerSettings: [.linkedLibrary("sqlite3")]
        ),
        .testTarget(
            name: "XCXCoreTests",
            dependencies: ["XCXCore"]
        ),
    ]
)
