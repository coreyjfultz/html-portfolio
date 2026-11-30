import UIKit
import Capacitor
import CoreLocation
import WebKit

/// Remembers which company's Covenant Systems server the app opens (UserDefaults), and switches.
enum CompanyStore {
    static let urlKey = "company_url"
    static let lastKey = "last_company_url"

    static var url: String? { UserDefaults.standard.string(forKey: urlKey) }
    static var last: String? { UserDefaults.standard.string(forKey: lastKey) }

    /// "https://host[:port]" only. iPhones always need a secure (https) address.
    static func clean(_ raw: String?) -> String? {
        guard let raw = raw?.trimmingCharacters(in: .whitespacesAndNewlines),
              let u = URLComponents(string: raw), u.scheme == "https",
              let host = u.host, !host.isEmpty else { return nil }
        return "https://\(host)" + (u.port.map { ":\($0)" } ?? "")
    }
}

/// Opens the saved company's server as the app's own origin (so only it can use the native
/// features), or the bundled "company address" screen when none is saved yet.
class MainViewController: CAPBridgeViewController {
    override open func instanceDescriptor() -> InstanceDescriptor {
        let descriptor = super.instanceDescriptor()
        if let url = CompanyStore.url {
            descriptor.serverURL = url
        }
        return descriptor
    }

    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(CompanyPlugin())
        bridge?.registerPluginInstance(TrackerPlugin())
    }

    /// Start over with a fresh web view (after choosing or changing the company).
    static func restart() {
        DispatchQueue.main.async {
            for scene in UIApplication.shared.connectedScenes {
                if let delegate = scene.delegate as? SceneDelegate, let window = delegate.window {
                    window.rootViewController = MainViewController()
                    UIView.transition(with: window, duration: 0.25, options: .transitionCrossDissolve, animations: nil)
                }
            }
        }
    }
}

@objc(CompanyPlugin)
public class CompanyPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "CompanyPlugin"
    public let jsName = "Company"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "get", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "allowsInsecure", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "reset", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "reload", returnType: CAPPluginReturnPromise),
    ]

    @objc func get(_ call: CAPPluginCall) {
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
        call.resolve([
            "url": CompanyStore.url as Any,
            "last": CompanyStore.last as Any,
            "platform": "ios",
            "version": version,
        ])
    }

    @objc func allowsInsecure(_ call: CAPPluginCall) {
        call.resolve(["value": false])
    }

    @objc func set(_ call: CAPPluginCall) {
        guard let url = CompanyStore.clean(call.getString("url")) else {
            call.reject("That isn't a valid secure (https://) address.")
            return
        }
        UserDefaults.standard.set(url, forKey: CompanyStore.urlKey)
        UserDefaults.standard.set(url, forKey: CompanyStore.lastKey)
        call.resolve()
        MainViewController.restart()
    }

    /// "Change company": forget the address and show the first screen again.
    @objc func reset(_ call: CAPPluginCall) {
        UserDefaults.standard.removeObject(forKey: CompanyStore.urlKey)
        call.resolve()
        MainViewController.restart()
    }

    @objc func reload(_ call: CAPPluginCall) {
        call.resolve()
        MainViewController.restart()
    }

    /// Buttons on the "can't reach your company" screen, which is shown from inside the app where
    /// the JavaScript bridge isn't available: they open /__covenant/retry or /__covenant/change.
    public override func shouldOverrideLoad(_ navigationAction: WKNavigationAction) -> NSNumber? {
        guard let url = navigationAction.request.url, url.host == "localhost", url.path.hasPrefix("/__covenant/") else { return nil }
        if url.path == "/__covenant/change" { UserDefaults.standard.removeObject(forKey: CompanyStore.urlKey) }
        MainViewController.restart()
        return true
    }
}

// MARK: - Location while on the clock

/// Shares the phone's location with the company server while the person is on the clock (only
/// when the company turned the feature on). Started by the web app at clock-in with a tracking
/// token; posts straight to the server, so it keeps working with the screen off. iPhone shows the
/// location indicator the whole time. Stops when the server says the shift is over, or at clock-out.
final class ClockTracker: NSObject, CLLocationManagerDelegate {
    static let shared = ClockTracker()
    private let manager = CLLocationManager()
    private let defaults = UserDefaults.standard
    private let key = "covenant_tracker"
    private var queue: [[String: Any]] = []
    private var lastSend = Date.distantPast
    private var sending = false
    private var authCallback: ((Bool) -> Void)?
    private(set) var running = false

    private var config: [String: Any]? { defaults.dictionary(forKey: key) }

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
        manager.distanceFilter = 25
        manager.activityType = .otherNavigation
        manager.pausesLocationUpdatesAutomatically = false
    }

    func start(url: String, token: String, every: Int, done: @escaping (String?) -> Void) {
        defaults.set(["url": url, "token": token, "every": max(30, every)], forKey: key)
        authorize { ok in
            guard ok else { self.stop(); done("denied"); return }
            self.manager.allowsBackgroundLocationUpdates = true
            self.manager.showsBackgroundLocationIndicator = true
            self.manager.startUpdatingLocation()
            self.running = true
            done(nil)
        }
    }

    func stop() {
        manager.stopUpdatingLocation()
        manager.allowsBackgroundLocationUpdates = false
        defaults.removeObject(forKey: key)
        queue.removeAll()
        running = false
    }

    var permission: String {
        switch manager.authorizationStatus {
        case .authorizedAlways, .authorizedWhenInUse: return "granted"
        case .notDetermined: return "prompt"
        default: return "denied"
        }
    }

    private func authorize(_ cb: @escaping (Bool) -> Void) {
        switch manager.authorizationStatus {
        case .authorizedAlways, .authorizedWhenInUse: cb(true)
        case .notDetermined:
            authCallback = cb
            manager.requestWhenInUseAuthorization()
        default: cb(false)
        }
    }

    func locationManagerDidChangeAuthorization(_ m: CLLocationManager) {
        guard let cb = authCallback, m.authorizationStatus != .notDetermined else { return }
        authCallback = nil
        cb(m.authorizationStatus == .authorizedAlways || m.authorizationStatus == .authorizedWhenInUse)
    }

    func locationManager(_ m: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard running, let c = config else { return }
        UIDevice.current.isBatteryMonitoringEnabled = true
        let battery = UIDevice.current.batteryLevel
        for l in locations {
            var p: [String: Any] = [
                "lat": l.coordinate.latitude, "lng": l.coordinate.longitude,
                "accuracy": l.horizontalAccuracy, "time": Int(l.timestamp.timeIntervalSince1970 * 1000),
            ]
            if l.speed >= 0 { p["speed"] = l.speed }
            if l.course >= 0 { p["heading"] = l.course }
            if battery >= 0 { p["battery"] = Int(battery * 100) }
            queue.append(p)
        }
        if queue.count > 1000 { queue.removeFirst(queue.count - 1000) }
        let every = (c["every"] as? Int) ?? 60
        if Date().timeIntervalSince(lastSend) >= Double(every) * 0.9 { send() }
    }

    private func send() {
        guard !sending, !queue.isEmpty, let c = config, let s = c["url"] as? String, let url = URL(string: s),
              let token = c["token"] as? String else { return }
        sending = true
        lastSend = Date()
        let batch = Array(queue.prefix(200))
        var req = URLRequest(url: url, timeoutInterval: 20)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.setValue(UIDevice.current.model, forHTTPHeaderField: "X-Device")
        req.httpBody = try? JSONSerialization.data(withJSONObject: ["points": batch])
        var bg = UIBackgroundTaskIdentifier.invalid
        bg = UIApplication.shared.beginBackgroundTask { UIApplication.shared.endBackgroundTask(bg) }
        URLSession.shared.dataTask(with: req) { data, resp, _ in
            DispatchQueue.main.async {
                defer {
                    self.sending = false
                    UIApplication.shared.endBackgroundTask(bg)
                }
                let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
                if code == 200 {
                    self.queue.removeFirst(min(batch.count, self.queue.count))
                    if let d = data, let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any] {
                        if (j["stop"] as? Bool) == true { self.stop(); return }
                        if let e = j["every"] as? Int, e >= 30, var c = self.config { c["every"] = e; self.defaults.set(c, forKey: self.key) }
                    }
                } else if code == 401 || code == 403 || code == 404 {
                    self.stop()
                }
                // Anything else (no signal): keep the points and try again with the next location.
            }
        }.resume()
    }
}

@objc(TrackerPlugin)
public class TrackerPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "TrackerPlugin"
    public let jsName = "Tracker"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
    ]

    @objc func start(_ call: CAPPluginCall) {
        guard let url = call.getString("url"), let token = call.getString("token") else {
            call.reject("Missing tracking address")
            return
        }
        let every = call.getInt("every") ?? 60
        DispatchQueue.main.async {
            ClockTracker.shared.start(url: url, token: token, every: every) { error in
                if let error = error { call.reject("Location permission was not given", error) } else { call.resolve(["running": true]) }
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            ClockTracker.shared.stop()
            call.resolve()
        }
    }

    @objc func status(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(["running": ClockTracker.shared.running, "permission": ClockTracker.shared.permission])
        }
    }
}
