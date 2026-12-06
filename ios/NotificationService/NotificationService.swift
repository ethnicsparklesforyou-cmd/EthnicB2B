import UserNotifications

/// Adds the picture to push notifications on iOS (Android shows it by itself).
///
/// The backend sends `mutable-content: 1` and FCM puts the image URL in
/// `userInfo["fcm_options"]["image"]`. iOS gives this extension ~30 s to download it and attach it;
/// if anything fails the notification is still shown, just without the picture.
final class NotificationService: UNNotificationServiceExtension {
  private let lock = NSLock()
  private var contentHandler: ((UNNotificationContent) -> Void)?
  private var bestAttempt: UNMutableNotificationContent?
  private var downloadTask: URLSessionDownloadTask?

  private static let maxImageBytes = 10 * 1024 * 1024 // iOS limit for image attachments

  override func didReceive(
    _ request: UNNotificationRequest,
    withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
  ) {
    guard let content = request.content.mutableCopy() as? UNMutableNotificationContent else {
      contentHandler(request.content)
      return
    }
    lock.lock()
    self.contentHandler = contentHandler
    self.bestAttempt = content
    lock.unlock()

    guard let url = Self.imageURL(in: content.userInfo) else {
      finish()
      return
    }

    let task = URLSession.shared.downloadTask(with: url) { [weak self] location, response, error in
      guard let self = self else { return }
      if error == nil, let location = location,
         let attachment = Self.attachment(from: location, url: url, response: response) {
        self.lock.lock()
        self.bestAttempt?.attachments = [attachment]
        self.lock.unlock()
      }
      self.finish()
    }
    lock.lock()
    downloadTask = task
    lock.unlock()
    task.resume()
  }

  /// Time is up: show the notification as it is (without the picture).
  override func serviceExtensionTimeWillExpire() {
    lock.lock()
    let task = downloadTask
    lock.unlock()
    task?.cancel()
    finish()
  }

  /// Delivers the notification exactly once, whichever of download / timeout comes first.
  private func finish() {
    lock.lock()
    let handler = contentHandler
    let content = bestAttempt
    contentHandler = nil
    lock.unlock()
    if let handler = handler, let content = content {
      handler(content)
    }
  }

  private static func imageURL(in userInfo: [AnyHashable: Any]) -> URL? {
    let fcmOptions = userInfo["fcm_options"] as? [String: Any]
    let raw = (fcmOptions?["image"] as? String) ?? (userInfo["imageUrl"] as? String)
    guard let value = raw?.trimmingCharacters(in: .whitespacesAndNewlines),
          let url = URL(string: value),
          url.scheme?.lowercased() == "https" else { return nil }
    return url
  }

  /// Moves the download to a file with the right extension (iOS uses it to detect the type).
  private static func attachment(from location: URL, url: URL, response: URLResponse?) -> UNNotificationAttachment? {
    if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) { return nil }
    let size = (try? FileManager.default.attributesOfItem(atPath: location.path)[.size] as? NSNumber)??.intValue ?? 0
    guard size > 0, size <= maxImageBytes else { return nil }

    let ext: String
    switch response?.mimeType?.lowercased() {
    case "image/png": ext = "png"
    case "image/gif": ext = "gif"
    case "image/jpeg", "image/jpg": ext = "jpg"
    default:
      let fromURL = url.pathExtension.lowercased()
      ext = ["png", "gif", "jpg", "jpeg"].contains(fromURL) ? fromURL : "jpg"
    }

    let file = FileManager.default.temporaryDirectory
      .appendingPathComponent(UUID().uuidString)
      .appendingPathExtension(ext)
    do {
      try FileManager.default.moveItem(at: location, to: file)
      return try UNNotificationAttachment(identifier: "image", url: file, options: nil)
    } catch {
      try? FileManager.default.removeItem(at: file)
      return nil
    }
  }
}
