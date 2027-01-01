import { createSignal } from "solid-js";
import { render } from "solid-js/web";
import { openDemoProject, choosePortableProject } from "./PortableProject";
import { BrowserProjectStudio } from "./BrowserProjectStudio";

const root = document.getElementById("root");
if (root === null) {
  throw new Error("Teldra Studio root element is missing.");
}

const parameters = new URLSearchParams(location.search);
const embedded = parameters.get("embed") === "weeklane";
const sample = parameters.get("demo") === "sample";
const launchedFromFileAssociation = parameters.get("launch") === "file";
const [launchedFile, setLaunchedFile] = createSignal<FileSystemFileHandle | null>(null);
type LaunchQueueHost = Window & { launchQueue?: { setConsumer: (callback: (params: { files: FileSystemFileHandle[] }) => void) => void } };
(window as LaunchQueueHost).launchQueue?.setConsumer(params => {
  const handle = params.files.find(file => file.name.toLowerCase().endsWith(".teldra"));
  if (handle) setLaunchedFile(handle);
});
const [downloadProgress, setDownloadProgress] = createSignal("");
render(() => embedded ? <BrowserProjectStudio embedded autoOpenDemo fileAccessSupported={false}
  openDemoProject={async signal => (await import("./StudioEmbed")).embeddedProject(signal)} /> : <BrowserProjectStudio chooseProject={choosePortableProject}
  autoOpenDemo={!sample && !launchedFromFileAssociation} downloadProgress={downloadProgress()}
  launchedFile={launchedFile()} onLaunchHandled={() => setLaunchedFile(null)}
  openDemoProject={signal => openDemoProject(`${import.meta.env.BASE_URL}${sample ? "demo.teldra" : "21D.teldra"}`, {
    signal, fileName: sample ? "teldra-demo.teldra" : "21D - Sweet Home 3D.teldra",
    onProgress: (loaded, total) => setDownloadProgress(total > 0 ? `Downloading 21D home: ${Math.min(100,Math.round(loaded/total*100))}%` : `Downloading 21D home: ${(loaded/1048576).toFixed(1)} MB`),
  })} />, root);
