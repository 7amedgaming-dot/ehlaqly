import AVFoundation
import Capacitor
import UIKit
import VisionKit

final class EhlaqlyBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(EhlaqlyActions())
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
