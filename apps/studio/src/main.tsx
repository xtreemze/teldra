import { createSignal } from "solid-js";
import { render } from "solid-js/web";
import { openDemoProject, choosePortableProject } from "./PortableProject";
import { BrowserProjectStudio } from "./BrowserProjectStudio";

const root = document.getElementById("root");
if (root === null) {
  throw new Error("Teldra Studio root element is missing.");
}

const parameters = new URLSearchParams(location.search);
const autoOpenFullDemo = parameters.get("demo") === "21d";
const launchedFromFileAssociation = parameters.get("launch") === "file";
const [launchedFile, setLaunchedFile] = createSignal<FileSystemFileHandle | null>(null);
type LaunchQueueHost = Window & { launchQueue?: { setConsumer: (callback: (params: { files: FileSystemFileHandle[] }) => void) => void } };
(window as LaunchQueueHost).launchQueue?.setConsumer(params => {
  const handle = params.files.find(file => file.name.toLowerCase().endsWith(".teldra"));
  if (handle) setLaunchedFile(handle);
});
const [downloadProgress, setDownloadProgress] = createSignal("");
const openFullDemoProject = async (signal: AbortSignal) => {
  const clearProgress = () => setDownloadProgress("");
  signal.addEventListener("abort", clearProgress, { once: true });
  try {
    return await openDemoProject(`${import.meta.env.BASE_URL}21D.teldra`, {
      signal,
      fileName: "21D - Sweet Home 3D.teldra",
      onProgress: (loaded, total) => {
        if (signal.aborted) return;
        setDownloadProgress(total > 0
          ? `Downloading 21D home: ${Math.min(100, Math.round(loaded / total * 100))}%`
          : `Downloading 21D home: ${(loaded / 1048576).toFixed(1)} MB`);
      },
    });
  } finally {
    signal.removeEventListener("abort", clearProgress);
    if (!signal.aborted) clearProgress();
  }
};
render(() => <BrowserProjectStudio
  chooseProject={choosePortableProject}
  autoOpenFullDemo={autoOpenFullDemo && !launchedFromFileAssociation}
  downloadProgress={downloadProgress()}
  launchedFile={launchedFile()} onLaunchHandled={() => setLaunchedFile(null)}
  openDemoProject={signal => openDemoProject(`${import.meta.env.BASE_URL}demo.teldra`, { signal })}
  openFullDemoProject={openFullDemoProject} />, root);
