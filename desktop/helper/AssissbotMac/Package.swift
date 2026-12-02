// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "AssissbotMac",
    platforms: [
        .macOS(.v13)
    ],
    products: [
        .executable(name: "assissbot-mac", targets: ["AssissbotMac"])
    ],
    targets: [
        .executableTarget(
            name: "AssissbotMac",
            path: "Sources"
        )
    ]
)
