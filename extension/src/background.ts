import type {
  Destination,
  DestinationsData,
  ExtensionMessage,
  NativeEnvelope,
  NativeRequest,
  SavedData,
} from "./types";

const HOST_NAME = "com.diver.native_host";

chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
  void handleMessage(message).then(sendResponse);
  return true; // tell Chrome to keep the channel open for async response
});

async function handleMessage(message: ExtensionMessage): Promise<NativeEnvelope> {
  if (message.type === "getDestinations") {
    return sendNative<DestinationsData>({ action: "getDestinations" });
  }

  if (message.type === "saveImage") {
    const request = toSaveRequest(message.image, message.destination);
    const response = await sendNative<SavedData>(request);
    if (response.ok) {
      void chrome.storage.local.set({ lastDestination: message.destination });
    }
    // Notification is shown by the Diver native host on the desktop side, so
    // it appears at the bottom-right of the screen (not the browser).
    return response;
  }

  return { ok: false, error: "Unsupported message" };
}

function toSaveRequest(
  image: Extract<ExtensionMessage, { type: "saveImage" }>["image"],
  destination: Destination,
): NativeRequest {
  const request: NativeRequest = {
    action: "saveImage",
    url: image.url,
    filename: image.filename,
    pageUrl: image.pageUrl,
    pageTitle: image.pageTitle,
    libraryId: destination.libraryId,
  };
  if (destination.kind === "folder") request.folderId = destination.folderId;
  if (destination.kind === "board") request.boardId = destination.boardId;
  return request;
}

function sendNative<T>(request: NativeRequest): Promise<NativeEnvelope<T>> {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendNativeMessage(HOST_NAME, request, (response: unknown) => {
        const error = chrome.runtime.lastError?.message;
        if (error) {
          resolve({ ok: false, error });
          return;
        }
        if (!response) {
          resolve({ ok: false, error: "Diverから応答がありません" });
          return;
        }
        resolve(response as NativeEnvelope<T>);
      });
    } catch (error) {
      resolve({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });
}
