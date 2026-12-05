// The few extension APIs this extension calls, typed here instead of through a types package.
// Chromium and Firefox both expose them on `chrome` and both return promises in MV3.

type Listener = (
  msg: unknown,
  sender: unknown,
  sendResponse: (reply: unknown) => void,
) => boolean | void;

type Ext = {
  runtime: {
    sendMessage: (msg: unknown) => Promise<unknown>;
    onMessage: { addListener: (cb: Listener) => void };
  };
  storage: {
    local: {
      get: (key: string) => Promise<Record<string, unknown>>;
      set: (items: Record<string, unknown>) => Promise<void>;
    };
  };
};

export const ext = (globalThis as unknown as { chrome: Ext }).chrome;
