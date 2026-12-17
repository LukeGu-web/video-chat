// Apple on-device baseline: transcribe every WAV in a folder with SFSpeechRecognizer (zh-CN, on-device only)
// and print a JSON object {clip name: text}. Usage: swift scripts/apple_baseline.swift data/clips
import Foundation
import Speech

let dir = URL(fileURLWithPath: CommandLine.arguments[1])
guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "zh-CN")) else {
    FileHandle.standardError.write("zh-CN recognizer unavailable\n".data(using: .utf8)!); exit(2)
}
if !recognizer.supportsOnDeviceRecognition {
    FileHandle.standardError.write("on-device zh-CN recognition not supported on this Mac\n".data(using: .utf8)!); exit(3)
}
let sem = DispatchSemaphore(value: 0)
var status = SFSpeechRecognizerAuthorizationStatus.notDetermined
SFSpeechRecognizer.requestAuthorization { status = $0; sem.signal() }
sem.wait()
if status != .authorized {
    FileHandle.standardError.write("speech recognition not authorized (\(status.rawValue))\n".data(using: .utf8)!); exit(4)
}
let files = try FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)
    .filter { $0.pathExtension == "wav" }.sorted { $0.lastPathComponent < $1.lastPathComponent }
var out: [String: String] = [:]
for file in files {
    let req = SFSpeechURLRecognitionRequest(url: file)
    req.requiresOnDeviceRecognition = true
    req.shouldReportPartialResults = false
    let done = DispatchSemaphore(value: 0)
    var text = ""
    recognizer.recognitionTask(with: req) { result, error in
        if let result, result.isFinal { text = result.bestTranscription.formattedString; done.signal() }
        else if error != nil { done.signal() }
    }
    while done.wait(timeout: .now() + 0.05) == .timedOut { RunLoop.current.run(until: Date().addingTimeInterval(0.05)) }
    out[file.deletingPathExtension().lastPathComponent] = text
}
let data = try JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted, .sortedKeys])
print(String(data: data, encoding: .utf8)!)
