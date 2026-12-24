import AVFoundation
import Capacitor
import CoreLocation
import UIKit
import VisionKit

final class EhlaqlyBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(EhlaqlyActions())
        bridge?.registerPluginInstance(EhlaqlyLocation())
    }
}

@objc(EhlaqlyActions)
final class EhlaqlyActions: CAPPlugin, CAPBridgedPlugin {
    let identifier = "EhlaqlyActions"
    let jsName = "EhlaqlyActions"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "scanBooking", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shareBooking", returnType: CAPPluginReturnPromise)
    ]

    private var activeScanner: AnyObject?

    @objc func scanBooking(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let presenter = self.trustedPresenter(), self.activeScanner == nil,
                  #available(iOS 16.0, *), DataScannerViewController.isSupported else {
                call.reject("الكاميرا غير متاحة لمسح الكود على الجهاز ده.")
                return
            }
            AVCaptureDevice.requestAccess(for: .video) { allowed in
                DispatchQueue.main.async {
                    guard allowed, DataScannerViewController.isAvailable else {
                        call.reject("اسمح للكاميرا من إعدادات الآيفون عشان تمسح الكود.")
                        return
                    }
                    guard self.activeScanner == nil, presenter.presentedViewController == nil else {
                        call.resolve()
                        return
                    }
                    let scan = BookingScanner { [weak self] value, error in
                        self?.activeScanner = nil
                        if let error { call.reject(error) }
                        else if let value { call.resolve(["value": value]) }
                        else { call.resolve() }
                    }
                    self.activeScanner = scan
                    scan.show(from: presenter)
                }
            }
        }
    }

    @objc func shareBooking(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let presenter = self.trustedPresenter(), presenter.presentedViewController == nil,
                  let value = call.getString("url"), let url = URL(string: value),
                  url.scheme == "https", url.host == "ehlaqly.com",
                  url.user == nil, url.password == nil, url.port == nil,
                  url.path.hasPrefix("/r/"),
                  UUID(uuidString: String(url.path.dropFirst(3))) != nil else {
                call.reject("مقدرناش نشارك التذكرة.")
                return
            }
            let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            sheet.popoverPresentationController?.sourceView = presenter.view
            sheet.popoverPresentationController?.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 1, height: 1)
            sheet.completionWithItemsHandler = { _, _, _, _ in call.resolve() }
            presenter.present(sheet, animated: true)
        }
    }

    private func trustedPresenter() -> UIViewController? {
        guard let url = bridge?.webView?.url, url.scheme == "https", url.host == "ehlaqly.com" else { return nil }
        return bridge?.viewController
    }
}

@available(iOS 16.0, *)
private final class BookingScanner: NSObject, DataScannerViewControllerDelegate {
    private let camera = DataScannerViewController(
        recognizedDataTypes: [.barcode(symbologies: [.qr])],
        qualityLevel: .balanced, recognizesMultipleItems: false,
        isGuidanceEnabled: true, isHighlightingEnabled: true
    )
    private let completion: (String?, String?) -> Void
    private var finishing = false

    init(completion: @escaping (String?, String?) -> Void) { self.completion = completion }

    func show(from presenter: UIViewController) {
        camera.delegate = self
        camera.title = "امسح كود احلقلي"
        camera.navigationItem.rightBarButtonItem = UIBarButtonItem(title: "إلغاء", style: .done, target: self, action: #selector(cancel))
        let navigation = UINavigationController(rootViewController: camera)
        navigation.modalPresentationStyle = .fullScreen
        presenter.present(navigation, animated: true) {
            do { try self.camera.startScanning() }
            catch { self.finish(error: "مقدرناش نشغّل الكاميرا.") }
        }
    }

    func dataScanner(_ dataScanner: DataScannerViewController, didTapOn item: RecognizedItem) {
        if case .barcode(let code) = item, let value = code.payloadStringValue {
            finish(value: value)
        }
    }

    func dataScanner(_ dataScanner: DataScannerViewController, becameUnavailableWithError error: DataScannerViewController.ScanningUnavailable) {
        finish(error: "الكاميرا مش متاحة دلوقتي.")
    }

    @objc private func cancel() { finish() }

    private func finish(value: String? = nil, error: String? = nil) {
        guard !finishing else { return }
        finishing = true
        camera.stopScanning()
        camera.navigationController?.dismiss(animated: true) { self.completion(value, error) }
    }
}

/// The location permission, the location service, one reading and the settings screen (src/lib/location-status.ts).
/// Reading here, not in the web view, avoids its own second permission question on every launch.
@objc(EhlaqlyLocation)
final class EhlaqlyLocation: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate {
    let identifier = "EhlaqlyLocation"
    let jsName = "EhlaqlyLocation"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "request", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "position", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openLocationSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openAppSettings", returnType: CAPPluginReturnPromise)
    ]

    private var manager: CLLocationManager!
    private var asking: [CAPPluginCall] = []
    private var reading: [CAPPluginCall] = []

    override func load() {
        // the manager answers on the thread it was made on
        DispatchQueue.main.async {
            self.manager = CLLocationManager()
            self.manager.delegate = self
            self.manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
        }
    }

    @objc func status(_ call: CAPPluginCall) { DispatchQueue.main.async { self.answer([call]) } }

    @objc func request(_ call: CAPPluginCall) {
        DispatchQueue.global(qos: .userInitiated).async {
            // with the service off, iOS never answers this question
            let services = CLLocationManager.locationServicesEnabled()
            DispatchQueue.main.async {
                guard self.trusted(call) else { return }
                guard services, self.manager.authorizationStatus == .notDetermined else { return self.answer([call]) }
                self.asking.append(call)
                self.manager.requestWhenInUseAuthorization()
            }
        }
    }

    @objc func position(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.trusted(call) else { return }
            self.reading.append(call)
            if self.reading.count == 1 { self.manager.requestLocation() }
        }
    }

    /// Apple allows an app to open only its own settings page.
    @objc func openLocationSettings(_ call: CAPPluginCall) { openAppSettings(call) }

    @objc func openAppSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.trusted(call), let url = URL(string: UIApplication.openSettingsURLString) else { return }
            UIApplication.shared.open(url) { _ in call.resolve() }
        }
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard manager.authorizationStatus != .notDetermined else { return }
        let calls = asking
        asking = []
        answer(calls)
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let place = locations.last else { return }
        let calls = reading
        reading = []
        calls.forEach { $0.resolve(["lat": place.coordinate.latitude, "lng": place.coordinate.longitude, "accuracy": place.horizontalAccuracy]) }
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        let calls = reading
        reading = []
        calls.forEach { $0.reject("no location") }
    }

    private func answer(_ calls: [CAPPluginCall]) {
        guard !calls.isEmpty else { return }
        let permission: String
        switch manager.authorizationStatus {
        case .authorizedAlways, .authorizedWhenInUse: permission = "granted"
        case .notDetermined: permission = "prompt"
        default: permission = "denied"
        }
        // Apple warns against this check on the main thread
        DispatchQueue.global(qos: .userInitiated).async {
            let services = CLLocationManager.locationServicesEnabled()
            calls.forEach { $0.resolve(["permission": permission, "services": services]) }
        }
    }

    private func trusted(_ call: CAPPluginCall) -> Bool {
        if let url = bridge?.webView?.url, url.scheme == "https", url.host == "ehlaqly.com" { return true }
        call.reject("not allowed")
        return false
    }
}
