import Capacitor
import Foundation

/// Raw sockets for the local channel of the air conditioner. iOS cannot join the hotspot of
/// the unit from a sideloaded app, so the user does that in Settings.
@objc(LanPlugin)
public class LanPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LanPlugin"
    public let jsName = "Lan"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "prepare", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "info", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ssid", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "joinAp", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "leaveAp", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "udp", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "tcpOpen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "tcpWrite", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "tcpRead", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "tcpClose", returnType: CAPPluginReturnPromise)
    ]
    private let queue = DispatchQueue(label: "hu.metalralf.lan", attributes: .concurrent)

    @objc func prepare(_ call: CAPPluginCall) { call.resolve() }

    @objc func info(_ call: CAPPluginCall) {
        var out: [String: Any] = ["canJoin": false]
        var list: UnsafeMutablePointer<ifaddrs>?
        if getifaddrs(&list) == 0 {
            var item = list
            while let current = item {
                let entry = current.pointee
                if String(cString: entry.ifa_name) == "en0", let addr = entry.ifa_addr,
                    addr.pointee.sa_family == sa_family_t(AF_INET), let mask = entry.ifa_netmask {
                    out["ip"] = LanPlugin.text(of: addr)
                    let bits = mask.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { $0.pointee.sin_addr.s_addr }
                    out["prefix"] = bits.nonzeroBitCount
                }
                item = entry.ifa_next
            }
            freeifaddrs(list)
        }
        call.resolve(out)
    }

    /// The name of the Wi-Fi needs an entitlement a sideloaded app does not get.
    @objc func ssid(_ call: CAPPluginCall) { call.resolve() }

    @objc func joinAp(_ call: CAPPluginCall) { call.reject("join the hotspot in Settings", "UNSUPPORTED") }

    @objc func leaveAp(_ call: CAPPluginCall) { call.resolve() }

    @objc func udp(_ call: CAPPluginCall) {
        let hosts = call.getArray("hosts", String.self) ?? []
        let port = call.getInt("port") ?? 0
        let timeout = call.getInt("timeoutMs") ?? 2000
        let first = call.getBool("first") ?? false
        let data = Data(base64Encoded: call.getString("data") ?? "") ?? Data()
        queue.async {
            let handle = socket(AF_INET, SOCK_DGRAM, 0)
            guard handle >= 0 else { return call.reject(LanPlugin.reason()) }
            defer { close(handle) }
            var yes: Int32 = 1
            setsockopt(handle, SOL_SOCKET, SO_BROADCAST, &yes, socklen_t(MemoryLayout<Int32>.size))
            var failed = 0
            for host in hosts {
                guard var target = LanPlugin.address(host, port) else { failed += 1; continue }
                let sent = data.withUnsafeBytes { bytes in
                    withUnsafePointer(to: &target) { pointer in
                        pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                            sendto(handle, bytes.baseAddress, data.count, 0, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
                        }
                    }
                }
                if sent < 0 { failed += 1 }
            }
            var replies: [[String: Any]] = []
            let end = Date().addingTimeInterval(Double(timeout) / 1000)
            var buffer = [UInt8](repeating: 0, count: 4096)
            while LanPlugin.wait(handle, Int16(POLLIN), end) {
                var from = sockaddr_in()
                var size = socklen_t(MemoryLayout<sockaddr_in>.size)
                let count = withUnsafeMutablePointer(to: &from) { pointer in
                    pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                        recvfrom(handle, &buffer, buffer.count, 0, $0, &size)
                    }
                }
                if count < 0 { continue }
                let host = withUnsafePointer(to: &from) { pointer in
                    pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) { LanPlugin.text(of: $0) }
                }
                replies.append(["host": host, "data": Data(buffer[0..<count]).base64EncodedString()])
                if first { break }
            }
            call.resolve(["replies": replies, "failed": failed])
        }
    }

    @objc func tcpOpen(_ call: CAPPluginCall) {
        let host = call.getString("host") ?? ""
        let port = call.getInt("port") ?? 0
        let end = Date().addingTimeInterval(Double(call.getInt("timeoutMs") ?? 4000) / 1000)
        queue.async {
            guard var target = LanPlugin.address(host, port) else { return call.reject("bad address") }
            let handle = socket(AF_INET, SOCK_STREAM, 0)
            guard handle >= 0 else { return call.reject(LanPlugin.reason()) }
            var yes: Int32 = 1
            setsockopt(handle, SOL_SOCKET, SO_NOSIGPIPE, &yes, socklen_t(MemoryLayout<Int32>.size))
            _ = fcntl(handle, F_SETFL, fcntl(handle, F_GETFL, 0) | O_NONBLOCK)
            let started = withUnsafePointer(to: &target) { pointer in
                pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                    connect(handle, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
                }
            }
            if started != 0 {
                var failure: Int32 = errno == EINPROGRESS ? 0 : errno
                if failure == 0 {
                    if LanPlugin.wait(handle, Int16(POLLOUT), end) {
                        var size = socklen_t(MemoryLayout<Int32>.size)
                        getsockopt(handle, SOL_SOCKET, SO_ERROR, &failure, &size)
                    } else {
                        failure = ETIMEDOUT
                    }
                }
                if failure != 0 {
                    close(handle)
                    return call.reject(String(cString: strerror(failure)))
                }
            }
            call.resolve(["id": Int(handle)])
        }
    }

    @objc func tcpWrite(_ call: CAPPluginCall) {
        let handle = Int32(call.getInt("id") ?? -1)
        let data = Data(base64Encoded: call.getString("data") ?? "") ?? Data()
        queue.async {
            let sent = data.withUnsafeBytes { send(handle, $0.baseAddress, data.count, 0) }
            if sent == data.count { call.resolve() } else { call.reject(LanPlugin.reason()) }
        }
    }

    @objc func tcpRead(_ call: CAPPluginCall) {
        let handle = Int32(call.getInt("id") ?? -1)
        let end = Date().addingTimeInterval(Double(call.getInt("timeoutMs") ?? 3000) / 1000)
        queue.async {
            guard LanPlugin.wait(handle, Int16(POLLIN), end) else {
                return call.resolve(["data": "", "closed": false])
            }
            var buffer = [UInt8](repeating: 0, count: 4096)
            let count = recv(handle, &buffer, buffer.count, 0)
            if count <= 0 { return call.resolve(["data": "", "closed": true]) }
            call.resolve(["data": Data(buffer[0..<count]).base64EncodedString(), "closed": false])
        }
    }

    @objc func tcpClose(_ call: CAPPluginCall) {
        if let handle = call.getInt("id") { close(Int32(handle)) }
        call.resolve()
    }

    private static func address(_ host: String, _ port: Int) -> sockaddr_in? {
        var out = sockaddr_in()
        out.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        out.sin_family = sa_family_t(AF_INET)
        out.sin_port = in_port_t(truncatingIfNeeded: port).bigEndian
        return inet_pton(AF_INET, host, &out.sin_addr) == 1 ? out : nil
    }

    private static func text(of addr: UnsafePointer<sockaddr>) -> String {
        var name = [CChar](repeating: 0, count: Int(NI_MAXHOST))
        getnameinfo(addr, socklen_t(MemoryLayout<sockaddr_in>.size), &name, socklen_t(name.count), nil, 0, NI_NUMERICHOST)
        return String(cString: name)
    }

    /// Whether the socket became ready before the deadline.
    private static func wait(_ handle: Int32, _ events: Int16, _ end: Date) -> Bool {
        let left = end.timeIntervalSinceNow
        if left <= 0 { return false }
        var item = pollfd(fd: handle, events: events, revents: 0)
        return poll(&item, 1, Int32(left * 1000) + 1) > 0
    }

    private static func reason() -> String { String(cString: strerror(errno)) }
}
