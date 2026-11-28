import UIKit
import Capacitor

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
}
