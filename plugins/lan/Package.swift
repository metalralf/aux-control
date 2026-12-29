// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "AuxLan",
    platforms: [.iOS(.v16)],
    products: [.library(name: "AuxLan", targets: ["LanPlugin"])],
    dependencies: [
        .package(name: "capacitor-ios", path: "../../ios/App/CapApp-SPM/symlinks/capacitor-ios")
    ],
    targets: [
        .target(
            name: "LanPlugin",
            dependencies: [.product(name: "Capacitor", package: "capacitor-ios")],
            path: "ios/Sources/LanPlugin")
    ]
)
