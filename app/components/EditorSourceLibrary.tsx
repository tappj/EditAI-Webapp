"use client";
import { t as uiText } from "@/lib/editor/i18n";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AudioLines,
  Film,
  ImageIcon,
  Plus,
  Pause,
  Search,
  Upload,
  Trash2,
  FolderOpen,
} from "lucide-react";
import type { Document, Project, Source } from "@/lib/editor/model";
import { reusableMedia, sourceIsUsed, type ReusableMediaRole } from "@/lib/editor/library";
import { mediaURL, type MediaResource } from "@/lib/editor/desktop";
import { Button } from "./ui";
import { ClipFrames } from "./ClipFrames";
function fileSize(bytes?: number) {
  if (bytes == null) return "Size unavailable";
  if (bytes >= 1_000_000_000) return `${(bytes / 1_000_000_000).toFixed(1)} GB`;
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  return bytes >= 1000 ? `${(bytes / 1000).toFixed(1)} KB` : `${bytes} B`;
}
function SourcePreview({ source, url, children, audioControl }: {
  source: Source; url?: string; children?: ReactNode; audioControl?: ReactNode;
}) {
  const { duration, width, height } = source;
  const kind = audioControl ? "audio" : source.kind;
  const ratio = kind === "audio" ? 1 : Math.max(0.65, Math.min(1.6, (width || 1) / (height || 1)));
  return (
    <div className={`source-preview ${kind}`} style={{ aspectRatio: ratio }}>
      {children}
      {kind === "audio" ? audioControl || <AudioLines size={34} /> :
        <ClipFrames library url={url} start={0} end={duration} image={kind === "image"} />}
      <span className="source-kind" aria-hidden="true">
        {kind === "audio" ? <AudioLines size={12} /> :
          kind === "image" ? <ImageIcon size={12} /> : <Film size={12} />}
      </span>
      <span className="source-duration">
        {Math.floor(duration / 60)}:{Math.floor(duration % 60).toString().padStart(2, "0")}
      </span>
    </div>
  );
}

type LoadReusable = (source: Source, signal: AbortSignal) => Promise<MediaResource>;

function ReusableCard({ source, load, disabled, onSelect }: {
  source: Source;
  load: LoadReusable;
  disabled: boolean;
  onSelect: () => void;
}) {
  const card = useRef<HTMLButtonElement>(null);
  const [url, setURL] = useState<string>();
  useEffect(() => {
    if (!card.current || source.kind === "audio") return;
    const controller = new AbortController();
    let address: string | undefined;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      void load(source, controller.signal).then((media) => {
        if (controller.signal.aborted) return;
        address = mediaURL(media);
        setURL(address);
      }).catch(() => {});
    }, { rootMargin: "80px" });
    observer.observe(card.current);
    return () => {
      controller.abort();
      observer.disconnect();
      if (address?.startsWith("blob:")) URL.revokeObjectURL(address);
    };
  }, [load, source]);
  return (
    <button ref={card} className="source-item source-card reuse-card" type="button"
      aria-label={uiText("Select {0} to import", { 0: source.name })}
      disabled={disabled} onClick={onSelect}>
      <SourcePreview source={source} url={url} />
      <strong title={source.name}>{source.name}</strong>
      <small>{fileSize(source.bytes)}</small>
    </button>
  );
}

function ReuseConfirmation({ source, onCancel, onImport }: {
  source: Source;
  onCancel: () => void;
  onImport: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return (
    <dialog ref={dialog} className="modal delete-project-dialog" aria-labelledby="reuse-media-title"
      onCancel={(event) => { event.preventDefault(); onCancel(); }}>
      <h2 id="reuse-media-title">{uiText("Import media?")}</h2>
      <p>{uiText("Add “{0}” to this edit’s media library?", { 0: source.name })}</p>
      <div className="delete-project-actions">
        <button type="button" className="button secondary" autoFocus onClick={onCancel}>{uiText("Cancel")}</button>
        <button type="button" className="button primary" onClick={onImport}>{uiText("Import")}</button>
      </div>
    </dialog>
  );
}

export function EditorSourceLibrary({
  doc,
  urls,
  mode,
  onImport,
  onRemove,
  removing,
  projects,
  projectId,
  onReuse,
  playing,
  onPreviewAudio,
  loadReusableMedia,
  identifyReusableMedia,
}: {
  doc: Document;
  urls: Record<string, string>;
  mode: "all" | "audio" | "overlay";
  onImport: () => void;
  onRemove: (index: number) => void;
  removing?: boolean;
  projects: Project[];
  projectId: string;
  loadReusableMedia: LoadReusable;
  identifyReusableMedia: (source: Source, signal: AbortSignal) => Promise<{ bytes: number; digest: string } | null>;
  onReuse: (sourceId: string, role: ReusableMediaRole) => void;
  playing: boolean;
  onPreviewAudio: () => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [browsing, setBrowsing] = useState(false);
  const [selection, setSelection] = useState<Source>();
  const previewAudio = useRef<HTMLAudioElement>(null);
  const previewSource = useRef<string | null>(null);
  const audioDragIcon = useRef<HTMLImageElement>(null);
  const [playingSource, setPlayingSource] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState(false);
  useEffect(() => {
    const audio = previewAudio.current;
    return () => audio?.pause();
  }, []);
  useEffect(() => {
    if (playing) previewAudio.current?.pause();
  }, [playing]);
  async function toggleAudioPreview(id: string) {
    const audio = previewAudio.current;
    const url = urls[id];
    if (!audio || !url) return;
    if (previewSource.current === id && !audio.paused) {
      audio.pause();
      return;
    }
    if (previewSource.current !== id || audio.src !== url) {
      previewSource.current = id;
      audio.src = url;
    }
    setPreviewError(false);
    onPreviewAudio();
    try {
      await audio.play();
    } catch (error) {
      if (previewSource.current === id && !(error instanceof DOMException && error.name === "AbortError"))
        setPreviewError(true);
    }
  }
  const sourceList = doc.sources;
  const [catalog, setCatalog] = useState<{ sources: Source[]; projects: Project[]; items: Source[]; failed?: boolean }>();
  const role = mode === "all" ? undefined : mode;
  useEffect(() => {
    if (!browsing || !role) return;
    const controller = new AbortController();
    void reusableMedia(projects, sourceList, projectId, role,
      (source) => identifyReusableMedia(source, controller.signal)).then((items) => {
        if (!controller.signal.aborted) setCatalog({ sources: sourceList, projects, items });
      }).catch(() => {
        if (!controller.signal.aborted) setCatalog({ sources: sourceList, projects, items: [], failed: true });
      });
    return () => controller.abort();
  }, [browsing, role, projects, projectId, sourceList, identifyReusableMedia]);
  const loading = browsing && (catalog?.sources !== sourceList || catalog?.projects !== projects);
  const matchingSources = (loading ? [] : catalog?.items ?? []).filter((source) =>
    (filter === "all" || source.kind === filter) && source.name.toLowerCase().includes(query.trim().toLowerCase()));
  const sources = doc.sources
    .map((source, index) => ({ source, index }))
    .filter(({ source, index }) => {
      const audio =
        source.kind === "audio" ||
        source.libraryRole === "audio" ||
        doc.audio.some((a) => a.sourceIndex === index);
      return (
        !source.cleanupOf &&
        (mode !== "audio" || audio) &&
        (mode !== "overlay" || source.kind !== "audio") &&
        (filter === "all" || source.kind === filter) &&
        source.name.toLowerCase().includes(query.toLowerCase())
      );
    });
  if (mode === "audio") sources.reverse();
  return (
    <div className={`media-panel studio-library${mode === "audio" ? " studio-library-audio" : ""}`}>
      <audio ref={previewAudio} preload="none"
        onPlay={() => setPlayingSource(previewSource.current)}
        onPause={(event) => {
          if (event.currentTarget.paused) setPlayingSource(null);
        }}
        onEnded={() => setPlayingSource(null)}
      />
      <img ref={audioDragIcon} className="audio-drag-icon" src="/brand/audio-drag.svg" alt="" draggable={false} />
      <div className="library-heading">
        <div>
          <h3>
            {mode === "audio"
              ? uiText("Your audio")
              : mode === "overlay"
                ? uiText("Overlay media")
                : uiText("Source library")}
          </h3>
          <small>
            {sources.length}{" "}
            {sources.length === 1 ? uiText("item") : uiText("items")}
          </small>
        </div>
        <Button secondary onClick={onImport}>
          <Upload size={15} />
          {mode === "audio"
            ? uiText("Import audio")
            : mode === "overlay"
              ? uiText("Import overlay")
              : uiText("Import")}
        </Button>
      </div>
      <label className="library-search">
        <Search size={15} />
        <input
          aria-label={uiText("Search source media")}
          placeholder={uiText("Search your media")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {mode !== "audio" && (
        <div className="library-filters" aria-label={uiText("Media filters")}>
          {[
            ["all", "All"],
            ["video", "Videos"],
            ["image", "Images"],
            ["audio", "Audio"],
          ].filter(([id]) => mode === "all" || id !== "audio").map(([id, label]) => (
            <button
              key={id}
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
            >
              {uiText(label)}
            </button>
          ))}
        </div>
      )}
      {role && (
        <div className="library-reuse">
          <button className="text-button" aria-expanded={browsing}
            onClick={() => setBrowsing((open) => !open)}>
            <FolderOpen size={15} aria-hidden="true" />
            {uiText("Reuse from another edit")}
          </button>
          {browsing && (
            <div className="library-reuse-panel">
              {loading ? <p role="status">{uiText("Loading media…")}</p> :
                catalog?.failed ? <p role="alert">{uiText("Couldn’t load saved media.")}</p> :
                matchingSources.length ? (
                  <div className="source-grid">
                    {matchingSources.map((source) => <ReusableCard key={source.id} source={source}
                      load={loadReusableMedia} disabled={!!removing} onSelect={() => setSelection(source)} />)}
                  </div>
                ) : <p>{catalog?.items.length
                  ? uiText("No matching media.")
                  : uiText("No reusable media in your other edits yet.")}</p>}
            </div>
          )}
        </div>
      )}
      <div className="source-grid">
        {sources.map(({ source: s, index }) => {
          const used = sourceIsUsed(doc, index);
          return (
            <div
              className="source-item source-card"
              key={s.id}
              draggable
              onDragStart={(e) => {
                if ((e.target as HTMLElement).closest("button")) {
                  e.preventDefault();
                  return;
                }
                e.dataTransfer.effectAllowed = "copy";
                e.dataTransfer.setData("application/x-editai-source", s.id);
                e.dataTransfer.setData(
                  "application/x-editai-kind-" + s.kind,
                  "1",
                );
                const footage = s.primaryFootage ||
                  (!s.libraryRole && doc.segments.some((clip) => clip.sourceIndex === index));
                const track = mode === "audio" || s.kind === "audio" ? "audio" :
                  mode === "overlay" && !footage ? "overlays" :
                    s.libraryRole === "overlay" ? "overlays" : s.libraryRole;
                if (track) e.dataTransfer.setData("application/x-editai-track-" + track, "1");
                if (track === "audio") {
                  previewAudio.current?.pause();
                  if (audioDragIcon.current) e.dataTransfer.setDragImage(audioDragIcon.current, 19, 19);
                }
              }}
            >
              <SourcePreview source={s} url={urls[s.id]} audioControl={mode === "audio" && (
                <button type="button" className="source-audio-play"
                  aria-label={uiText(playingSource === s.id ? "Pause audio preview {0}" : "Preview audio {0}", { 0: s.name })}
                  title={uiText(playingSource === s.id ? "Pause preview" : "Preview audio")}
                  disabled={!urls[s.id]}
                  onClick={() => void toggleAudioPreview(s.id)}>
                  {playingSource === s.id ? <Pause size={20} fill="currentColor" /> : <AudioLines size={26} />}
                </button>
              )}>
                <button
                  className="source-remove"
                  aria-label={"Delete media " + s.name}
                  title={
                    used
                      ? uiText("Remove timeline clips first")
                      : uiText("Delete media")
                  }
                  disabled={used || removing}
                  onClick={() => {
                    if (previewSource.current === s.id) previewAudio.current?.pause();
                    onRemove(index);
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </SourcePreview>
              <strong title={s.name}>{s.name}</strong>
              <small>{fileSize(s.bytes)}</small>
            </div>
          );
        })}
      </div>
      {previewError && <small role="alert">{uiText("This audio preview couldn’t play.")}</small>}
      {selection && role && (
        <ReuseConfirmation source={selection} onCancel={() => setSelection(undefined)}
          onImport={() => {
            setSelection(undefined);
            onReuse(selection.id, role);
          }} />
      )}
      {!sources.length && (
        <div className="library-empty">
          <Film size={26} />
          <p>
            {query
              ? uiText("No matching media.")
              : uiText("Import media to add it to your edit.")}
          </p>
          <button className="text-button" onClick={onImport}>
            <Plus size={14} />
            {uiText("Import media")}
          </button>
        </div>
      )}
    </div>
  );
}
