import { createEffect, createSignal, onCleanup, onMount, Show } from "solid-js";
import {
  openBrowserTeldraProjectWithPicker,
  supportsBrowserTeldraFileAccess,
  type BrowserStudioProject,
} from "./BrowserTeldraProject";
import { ImportDiagnostics } from "./ImportDiagnostics";
import { ProjectDeviceEditor } from "./ProjectDeviceEditor";
import { openLaunchedProject } from "./PortableProject";
import { createLatestOpen } from "./LatestOpen";
import { PwaControls } from "./PwaControls";
import { StudioIcon } from "./StudioIcon";
import { StudioSelectionWorkspace } from "./StudioSelectionWorkspace";
import { StudioSiteDialog } from "./StudioSiteDialog";
import { registerBimWebMcpReadTools } from "./bim-webmcp";
import type { TwinViewportHandle } from "./TwinViewport";
import "./BrowserProjectStudio.css";

export interface BrowserProjectStudioProps {
  readonly autoOpenFullDemo?: boolean;
  readonly downloadProgress?: string;
  /** Two-phase picker: resolves once the user has chosen (rejects on cancel); the returned opener loads it. */
  readonly chooseProject?: () => Promise<() => Promise<BrowserStudioProject>>;
  readonly openProject?: () => Promise<BrowserStudioProject>;
  readonly openDemoProject?: (signal: AbortSignal) => Promise<BrowserStudioProject>;
  readonly openFullDemoProject?: (signal: AbortSignal) => Promise<BrowserStudioProject>;
  readonly fileAccessSupported?: boolean;
  readonly launchedFile?: FileSystemFileHandle | null;
  readonly onLaunchHandled?: () => void;
  readonly onViewportReady?: (handle: TwinViewportHandle) => void;
}

/** Publishes the project strip's bottom edge so the viewport's view controls start below it (never underneath its notices). */
function reserveStripSpace(strip: HTMLElement): void {
  const workspace = strip.parentElement;
  if (!workspace || typeof ResizeObserver === "undefined") return;
  const publish = () => {
    const bottom = strip.offsetParent && getComputedStyle(strip).display !== "none" ? strip.offsetTop + strip.offsetHeight : 0;
    workspace.style.setProperty("--studio-file-strip-bottom", `${bottom}px`);
  };
  const observer = new ResizeObserver(publish);
  observer.observe(strip); observer.observe(workspace);
  publish();
  onCleanup(() => { observer.disconnect(); workspace.style.removeProperty("--studio-file-strip-bottom"); });
}

export function BrowserProjectStudio(props: BrowserProjectStudioProps) {
  const [project, setProject] = createSignal<BrowserStudioProject | null>(null);
  const [opening, setOpening] = createSignal(false);
  const [error, setError] = createSignal("");
  const [siteOpen, setSiteOpen] = createSignal(false);
  const [siteVersion, setSiteVersion] = createSignal(0);
  const [agentReadEnabled, setAgentReadEnabled] = createSignal(false);
  const [agentReadError, setAgentReadError] = createSignal("");
  const supportsWebMcp = () => "modelContext" in document;

  createEffect(() => {
    const current = project();
    const enabled = agentReadEnabled();
    if (!current || !enabled) return;
    let cancelled = false;
    let unregister: (() => void) | undefined;
    setAgentReadError("");
    void registerBimWebMcpReadTools(document as unknown as Parameters<typeof registerBimWebMcpReadTools>[0], current.controller)
      .then(dispose => {
        if (cancelled) dispose();
        else unregister = dispose;
      })
      .catch(cause => {
        if (!cancelled) {
          setAgentReadError(cause instanceof Error ? cause.message : String(cause));
          setAgentReadEnabled(false);
        }
      });
    onCleanup(() => {
      cancelled = true;
      unregister?.();
    });
  });

  const supported = () =>
    props.fileAccessSupported ??
    (props.openProject !== undefined || props.chooseProject !== undefined || supportsBrowserTeldraFileAccess());

  // Every open (auto demo, picker, launched file) is a request in one latest-wins gate: a newer request aborts the
  // older one, and an older one that still completes is closed and discarded rather than replacing the user's choice.
  const latestOpen = createLatestOpen<BrowserStudioProject>(stale => stale.close(), setOpening);

  const open = async (kind: "local" | "sample" | "full" = "local", launchedFile?: FileSystemFileHandle) => {
    const demoOpener = kind === "full" ? props.openFullDemoProject : kind === "sample" ? props.openDemoProject : undefined;
    setError("");
    try {
      const finish = (next: BrowserStudioProject) => {
        next.controller.selectCanonicalId(next.controller.twin.devices[0]?.id ?? null);
        return next;
      };
      // Choosing a file (picker) happens outside the gate, so cancelling it never disturbs an in-flight open.
      const outcome = launchedFile === undefined && !demoOpener && props.chooseProject !== undefined
        ? await latestOpen.startAfterChoice(props.chooseProject, async opener => finish(await opener()))
        : await latestOpen.start(async signal => finish(
          launchedFile !== undefined
          ? await openLaunchedProject(launchedFile)
          : demoOpener !== undefined
          ? await demoOpener(signal)
          : props.openProject === undefined
          ? await openBrowserTeldraProjectWithPicker(
              `studio:${crypto.randomUUID()}`,
            )
          : await props.openProject()));
      if (outcome.status === "superseded") return;
      const next = outcome.value;
      const current = project();
      if (current?.controller.dirty && !window.confirm("This project has unsaved changes. Open another project and discard them?")) {
        await next.close();
        return;
      }
      setProject(next);
      if (current !== null) await current.close();
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === "AbortError")) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    }
  };

  const exportRebakedCopy = async (): Promise<void> => {
    const current = project();
    if (!current?.rebakeSavedSceneCopy) throw new Error("This scene cannot be regenerated in the browser.");
    if (current.controller.dirty) throw new Error("Save project changes before exporting a rebaked copy.");
    const bytes = await current.rebakeSavedSceneCopy();
    // Download is a separate artifact; the opened project's lock, scene and
    // history remain unchanged. No source file is overwritten.
    const buffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(buffer).set(bytes);
    const url = URL.createObjectURL(new Blob([buffer], {type:"application/octet-stream"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = (current.fileName.replace(/\.teldra$/i,"") || "teldra") + "-rebaked.teldra";
    document.body.append(link);
    try { link.click(); }
    finally {
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    }
  };

  createEffect(() => {
    const launchedFile = props.launchedFile;
    if (launchedFile !== undefined && launchedFile !== null) {
      props.onLaunchHandled?.();
      void open("local", launchedFile);
    }
  });

  const protectUnsavedChanges = (event: BeforeUnloadEvent) => {
    if (project()?.controller.dirty) {
      event.preventDefault();
      event.returnValue = "";
    }
  };
  onMount(() => {
    window.addEventListener("beforeunload", protectUnsavedChanges);
    if (props.autoOpenFullDemo && props.openFullDemoProject && !props.launchedFile) void open("full");
  });
  onCleanup(() => {
    window.removeEventListener("beforeunload", protectUnsavedChanges);
    latestOpen.cancelAll();
    const current = project();
    if (current !== null) {
      void current.close();
    }
  });

  return (
    <main class="teldra-browser-studio">
      <header class="teldra-browser-studio__masthead" classList={{"teldra-browser-studio__masthead--loaded": project() !== null}}>
        <div class="teldra-browser-studio__identity">
          <p class="teldra-browser-studio__eyebrow">Teldra <span>Studio</span></p>
          <h1 title={project()?.fileName ?? "Studio"}>
            <span class="teldra-browser-studio__desktop-title">{project() === null ? "Your space, in context." : "Project workspace"}</span>
            <span class="teldra-browser-studio__mobile-title">{project()?.fileName ?? "Studio"}</span>
          </h1>
          <p>Explore your building and manage its connected devices in one place.</p>
        </div>
        <div class="teldra-browser-studio__masthead-actions">
        <PwaControls hasUnsavedChanges={() => project()?.controller.dirty ?? false} />
        <Show when={project()?.importDiagnostics} keyed>
          {(events) => <ImportDiagnostics events={events} />}
        </Show>
        <Show when={project() !== null}>
          <button type="button" class="teldra-browser-studio__site" aria-haspopup="dialog" aria-label="Site" title="Place the building on the map"
            onClick={() => setSiteOpen(true)}>
            <StudioIcon name="site" /><span>Site</span>
          </button>
        </Show>
        <button class="teldra-browser-studio__open"
          classList={{"teldra-browser-studio__open--project": project() !== null}}
          type="button"
          onClick={() => void open()}
          disabled={!supported()}
          aria-label={project() === null ? "Open .teldra" : "Open another"}
          title={project() === null ? "Open a project" : "Open another project"}
        >
          <StudioIcon name="open" class="teldra-browser-studio__open-icon" />
          <span class="teldra-browser-studio__open-label">{opening() ? "Opening…" : project() === null ? "Open .teldra" : "Open another"}</span>
        </button>
        </div>
      </header>

      <Show when={opening()}><div class="teldra-browser-studio__loading" role="status" aria-live="polite"><strong>Opening 3D workspace</strong><span>{props.downloadProgress || "Verifying project and preparing scene..."}</span></div></Show>
      <Show
        when={supported() || props.openDemoProject !== undefined || props.openFullDemoProject !== undefined || project() !== null}
        fallback={
          <section class="teldra-browser-studio__notice" role="status">
            <h2>Direct local editing unavailable</h2>
            <p>
              This browser does not expose the File System Access API. No project
              data has been changed. Use a supported Chromium-based browser for
              direct local save.
            </p>
          </section>
        }
      >
        {/* keyed: opening another project must dispose the previous workspace, viewport and 3D scene, not reuse them. */}
        <Show
          when={project()}
          keyed
          fallback={
            <section class="teldra-browser-studio__empty">
              <p class="teldra-browser-studio__eyebrow">GET STARTED</p>
              <h2>Open a project</h2>
              <p>Choose a local <code>.teldra</code> file to explore its 3D scene and edit devices. Changes are saved back to your project.</p>
              <Show when={props.openDemoProject}>
                <button type="button" class="teldra-browser-studio__secondary" onClick={() => void open("sample")} disabled={opening()}>Try demo</button>
              </Show>
              <Show when={props.openFullDemoProject}>
                <button type="button" class="teldra-browser-studio__secondary" onClick={() => void open("full")} disabled={opening()}>Open full 21D demo</button>
              </Show>
              <Show when={props.openFullDemoProject}>
                <p class="teldra-browser-studio__hint">Try the small sample first for a quick look. The full demo includes the entire apartment and its materials.</p>
              </Show>
              <Show when={!supported()}><p class="teldra-browser-studio__hint">Opening local files is unavailable in this browser.</p></Show>
              <p class="teldra-browser-studio__hint">Once open, drag to orbit, scroll to zoom, and select a device to inspect it.</p>
            </section>
          }
        >
          {(openProject) => {
            const ready = () => openProject;
            const firstDevice = () => ready().controller.twin.devices[0];
            return (
              <section class="teldra-browser-studio__workspace">
                <Show when={ready().controller} keyed>
                  {(controller) => (
                    <StudioSiteDialog
                      controller={controller}
                      open={siteOpen()}
                      onClose={() => { setSiteOpen(false); setSiteVersion((n) => n + 1); }}
                      {...(ready().readSiteFootprint ? { readFootprint: () => ready().readSiteFootprint!() } : {})}
                    />
                  )}
                </Show>
                <div class="teldra-browser-studio__file" ref={reserveStripSpace}>
                  <span>Project</span>
                  <strong data-testid="browser-project-file">{ready().fileName}</strong>
                  <Show when={ready().saveMode === "download"}><span class="teldra-browser-studio__save-mode">Save downloads a copy</span></Show>
                  <label class="teldra-browser-studio__agent-read">
                    <input type="checkbox" checked={agentReadEnabled()}
                      disabled={!supportsWebMcp()}
                      onChange={event => setAgentReadEnabled(event.currentTarget.checked)} />
                    Allow browser AI agents to inspect this project's BIM references (read-only)
                  </label>
                  <Show when={!supportsWebMcp()}><small>WebMCP tools unavailable in this browser; manual Studio editing remains available.</small></Show>
                  <Show when={agentReadError()}><small role="alert">{agentReadError()}</small></Show>
                </div>
                <Show
                  when={ready().scene}
                  fallback={
                    <Show
                      when={firstDevice()}
                      fallback={<p>This project has no editable smart-home devices.</p>}
                    >
                      {(device) => (
                        <ProjectDeviceEditor
                          controller={ready().controller}
                          deviceId={device().id}
                        />
                      )}
                    </Show>
                  }
                >
                  {(scene) => (
                    <StudioSelectionWorkspace
                      controller={ready().controller}
                      saveMode={ready().saveMode}
                      externalVersion={siteVersion}
                      {...(ready().rebakeSavedSceneCopy ? {onExportRebakedScene: exportRebakedCopy} : {})}
                      manifest={scene().manifest}
                      glbUrl={scene().glbUrl}
                      {...(props.onViewportReady === undefined
                        ? {}
                        : { onViewportReady: props.onViewportReady })}
                    />
                  )}
                </Show>
              </section>
            );
          }}
        </Show>
      </Show>

      <p
        class="teldra-browser-studio__error"
        role={error() === "" ? undefined : "alert"}
      >
        {error()}
      </p>
    </main>
  );
}
