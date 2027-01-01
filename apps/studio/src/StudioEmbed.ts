import {openingProposal,validOpening,type Opening} from "./HostedOpening";
import { MemoryBrowserRecoveryStore, openBrowserTeldraProject, type BrowserStudioProject } from "./BrowserTeldraProject";
import { createDownloadProjectHandle } from "./PortableProject";

export function trustedStudio(origin: string, development = false): boolean {
  return origin === "https://weeklane.2activedesign.com" ||
    origin === "https://xtreemze.github.io" ||
    (development && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin));
}

// A capability scoped to one parent-supplied copy. Never attach a picker,
// file association or local recovery slot to this channel.
export async function embeddedProject(signal?: AbortSignal): Promise<BrowserStudioProject> {
  const parent = window.parent;
  const origin = document.referrer && new URL(document.referrer).origin;
  if (parent === window || !trustedStudio(origin, import.meta.env.DEV))
    throw new Error("Open this workspace from Weeklane Studio.");
  const { bytes, port, opening } = await new Promise<{ bytes: Uint8Array; port: MessagePort; opening?: Opening }>((resolve, reject) => {
    const stop = () => {
      window.removeEventListener("message", receive);
      signal?.removeEventListener("abort", cancel);
      clearTimeout(timer);
    };
    const cancel = () => { stop(); reject(new DOMException("Cancelled", "AbortError")); };
    const timer = setTimeout(() => { stop(); reject(new Error("Studio did not send a project.")); }, 60000);
    function receive(event: MessageEvent) {
      if (event.source !== parent || event.origin !== origin || event.data?.type !== "weeklane.open.v1") return;
      const port = event.ports[0], bytes = event.data.bytes;
      if (!port || !(bytes instanceof Uint8Array) || bytes.length > 64 * 1024 * 1024) return;
      stop();
      resolve({ port, bytes, ...(validOpening(event.data.opening) ? {opening:event.data.opening} : {}) });
    }
    signal?.addEventListener("abort", cancel, { once: true });
    window.addEventListener("message", receive);
    parent.postMessage({ type: "teldra.ready.v1" }, origin);
  });
  let savedCopy = false;
  const handle = createDownloadProjectHandle("Weeklane.teldra", bytes, saved => {
    if (saved.byteLength > 64 * 1024 * 1024) throw new Error("Saved project exceeds the 64 MB embed limit.");
    savedCopy=true;
    port.postMessage({ type: "saved", bytes: saved }, [saved.buffer]);
  });
  try {
    const project = await openBrowserTeldraProject(handle, crypto.randomUUID(), new MemoryBrowserRecoveryStore());
    port.onmessage = event => {
      if (event.data === "close?") port.postMessage({ type: "closing", dirty: project.controller.dirty });
    };
    port.postMessage({ type: "opened" });
    const propose=(next:number)=>{
      if(!opening || project.controller.dirty || savedCopy) throw Error("Return your other changes first, then reopen the door.");
      port.postMessage(openingProposal(opening,next));
    };
    return { ...project, ...(opening ? {opening:{source:opening,propose}} : {}), async close() { port.close(); await project.close(); } };
  } catch (error) {
    port.postMessage({ type: "failed" });
    port.close();
    throw error;
  }
}
