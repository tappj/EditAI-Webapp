"use client";
import {
  t as uiText,
  setInterfaceLanguage,
  subscribeLanguage,
  languageRevision,
  serverLanguageRevision,
} from "@/lib/editor/i18n";

import {
  languageNames,
  mostUsedLanguage,
  languageScores,
  type AppLanguage,
  validLanguage,
} from "@/lib/editor/language";
import { trackSave } from "@/lib/editor/save-activity";
import { trackProductEvent, type ProductEvent } from "@/lib/editor/product-analytics";
import { AutosaveStatus } from "./components/AutosaveStatus";
import { referenceCaptionPhrases } from "@/lib/editor/caption-phrases";
import { firstCutProgress } from "@/lib/editor/job-progress";
import { briefChatMessage, chatClarificationLines } from "@/lib/editor/chat-display";
import { orderRecordings } from "@/lib/editor/recording-order";
import type { VideoAnalysis } from "@/lib/editor/tool-pdf";
import {
  normalizeTranscript,
  requireEditorialWordTiming,
  speechRecoveryWindows,
  recoveredSpeechWords,
  TranscriptTimingError,
  hasAudioSignal,
  NO_AUDIO,
} from "@/lib/editor/transcript";
import {
  MarketingLanding,
  MarketingSignIn,
} from "../components/marketing/landing";
import "./marketing.css";
import "./components/editor-workspace.css";
import { DesktopDownloads } from "../components/desktop-downloads";
import {
  useEffect,
  useRef,
  useState,
  useCallback,
  useMemo,
  useSyncExternalStore,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  Check,
  Copy,
  Download,
  Film,
  FolderOpen,
  Home,
  ImageIcon,
  Layers,
  LayoutGrid,
  List,
  ListChecks,
  LogOut,
  Menu,
  Mic,
  MoreHorizontal,
  Music,
  Pause,
  MessageCircle,
  Play,
  Plus,
  Redo,
  CircleHelp,
  CircleAlert,
  AudioWaveform,
  Scissors,
  Settings,
  ShieldCheck,
  Sun,
  Moon,
  Monitor,
  Crop,
  SlidersHorizontal,
  Sparkles,
  Split,
  Square,
  Subtitles,
  Trash2,
  Type,
  Undo,
  Upload,
  UserRound,
  Video,
  Volume2,
  Maximize,
  X,
} from "lucide-react";
import {
  newDocument,
  newSegment,
  makeOverlays,
  appearance,
  duration,
  atTime,
  segmentDuration,
  split,
  captions,
  voiceCaptionClips,
  filters,
  isCaptionLayer,
  applyCuts,
  applyAutomaticCuts,
  isNonSpeechMarker,
  planCuts,
  applyCaptionStyleCycle,
  applyOperations,
  supportedOperations,
  textTiming,
  validate,
} from "@/lib/editor/model";
import { DEFAULT_TEXT_STYLE } from "@/lib/editor/fonts";
import type {
  Document,
  Project,
  Source,
  Word,
  Segment,
  TextLayer,
} from "@/lib/editor/model";
import {
  probe,
  normalizeRecording,
  Player,
  canvasSize,
  extractAudio,
  cleanAudio,
  cancelFFmpeg,
} from "@/lib/editor/media";
import {
  saveMedia,
  saveDownloadedMedia,
  loadMedia,
  saveProject,
  saveProjects,
  restoreProject,
  dismissProjectNewBadge,
  listProjects,
  deleteProject,
  deleteUnusedMedia,
  clearStorage,
  setStorageScope,
} from "@/lib/editor/storage";
import {
  desktop,
  mediaURL,
  mediaBlob,
  type MediaResource,
} from "@/lib/editor/desktop";
import { uploadPrivateMedia } from "@/lib/editor/cloud-media";
import {
  PROJECT_MEDIA_BYTES, PROJECT_STORAGE_ERROR, SINGLE_UPLOAD_BYTES, projectMediaBytes,
} from "@/lib/editor/storage-limits.mjs";
import { insertFootage, placeSource, type MediaDrop } from "@/lib/editor/placement";
import { FontPreviewPicker } from "./components/FontPreviewPicker";
import {
  defaultReferenceRequest,
  isTextTemplateRequest,
  requestsExistingTextStyle,
  explicitlyNoSpeech,
  referenceTextMode,
  isReferenceSpeechWord,
} from "@/lib/editor/reference-intent";
import { makeReference, type Reference } from "@/lib/editor/reference";
import { collectSourcePreviews } from "@/lib/editor/source-previews";
import { canAssembleReference } from "@/lib/editor/reference-sequence-contract.mjs";
import { assembleReference } from "@/lib/editor/reference-sequence";
import {
  calibratedReferenceBox,
  calibrateReferenceText,
  prepareReferenceBoxes,
} from "@/lib/editor/reference-calibration";
import { protectReferenceText } from "@/lib/editor/reference-placement";
import { ADVANCED_ADJUSTMENTS, POSITIVE_ADJUSTMENTS } from "@/lib/editor/color";
import {
  Button,
  IconButton,
  Range,
  Wordmark,
  resetHoveredRange,
} from "./components/ui";
import { ProjectCard } from "./components/ProjectCard";
import { ActionSparkles } from "./components/ActionSparkles";
import {
  EditAIMascot,
  HomeMascot,
  TypingDots,
} from "./components/EditAIMascot";
import { StudioNameOnboarding } from "./components/StudioNameOnboarding";
import { StudioAccount, StudioOnboarding } from "./components/StudioOnboarding";
import {
  ProfileAvatar,
  ProfileFields,
} from "./components/ProfileCustomization";
import {
  appearances,
  avatarPresets,
  validAppearance,
  validPreset,
  type AvatarPreset,
  type ProfileAppearance,
} from "@/lib/editor/profile";
import { appThemeStyle, type AppColorTheme } from "@/lib/editor/app-theme";
import { AppThemeContext } from "./components/AppThemeContext";
import { useSettingsAutosave } from "./components/useSettingsAutosave";
import { DiscardToolDialog } from "./components/DiscardToolDialog";
import { UploadFlow } from "./components/UploadFlow";
import { Recorder } from "./components/Recorder";
import { Batch } from "./components/Batch";
import { MotionControls } from "./components/MotionControls";
import { FullscreenPreviewControls } from "./components/FullscreenPreviewControls";
import { TimelineResizeHandle } from "./components/TimelineResizeHandle";
import { ColorPicker } from "./components/ColorPicker";
import { TextStyleEditor } from "./components/TextStyleEditor";
import { EditableProjectTitle } from "./components/EditableProjectTitle";
import { VoiceRecorder } from "./components/VoiceRecorder";
import { LANE_LIMITS } from "@/lib/editor/lanes";
import { SelectedMediaInspector } from "./components/SelectedMediaInspector";
import { CropEditor } from "./components/CropEditor";
import { PreviewHandles } from "./components/PreviewHandles";
import { DeleteProjectDialog } from "./components/DeleteProjectDialog";
import { DeleteAccountDialog } from "./components/DeleteAccountDialog";
import { SupportDialog } from "./components/SupportDialog";
import { removeUnusedSource, reusableMedia, reuseSource, type ReusableMediaRole } from "@/lib/editor/library";
import { EditorSourceLibrary } from "./components/EditorSourceLibrary";
import { EditorTimeline } from "./components/EditorTimeline";
import { copyItem, pasteItem, type EditorCopy } from "@/lib/editor/clipboard";
import {
  fitLayers, layerAction, timelineSelection, selectionTiming, canDeleteSelection,
  deleteTimelineSelection, canSplitSelection, editTimelineSelection, type TimelineSelection, type Track,
} from "@/lib/editor/timeline";
import { CLEAN_AUDIO_VERSION } from "@/lib/editor/audio-cleanup";
import { warmSpeechDetector } from "@/lib/editor/speech-regions";
import { asksForAutomaticCut, needsCutEvidence, pauseCutScope, requestsSpeechCaptions, requestsVoiceCaptions } from "@/lib/editor/chat-cut";
import { quietPauses, prepareAudioEvidence, QUIET_CUT_VERSION } from "@/lib/editor/audio-evidence";
import { recordSpeechRegions, requireAudioAnalysis } from "@/lib/editor/audio-final-check";
type Screen =
  | "home"
  | "review"
  | "library"
  | "editor"
  | "settings"
  | "profile"
  | "record"
  | "batch"
  | "analysis"
  | "transcript";
type UploadDraft = {
  options?: { autoCut: boolean; addCaptions: boolean };
  project: Project;
  media: { id: string; file: File; mime: string }[];
};
const timelineTracks: Track[] = ["segments", "overlays", "texts", "audio"];
const time = (n: number) =>
  `${Math.floor(n / 60)}:${Math.floor(n % 60)
    .toString()
    .padStart(2, "0")}`;
let activeSignal: AbortSignal | undefined;
function errorMessage(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === "QuotaExceededError")
      return "Local storage is full. Free some space and try again.";
    if (error.name === "AbortError")
      return "The operation was cancelled or local storage was interrupted.";
  }
  return error instanceof Error && error.message
    ? error.message
    : typeof error === "string" && error
      ? error
      : "EditAI could not finish this operation. Please try again.";
}
function batchHeaders(grant?: string, source?: string): Record<string, string> {
  if (!grant) return {};
  return source
    ? { "x-editai-batch": grant, "x-editai-batch-source": source }
    : { "x-editai-batch": grant };
}
async function requestApi(
  path: string, body?: unknown, method?: string, grant?: string, source?: string,
  signal = path.startsWith("ai/") || path === "batch/start" ? activeSignal : undefined,
) {
  const r = await fetch("/api/" + path, {
    signal,
    method: method || (body === undefined ? "GET" : "POST"),
    headers: {
      ...(body instanceof FormData ? {} : { "content-type": "application/json" }),
      ...batchHeaders(grant, source),
    },
    body:
      body === undefined
        ? undefined
        : body instanceof FormData
          ? body
          : JSON.stringify(body),
  }).catch(() => {
    signal?.throwIfAborted();
    throw Object.assign(Error("EditAI could not reach the server. Check your connection and try again."), { status: 503 });
  });
  const b: any = await r.json().catch(() => null);
  signal?.throwIfAborted();
  const valid = b && typeof b === "object" && !Array.isArray(b);
  const unreadable = "EditAI could not read the server response. Please try again.";
  const message = valid && typeof b.error === "string" ? b.error : "";
  if (!r.ok || !valid || message) {
    throw Object.assign(new Error(message || unreadable), {
      status: r.status,
      retryAt: valid && typeof b.retryAt === "number" ? b.retryAt : undefined,
      url: valid && typeof b.url === "string" ? b.url : undefined,
    });
  }
  return b;
}
// Only retry transfer operations that are safe before a paid job is started.
async function retryAudioTransfer<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    try {
      return await work();
    } catch (error) {
      signal?.throwIfAborted();
      const status = (error as { status?: number })?.status;
      if (attempt >= 2 || (status !== undefined && status !== 408 && status < 500))
        throw error;
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
    }
  }
}
async function uploadSpeechAudio(
  audio: Blob,
  speechApi: (path: string, body?: unknown) => Promise<any>,
  signal?: AbortSignal,
  headers: Record<string, string> = {},
) {
  const upload = await retryAudioTransfer(
    () => speechApi("ai/audio-upload", { bytes: audio.size }), signal,
  );
  if (typeof upload.id !== "string" || typeof upload.uploadTicket !== "string")
    throw Error("EditAI could not read the audio upload ticket. Please try again.");
  await retryAudioTransfer(async () => {
    const put = await fetch("/api/ai/audio-put", {
      method: "PUT",
      headers: {
        "content-type": "audio/wav",
        "x-upload-ticket": upload.uploadTicket,
        ...headers,
      },
      body: audio,
      signal,
    }).catch(() => {
      signal?.throwIfAborted();
      throw Object.assign(Error("EditAI could not upload the audio."), { status: 503 });
    });
    if (!put.ok) {
      const response = await put.json().catch(() => null) as {
        error?: string;
        retryAt?: number;
        url?: string;
      } | null;
      throw Object.assign(
        Error(response?.error || "EditAI could not upload the audio."),
        { status: put.status, retryAt: response?.retryAt, url: response?.url },
      );
    }
  }, signal);
  signal?.throwIfAborted();
  return upload.id;
}
function waitForTranscription(delay: number, signal?: AbortSignal) {
  signal?.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, delay);
    signal?.addEventListener("abort", abort, { once: true });
  });
}
function appendPrompt(draft: string, spoken: string) {
  if (!spoken) return draft;
  const space = draft && !/\s$/.test(draft) ? " " : "";
  return `${draft}${space}${spoken}`.slice(0, 2000);
}
function rateLimitRetryAt(error: unknown) {
  const response = error as { status?: number; retryAt?: number } | null;
  if (response?.status === 429 && Number.isFinite(response.retryAt) &&
      response.retryAt! > Date.now() && response.retryAt! <= Date.now() + 3600000)
    return response.retryAt;
}
function taskFailure(error: unknown, previous = 0) {
  const status = (error as { status?: number } | null)?.status;
  const temporary = status === 408 || status === 425 || status === 429 ||
    (status !== undefined && status >= 500 && status <= 599);
  const limitReset = rateLimitRetryAt(error);
  const retryAt = limitReset ?? (temporary
    ? Date.now() + Math.min(300000, 4000 * 2 ** Math.min(previous, 7))
    : undefined);
  return {
    retryAt,
    retryCount: retryAt ? previous + 1 : undefined,
    failureMessage: limitReset
      ? "EditAI will resume this edit when the request limit resets."
      : retryAt
      ? "EditAI will retry this edit automatically."
      : errorMessage(error),
  };
}
function api(path: string, body?: unknown, method?: string, grant?: string, source?: string) {
  const writes = (method || (body === undefined ? "GET" : "POST")) !== "GET";
  const saving = /^(projects(?:\/|$)|assets\/|settings$|consent$)/.test(path);
  return writes && saving
    ? trackSave(() => requestApi(path, body, method, grant, source))
    : requestApi(path, body, method, grant, source);
}
export default function App({
  signIn = false,
  signedOut = false,
}: {
  signIn?: boolean;
  signedOut?: boolean;
}) {
  const voiceStart = useRef(0);
  const latestProfileName = useRef("");
  const editorCopy = useRef<{ projectId: string; copies: { clip: EditorCopy; offset: number }[] } | null>(
    null,
  );
  const [session, setSession] = useState<any>(null),
    [gateError, setGateError] = useState(""),
    [pending, setPending] = useState(true),
    [screen, setScreen] = useState<Screen>("home"),
    [project, setProject] = useState<Project | null>(null),
    [projects, setProjects] = useState<Project[]>([]),
    [editsLayout, setEditsLayout] = useState("grid"),
    [urls, setUrls] = useState<Record<string, string>>({}),
    [busy, setBusy] = useState(""),
    [progress, setProgress] = useState(0),
    [error, setError] = useState(""),
    [errorURL, setErrorURL] = useState(""),
    [notice, setNotice] = useState(""),
    [playhead, setPlayhead] = useState(0),
    [playing, setPlaying] = useState(false),
    [selected, setSelected] = useState(""),
    [highlightedItems, setHighlightedItems] = useState<Set<string>>(new Set()),
    [tool, setTool] = useState("clip"),
    [editorPanel, setEditorPanel] = useState("media"),
    [removingMedia, setRemovingMedia] = useState(false),
    [selectedLayer, setSelectedLayer] = useState<{
      track: Track;
      id: string;
    } | null>(null),
    [selectedText, setSelectedText] = useState(""),
    [inspectorItem, setInspectorItem] = useState<TimelineSelection | null>(null),
    [revealTimelineItem, setRevealTimelineItem] = useState<string>(),
    [onlySelectedText, setOnlySelectedText] = useState(false),
    [captionStyleOpen, setCaptionStyleOpen] = useState(true),
    [helpOpen, setHelpOpen] = useState(false),
    [supportOpen, setSupportOpen] = useState(false),
    [deleteAccountOpen, setDeleteAccountOpen] = useState(false),
    [deletingProjects, setDeletingProjects] = useState<Project[]>([]),
    [selectedEdits, setSelectedEdits] = useState<Set<string> | null>(null),
    [cropping, setCropping] = useState(false),
    [exportOpen, setExportOpen] = useState(false),
    [resolution, setResolution] = useState(0),
    [fps, setFps] = useState(0),
    [history, setHistory] = useState<Document[]>([]),
    [future, setFuture] = useState<Document[]>([]),
    [messages, setMessages] = useState<
      { role: "user" | "assistant"; text: string }[]
    >([]),
    [prompt, setPrompt] = useState(""),
    [livePrompt, setLivePrompt] = useState(""),
    [dictationVersion, setDictationVersion] = useState(0),
    [ownKey, setOwnKey] = useState(""),
    [consent, setConsent] = useState(false),
    [telemetry, setTelemetry] = useState(true),
    [theme, setTheme] = useState<ProfileAppearance>("system"),
    [preferencesReady, setPreferencesReady] = useState(false),
    [appTheme, setAppTheme] = useState<AppColorTheme>("editAI"),
    [darkAppearance, setDarkAppearance] = useState(false),
    [avatarPreset, setAvatarPreset] = useState<AvatarPreset>("editAI"),
    [language, setLanguage] = useState("auto"),
    [summary, setSummary] = useState<VideoAnalysis | null>(null),
    [reportDownloading, setReportDownloading] = useState(false),
    [profileName, setProfileName] = useState(""),
    [avatar, setAvatar] = useState<string | null>(null),
    [privacy, setPrivacy] = useState(false),
    [menu, setMenu] = useState(false),
    [consentSaving, setConsentSaving] = useState(false),
    [consentError, setConsentError] = useState(""),
    [renaming, setRenaming] = useState<Project | null>(null),
    [renameTitle, setRenameTitle] = useState(""),
    [renameSaving, setRenameSaving] = useState(false),
    [renameError, setRenameError] = useState("");
  const promptField = useRef<HTMLTextAreaElement>(null);
  const editorRoot = useRef<HTMLDivElement>(null);
  const promptRecall = useRef<{ index: number; draft: string } | null>(null);
  const promptCaretFrame = useRef<number | null>(null);
  function cancelPromptCaret() {
    if (promptCaretFrame.current !== null)
      cancelAnimationFrame(promptCaretFrame.current);
    promptCaretFrame.current = null;
  }
  function recallPrompt(value: string, field: HTMLTextAreaElement) {
    cancelPromptCaret();
    setPrompt(value);
    promptCaretFrame.current = requestAnimationFrame(() => {
      promptCaretFrame.current = null;
      if (
        field.isConnected &&
        field.value === value &&
        document.activeElement === field
      )
        field.setSelectionRange(value.length, value.length);
    });
  }
  const [upload, setUpload] = useState<UploadDraft | null>(null);
  const [firstCut, setFirstCut] = useState(false);
  const firstCutTarget = useRef<UploadDraft | null>(null);
  const [firstCutStage, setFirstCutStage] = useState<
    "transcribe" | "cut" | "captions" | "save" | "complete"
  >("transcribe");
  async function viewFirstCut() {
    const target = firstCutTarget.current;
    if (!target) {
      setScreen("library");
      return;
    }
    if (
      target.project.firstCutTask?.status === "pending" &&
      operationActive.current
    ) {
      stayedOnUpload.current = true;
      setUpload(target);
      setScreen("review");
      return;
    }
    try {
      // Reuse the current document or the latest saved copy, including any edits
      // made after completion. A notification must never restore its old snapshot.
      const latest =
        projectRef.current?.id === target.project.id
          ? projectRef.current
          : (await listProjects()).find(
              (item) => item.id === target.project.id,
            );
      if (!latest) {
        setNotice("");
        setScreen("library");
        return;
      }
      persistedProject.current = latest;
      setProject({ ...latest });
      setSelected(latest.document.segments[0]?.id || "");
      setUpload(null);
      stayedOnUpload.current = false;
      setNotice("");
      setScreen("editor");
    } catch (error) {
      setScreen("library");
      fail(error);
    }
  }
  useEffect(() => {
    // A cleared upload can never leave the app on an inert, empty Review screen.
    if (screen === "review" && !upload) {
      if (firstCutTarget.current?.project.firstCutTask?.status === "complete")
        void viewFirstCut();
      else setScreen("home");
    }
  }, [screen, upload]);
  const [backgroundAI, setBackgroundAI] = useState(false);
  const [chatWorking, setChatWorking] = useState(false);
  const chatOperation = useRef(false);
  const backgroundRequested = useRef(false);
  useEffect(() => {
    if (!busy) setBackgroundAI(false);
  }, [busy]);
  const cutTask = useRef<Project["firstCutTask"]>(undefined);
  const stayedOnUpload = useRef(true);
  const [activeUploadIndex, setActiveUploadIndex] = useState(0);
  const aiBusy =
    !!busy &&
    /EditAI|speech|captions|analysis|main point|highlights|Transcrib|Preparing audio|Editing batch video/i.test(
      busy,
    );
  useEffect(() => {
    setEditsLayout(
      localStorage.getItem("editai.library.layout") === "list"
        ? "list"
        : "grid",
    );
  }, []);
  const [projectsOwner, setProjectsOwner] = useState("");
  const selectedProjects = selectedEdits
    ? projects.filter(({ id }) => selectedEdits.has(id))
    : [];
  const languageOwner =
    session?.profile.ownerId || session?.profile.handle || "";
  const [chatLanguageUsage, setChatLanguageUsage] = useState<{
    owner: string;
    scores: Partial<Record<AppLanguage, number>>;
  }>({ owner: "", scores: {} });
  useEffect(() => {
    let scores: Partial<Record<AppLanguage, number>> = {};
    try {
      const saved = JSON.parse(
        localStorage.getItem("editai.language-usage." + languageOwner) || "{}",
      );
      scores = Object.fromEntries(
        Object.entries(saved).filter(
          ([code, count]) =>
            validLanguage(code) &&
            typeof count === "number" &&
            Number.isFinite(count) &&
            count >= 0 &&
            count <= 1e7,
        ),
      );
    } catch {}
    setChatLanguageUsage({ owner: languageOwner, scores });
  }, [languageOwner]);
  function rememberLanguageUse(text: string) {
    if (!languageOwner) return;
    const added = languageScores([text]);
    const scores = {
      ...(chatLanguageUsage.owner === languageOwner
        ? chatLanguageUsage.scores
        : {}),
    };
    for (const code of Object.keys(added) as AppLanguage[])
      scores[code] = Math.min(1e7, (scores[code] || 0) + (added[code] || 0));
    setChatLanguageUsage({ owner: languageOwner, scores });
    try {
      localStorage.setItem(
        "editai.language-usage." + languageOwner,
        JSON.stringify(scores),
      );
    } catch {}
  }
  const languageEvidence = JSON.stringify([
    ...projects
      .filter((p) => p.id !== project?.id)
      .map((p) => p.document.words.map((w) => w.text).join(" ")),
    ...(project ? [project.document.words.map((w) => w.text).join(" ")] : []),
  ]);
  const detectedLanguage = useMemo(
    () =>
      mostUsedLanguage(
        JSON.parse(languageEvidence),
        chatLanguageUsage.owner === languageOwner
          ? chatLanguageUsage.scores
          : {},
      ),
    [languageEvidence, chatLanguageUsage, languageOwner],
  );
  useSyncExternalStore(
    subscribeLanguage,
    languageRevision,
    serverLanguageRevision,
  );
  const effectiveLanguage = validLanguage(language)
    ? language
    : detectedLanguage;
  useEffect(() => {
    void setInterfaceLanguage(effectiveLanguage).catch(() =>
      setError("The selected language could not be loaded. Please try again."),
    );
  }, [effectiveLanguage]);
  const operationActive = useRef(false);
  const operationDone = useRef<Promise<void>>(Promise.resolve());
  const temporaryTool = useRef<Project | null>(null);
  const leavePending = useRef<Promise<boolean> | null>(null);
  const [toolExit, setToolExit] = useState<((leave: boolean) => void) | null>(
    null,
  );
  const exitPreference = "editai.tool-exit-warning:" + projectsOwner;
  function confirmToolExit(): Promise<boolean> {
    if (
      !temporaryTool.current ||
      localStorage.getItem(exitPreference) === "skip"
    )
      return Promise.resolve(true);
    if (leavePending.current) return leavePending.current;
    const promise = new Promise<boolean>((resolve) =>
      setToolExit(() => resolve),
    );
    leavePending.current = promise;
    return promise;
  }
  async function discardTool() {
    const temporary = temporaryTool.current;
    if (!temporary) return;
    abort.current?.abort();
    cancelFFmpeg();
    await operationDone.current;
    if (temporaryTool.current?.id !== temporary.id) return;
    const ids = new Set(temporary.document.sources.map((source) => source.id));
    document.querySelector<HTMLVideoElement>(".analysis-video")?.pause();
    projectRef.current = null;
    persistedProject.current = null;
    setProject(null);
    setSummary(null);
    setUrls((current) => {
      const next = { ...current };
      for (const id of ids) {
        if (next[id]?.startsWith("blob:")) URL.revokeObjectURL(next[id]);
        delete next[id];
      }
      return next;
    });
    temporaryTool.current = null;
    sessionStorage.removeItem("editai.temporary-tool:" + projectsOwner);
    await Promise.all([...ids].map((id) => deleteUnusedMedia(id)));
  }
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (
        !temporaryTool.current ||
        localStorage.getItem(exitPreference) === "skip"
      )
        return;
      event.preventDefault();
      event.returnValue = "";
      if (desktop())
        void confirmToolExit().then(async (leave) => {
          if (!leave) return;
          await discardTool();
          window.close();
        });
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [exitPreference]);
  const resumedTasks = useRef(new Set<string>());
  const cancelledEditing = useRef(new Set<string>());
  const batchItemAbort = useRef<AbortController | null>(null);
  const unloading = useRef(false);
  useEffect(() => {
    const leaving = () => {
      unloading.current = true;
    };
    const restored = () => {
      unloading.current = false;
    };
    window.addEventListener("pagehide", leaving);
    window.addEventListener("beforeunload", leaving);
    window.addEventListener("pageshow", restored);
    return () => {
      window.removeEventListener("pagehide", leaving);
      window.removeEventListener("beforeunload", leaving);
      window.removeEventListener("pageshow", restored);
    };
  }, []);
  useEffect(() => {
    if (
      busy ||
      screen === "review" ||
      screen === "record" ||
      operationActive.current ||
      session?.screen.id !== "ready" ||
      session?.profile.needsName ||
      !session?.profile.consent ||
      projectsOwner !== (session.profile.ownerId || session.profile.handle)
    )
      return;
    const saved = projects.find(
      (p) =>
        p.firstCutTask?.status === "pending" &&
        p.firstCutTask.provider === session.profile.choice &&
        !cancelledEditing.current.has(p.firstCutTask.id) &&
        !resumedTasks.current.has(p.firstCutTask.id),
    );
    if (saved?.firstCutTask) {
      resumedTasks.current.add(saved.firstCutTask.id);
      void sendUpload({ project: saved, media: [] }, true, true);
      return;
    }
    const deferred = projects
      .filter(({ firstCutTask }) =>
        firstCutTask?.status === "failed" && firstCutTask.retryAt &&
        !cancelledEditing.current.has(firstCutTask.id) &&
        firstCutTask.provider === session.profile.choice)
      .sort((a, b) => a.firstCutTask!.retryAt! - b.firstCutTask!.retryAt!)[0];
    if (deferred) {
      const timer = setTimeout(() => {
        if (!operationActive.current) void sendUpload({ project: deferred, media: [] }, true, true);
      }, Math.max(0, deferred.firstCutTask!.retryAt! - Date.now()) + 250);
      return () => clearTimeout(timer);
    }
  }, [
    projects,
    projectsOwner,
    busy,
    screen,
    session?.screen.id,
    session?.profile.needsName,
    session?.profile.choice,
    session?.profile.consent,
  ]);
  const remoteOwner = useRef("");
  remoteOwner.current =
    session?.profile.ownerId || session?.profile.handle || "";
  const remoteProjectWrite = useRef<Promise<unknown>>(Promise.resolve());
  function persistRemoteProject(p: Project, grant?: string) {
    const owner = remoteOwner.current;
    const write = remoteProjectWrite.current
      .catch(() => {})
      .then(() =>
        owner === remoteOwner.current
          ? api("projects", { id: p.id, title: p.title, document: p.document }, undefined, grant)
          : undefined,
      );
    remoteProjectWrite.current = write;
    return trackSave(() => write);
  }
  async function admitBatch(admission: NonNullable<NonNullable<Project["firstCutTask"]>["batchAdmission"]>) {
    const owner = remoteOwner.current;
    const response = await api("batch/start", admission);
    const grants: unknown = response.grants;
    if (!Array.isArray(grants) || grants.length !== admission.items.length ||
        grants.some((grant) => typeof grant !== "string" || !grant))
      throw Object.assign(Error("EditAI could not verify the saved batch."), { status: 502 });
    const byJob = new Map(admission.items.map(({ job }, index) => [job, grants[index]]));
    const tasks = (await listProjects(owner)).filter(({ firstCutTask }) =>
      firstCutTask?.batchAdmission?.runId === admission.runId);
    await saveProjects(tasks.map((project) => ({
      ...project,
      firstCutTask: {
        ...project.firstCutTask!,
        batchAdmission: undefined,
        batchGrant: byJob.get(project.firstCutTask!.id),
      },
    })), owner);
    return byJob;
  }
  async function cancelSavedEditing(project: Project, wholeBatch = false) {
    const task = project.firstCutTask;
    if (!task) return;
    cancelledEditing.current.add(task.id);
    if (wholeBatch && task.batchRunId) {
      for (const item of projects)
        if (item.firstCutTask?.batchRunId === task.batchRunId)
          cancelledEditing.current.add(item.firstCutTask.id);
    }
    const matches = (item: Project) => wholeBatch && task.batchRunId
      ? item.firstCutTask?.batchRunId === task.batchRunId
      : item.id === project.id;
    const current = firstCutTarget.current?.project;
    if (firstCut && current && matches(current)) {
      abort.current?.abort();
      cancelFFmpeg();
    }
    const matchesPending = (await listProjects()).filter((item) => matches(item) &&
      (item.firstCutTask?.status === "pending" || item.firstCutTask?.status === "failed"));
    await saveProjects(matchesPending.map((item) => ({
      ...item,
      firstCutTask: { ...item.firstCutTask!, status: "cancelled", retryAt: undefined },
    })));
    setProjects(await listProjects());
  }
  function cancelActiveBatchItem() {
    batchItemAbort.current?.abort();
    cancelFFmpeg();
  }
  const persistedProject = useRef<Project | null>(null);
  const [localSaveError, setLocalSaveError] = useState(false);
  const renameInput = useRef<HTMLInputElement>(null);
  const renameDialog = useRef<HTMLDialogElement>(null);
  const consentRequired =
    session?.screen.id === "ready" &&
    !session.profile.consentDecided &&
    !session.profile.consent;
  const analyticsOwner = session?.screen.id === "ready" ? session.profile.ownerId : null;
  const analyticsAllowed = !!analyticsOwner && telemetry && session?.profile.telemetry === true;
  const editorAvailable = !!analyticsOwner && !pending && !session.profile.needsName && !consentRequired;
  const analyticsVisit = useRef({ owner: "", opened: false });
  useEffect(() => {
    if (!analyticsOwner) {
      analyticsVisit.current = { owner: "", opened: false };
      return;
    }
    if (!analyticsAllowed) return;
    if (analyticsVisit.current.owner !== analyticsOwner) {
      analyticsVisit.current = { owner: analyticsOwner, opened: false };
      trackProductEvent({ event: "publik_signed_in" });
    }
    if (editorAvailable && !analyticsVisit.current.opened) {
      analyticsVisit.current.opened = true;
      trackProductEvent({ event: "editor_opened" });
    }
  }, [analyticsOwner, analyticsAllowed, editorAvailable]);
  function trackUsage(event: ProductEvent) {
    if (analyticsAllowed) trackProductEvent(event);
  }
  const authPopup = useRef<Window | null>(null);
  const [authPurpose, setAuthPurpose] = useState<"sign_in" | "get_plan" | null>(
    null,
  );
  const [blockedAuthURL, setBlockedAuthURL] = useState("");
  const recordingDirty = useRef(false);
  const lastPlayheadPaint = useRef(0);
  const previewStage = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null),
    extraInput = useRef<HTMLInputElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    player = useRef<Player | null>(null),
    abort = useRef<AbortController | null>(null),
    purpose = useRef("edit"),
    projectRef = useRef(project),
    urlsRef = useRef(urls),
    mediaKind = useRef("overlay");
  const replacingAudio = useRef<string[] | null>(null);
  const hasPositionedPlayhead = useRef(false);
  const footageInsertionTime = useRef<number | undefined>(undefined);
  const historyRef = useRef(history);
  const futureRef = useRef(future);
  const sliderGesture = useRef<{ changed: boolean } | null>(null);
  historyRef.current = history;
  futureRef.current = future;
  projectRef.current = project;
  urlsRef.current = urls;
  useEffect(() => {
    const finish = () => {
      sliderGesture.current = null;
    };
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("blur", finish);
    return () => {
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("blur", finish);
    };
  }, []);
  const getPlaybackTime = useCallback(() => player.current?.time || 0, []);
  const [reference, setReference] = useState<Reference | null>(null);
  const [referenceLoad, setReferenceLoad] = useState<{ name: string; error?: string } | null>(null);
  const referenceRequest = useRef<symbol | null>(null);
  const referenceSpeech = useRef(new WeakMap<Reference, {
    id?: string;
    words?: ReturnType<typeof normalizeTranscript>;
  }>());
  const referenceInput = useRef<HTMLInputElement>(null);
  const chatMessagesRef = useRef<HTMLDivElement>(null);
  const avatarInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = chatMessagesRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, tool, editorPanel, chatWorking]);
  const primaryItem = selectedLayer?.id || selectedText || selected;
  const doc = project?.document,
    total = doc ? duration(doc) : 0,
    segment = doc?.segments.find((s) => s.id === selected),
    textLayer = doc?.texts.find((t) => t.id === (selectedText ||
      (!primaryItem && inspectorItem?.track === "texts" ? inspectorItem.id : "")));
  const manualTextSelected = !!textLayer && !isCaptionLayer(textLayer);
  const multipleItems = highlightedItems.size > 1;
  const selection = doc ? timelineSelection(doc, multipleItems ? highlightedItems : new Set([primaryItem])) : [];
  const allText = multipleItems && selection.every(({ track }) => track === "texts");
  const allMedia = multipleItems && selection.every(({ track }) => track !== "texts");
  const canTransformPreview = multipleItems && selection.every(({ track }) => track === "overlays" || track === "texts");
  const canFilterSelection = allMedia && selection.every(({ track }) => track !== "audio");
  const hasMediaInspector = allMedia && (tool !== "filter" || canFilterSelection);
  const canDelete = !!doc && canDeleteSelection(doc, selection);
  const canSplit = !!doc && (!multipleItems || canSplitSelection(doc, selection, playhead));
  const canDuplicate = !!doc && selection.length > 0 && (!multipleItems || selection.every((item) =>
    item.track === "segments" || total - selectionTiming(doc, item).end >= 0.05));
  const canCrop = !!selection.length && selection.every(({ track }) => track === "segments" || track === "overlays");
  const canOverlay = !!doc && !!selection.length && selection.every(({ track }) => track === "segments") &&
    selection.length < doc.segments.length && (multipleItems || tool !== "captions");
  const cleanupClips = doc ? [...doc.segments, ...doc.overlays, ...doc.audio]
    .filter((clip) => (multipleItems ? highlightedItems.has(clip.id) : clip.id === primaryItem) &&
      doc.sources[clip.sourceIndex]?.kind !== "image" &&
      doc.sources[clip.sourceIndex]?.hasAudio !== false) : [];
  const canCleanup = cleanupClips.length > 0 && (!multipleItems || cleanupClips.length === highlightedItems.size);
  const cleanupApplied = canCleanup && cleanupClips.every((clip) => clip.audioCleanup && clip.audioCleanupVersion === CLEAN_AUDIO_VERSION);
  useEffect(() => {
    setHighlightedItems(new Set());
    setInspectorItem(null);
    hasPositionedPlayhead.current = false;
  }, [project?.id, screen]);
  const individualTextStyle = textLayer && (allText || manualTextSelected || onlySelectedText);
  const inspectorMedia = !primaryItem && inspectorItem?.track !== "texts" ? inspectorItem : null;
  const mediaSelection: {
    track: "segments" | "audio" | "overlays";
    id: string;
  } =
    selectedLayer?.track === "audio" || selectedLayer?.track === "overlays"
      ? { track: selectedLayer.track, id: selectedLayer.id }
      : inspectorMedia && inspectorMedia.track !== "texts"
        ? { track: inspectorMedia.track, id: inspectorMedia.id }
        : { track: "segments", id: segment?.id || "" };
  function closeCrop() {
    setCropping(false);
    if (player.current && doc) {
      player.current.doc = doc;
      player.current.draw();
    }
  }
  function scrollInspector(section?: string) {
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const panel = document.querySelector<HTMLElement>(
          ".is-editor .inspector",
        );
        if (!panel) return;
        const target = section
          ? panel.querySelector<HTMLElement>(`[data-section="${section}"]`)
          : null;
        if (target) {
          const details = target.querySelector("details");
          if (details) details.open = true;
          const tabs = panel
            .querySelector(".inspector-tabs")!
            .getBoundingClientRect();
          panel.scrollTop = Math.max(
            0,
            target.getBoundingClientRect().top -
              panel.getBoundingClientRect().top +
              panel.scrollTop -
              tabs.height -
              16,
          );
          if (section === "adjust") {
            for (const animation of target.getAnimations())
              if (animation.id === "adjust-feedback") animation.cancel();
            const flash = target.animate(
              [
                { backgroundColor: "rgba(196,224,255,0.45)" },
                { backgroundColor: "rgba(196,224,255,0)" },
              ],
              {
                duration: window.matchMedia("(prefers-reduced-motion: reduce)")
                  .matches
                  ? 250
                  : 750,
                easing: "ease-out",
              },
            );
            flash.id = "adjust-feedback";
          }
        } else panel.scrollTop = 0;
        if (innerWidth < 1100) panel.scrollIntoView({ block: "nearest" });
      }),
    );
  }
  useEffect(() => {
    if (
      !privacy &&
      !exportOpen &&
      !helpOpen &&
      (!aiBusy || firstCut || chatWorking)
    )
      return;
    const previous = document.activeElement as HTMLElement | null;
    const timer = setTimeout(() => {
      const el = document.querySelector(".modal") as HTMLElement | null;
      if (el) {
        el.setAttribute("role", "dialog");
        el.setAttribute("aria-modal", "true");
        el.tabIndex = -1;
        el.focus();
      }
    }, 0);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !aiBusy) {
        setPrivacy(false);
        setExportOpen(false);
        setHelpOpen(false);
      }
      if (e.key === "Tab") {
        const el =
          document.querySelector("dialog[open]") ||
          document.querySelector(".modal");
        const controls = Array.from(
          el?.querySelectorAll<HTMLElement>(
            "button:not(:disabled),a,input,select,textarea",
          ) || [],
        );
        if (!controls.length) return;
        const first = controls[0],
          last = controls.at(-1)!;
        if (
          e.shiftKey &&
          (document.activeElement === first || document.activeElement === el)
        ) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("keydown", key);
      previous?.focus();
    };
  }, [privacy, exportOpen, helpOpen, aiBusy, firstCut, chatWorking]);
  const fail = useCallback((e: any) => {
    const message = typeof e?.message === "string" && !(e instanceof Error) ? e.message : errorMessage(e);
    if (e?.status === 429 && Number.isFinite(e.retryAt) && e.retryAt > Date.now()) {
      const reset = new Date(e.retryAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      setError(message + " " + uiText("Try again after {0}.", { 0: reset }));
    } else setError(message);
    setErrorURL(typeof e?.url === "string" ? e.url : "");
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(uiText("")), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => {
      setError("");
      setErrorURL("");
    }, 8000);
    return () => clearTimeout(timer);
  }, [error]);
  const gateScreen = session?.screen;
  const gateAdvanced =
    gateScreen?.id === "ready" ||
    (authPurpose === "sign_in" && gateScreen?.id === "choose") ||
    (authPurpose === "get_plan" &&
      gateScreen?.buttons?.some(
        (button: { action: string }) => button.action === "connect",
      ));
  useEffect(() => {
    if (!gateAdvanced || !authPurpose) return;
    // The popup may already be detached by cross-origin opener isolation.
    if (authPopup.current && !authPopup.current.closed)
      authPopup.current.close();
    authPopup.current = null;
    setAuthPurpose(null);
    setBlockedAuthURL("");
  }, [gateAdvanced, authPurpose]);
  const settingsSave = useSettingsAutosave(
    remoteOwner.current,
    async (patch) => {
      await api("settings", patch);
      setSession((current: any) => ({
        ...current,
        profile: {
          ...current.profile,
          ...Object.fromEntries(
            Object.entries(patch).filter(([key]) => key !== "ownKey"),
          ),
          ...(patch.ownKey ? { hasOwnKey: true, choice: "own_key" } : {}),
          ...(typeof patch.consent === "boolean"
            ? { consentDecided: true }
            : {}),
        },
      }));
      if (patch.ownKey)
        setOwnKey((value) => (value === patch.ownKey ? "" : value));
    },
  );
  useEffect(() => {
    if (!ownKey.trim()) return;
    const timer = setTimeout(() => {
      if (ownKey.trim().length >= 12)
        settingsSave.schedule({ ownKey: ownKey.trim() });
    }, 900);
    return () => clearTimeout(timer);
  }, [ownKey, settingsSave.schedule]);
  function updateName(value: string) {
    latestProfileName.current = value.trim();
    setProfileName(value);
    settingsSave.schedule({ displayName: value.trim(), avatar });
  }
  function updatePhoto(value: string | null) {
    setAvatar(value);
    settingsSave.schedule({
      displayName: latestProfileName.current,
      avatar: value,
    });
  }
  async function selectProvider(choice: string) {
    if (operationActive.current) {
      setNotice(
        uiText("Finish or cancel processing before changing the AI provider."),
      );
      return;
    }
    if (!(await settingsSave.flush())) return;
    try {
      await api("choice", { choice });
      setSession((current: any) => ({
        ...current,
        profile: { ...current.profile, choice },
      }));
    } catch (error) {
      fail(error);
    }
  }
  const refresh = useCallback(async () => {
    try {
      const s = await api("session");
      setSession(s);
      setGateError("");
      setConsent(s.profile.consent);
      setTelemetry(s.profile.telemetry);
      latestProfileName.current = s.profile.displayName || "";
      setProfileName(latestProfileName.current);
      setAvatar(s.profile.avatar || null);
      setAvatarPreset(
        validPreset(s.profile.avatarPreset) ? s.profile.avatarPreset : "editAI",
      );
      if (validAppearance(s.profile.appearance)) setTheme(s.profile.appearance);
    } catch (e: any) {
      setGateError(e.message);
    } finally {
      setPending(false);
    }
  }, []);
  useEffect(() => {
    if (!signedOut) void refresh();
    let p: any = {};
    try {
      p = JSON.parse(localStorage.getItem("editai-preferences") || "{}");
    } catch {}
    if (validAppearance(p.theme)) setTheme(p.theme);
    setLanguage(validLanguage(p.language) ? p.language : "auto");
    if (validPreset(p.appTheme)) setAppTheme(p.appTheme);
    setPreferencesReady(true);
  }, [refresh, signedOut]);
  useEffect(() => {
    if (!preferencesReady) return;
    const preference = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark =
        theme === "dark" || (theme === "system" && preference.matches);
      document.documentElement.dataset.theme = dark ? "dark" : "light";
      setDarkAppearance(dark);
    };
    apply();
    preference.addEventListener("change", apply);
    localStorage.setItem(
      "editai-preferences",
      JSON.stringify({ theme, language, appTheme }),
    );
    return () => preference.removeEventListener("change", apply);
  }, [theme, language, appTheme, preferencesReady]);
  useEffect(() => {
    if (!renaming) return;
    renameDialog.current?.showModal();
    renameInput.current?.select();
  }, [renaming]);
  useEffect(() => {
    if (!authPurpose || gateAdvanced) return;
    const started = Date.now();
    const resumed = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("focus", resumed);
    document.addEventListener("visibilitychange", resumed);
    const id = setInterval(() => {
      if (Date.now() - started >= 600000) {
        clearInterval(id);
        setAuthPurpose(null);
        setGateError(
          "Connection is still pending. Select Retry to check again.",
        );
        return;
      }
      if (document.visibilityState === "visible") void refresh();
    }, 3000);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", resumed);
      document.removeEventListener("visibilitychange", resumed);
    };
  }, [authPurpose, gateAdvanced, refresh]);
  useEffect(() => {
    if (
      session?.screen.id !== "ready" ||
      session?.profile.needsName ||
      consentRequired
    )
      return;
    let cancelled = false;
    const owner = session.profile.ownerId || session.profile.handle;
    setStorageScope(owner);
    const temporaryKey = "editai.temporary-tool:" + owner;
    try {
      const abandoned = sessionStorage.getItem(temporaryKey);
      if (abandoned) {
        const ids: unknown = JSON.parse(abandoned);
        if (Array.isArray(ids))
          void Promise.all(
            ids
              .filter((id): id is string => typeof id === "string")
              .map(deleteUnusedMedia),
          )
            .then(() => {
              if (sessionStorage.getItem(temporaryKey) === abandoned)
                sessionStorage.removeItem(temporaryKey);
            })
            .catch(() => {});
      }
    } catch {
      // Session storage is optional for cleaning up temporary tools.
    }
    setProjectsOwner("");
    setProjects([]);
    setSelectedEdits(null);
    void listProjects()
      .then((p) => {
        if (!cancelled) {
          setProjects(p);
          setProjectsOwner(owner);
        }
      })
      .catch((error) => {
        if (!cancelled) fail(error);
      });
    void api("projects")
      .then(async (b) => {
        let unreadable = false;
        for (const p of b.projects || []) {
          if (cancelled) return;
          if (projectRef.current?.id === p.id) continue;
          let remote: Project;
          try {
            remote = {
              id: p.id,
              title: p.title,
              document: fitLayers(JSON.parse(p.document)),
              updatedAt: p.updated_at,
            };
          } catch {
            unreadable = true;
            continue;
          }
          await restoreProject(remote, owner);
        }
        const restored = await listProjects(owner);
        if (!cancelled) {
          setProjects(restored);
          setProjectsOwner(owner);
          if (unreadable)
            setError("Some backed-up projects could not be read. Your local edits are still available.");
        }
      })
      .catch((e) => {
        if (!cancelled) fail(e);
      });
    let active = false;
    const event = () => {
      active = true;
    };
    document.addEventListener("pointerdown", event);
    document.addEventListener("keydown", event);
    void api("telemetry", {}).catch(() => {});
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && active) {
        active = false;
        void api("telemetry", {}).catch(() => {});
      }
    }, 1800000);
    return () => {
      clearInterval(timer);
      cancelled = true;
      document.removeEventListener("pointerdown", event);
      document.removeEventListener("keydown", event);
    };
  }, [
    session?.screen.id,
    session?.profile.ownerId,
    session?.profile.handle,
    consentRequired,
    session?.profile.needsName,
    fail,
  ]);
  useEffect(() => {
    setLocalSaveError(false);
    if (
      !project ||
      project.id === temporaryTool.current?.id ||
      project === persistedProject.current
    )
      return;
    const timer = setTimeout(async () => {
      const p = { ...project, updatedAt: Date.now() };
      try {
        await saveProject(p);
        persistedProject.current = project;
        setProjects(await listProjects());
        if (session?.screen.id === "ready")
          persistRemoteProject(p).catch(() => {});
      } catch (error) {
        if (projectRef.current?.id === p.id) setLocalSaveError(true);
        fail(error);
      }
    }, 700);
    return () => clearTimeout(timer);
  }, [project, session?.screen.id]);
  const pausedPreview = useRef<{ project: string | undefined; time: number }>({
    project: undefined,
    time: 0,
  });
  const [previewSourceError, setPreviewSourceError] = useState<string | null>(null);
  const [retryingPreview, setRetryingPreview] = useState(false);
  useEffect(() => {
    if (screen !== "editor" || !canvas.current || !doc) return;
    const size = canvasSize(doc, resolution);
    if (canvas.current.width !== size.width) canvas.current.width = size.width;
    if (canvas.current.height !== size.height) canvas.current.height = size.height;
    if (pausedPreview.current.project !== project?.id)
      canvas.current.getContext("2d")?.clearRect(0, 0, size.width, size.height);
    const p = new Player(canvas.current, doc, urls, (t) => {
      const now = performance.now();
      if (!player.current?.playing || now - lastPlayheadPaint.current > 100) {
        lastPlayheadPaint.current = now;
        setPlayhead(t);
      }
    });
    if (pausedPreview.current.project === project?.id)
      p.time = pausedPreview.current.time;
    p.onEnd = () => setPlaying(false);
    p.onError = (s) => setError(s);
    p.onPreviewUnavailable = setPreviewSourceError;
    setPreviewSourceError(null);
    setPlaying(false);
    player.current = p;
    void p
      .init()
      .then(() => {
        if (player.current === p) p.seek(p.time);
      })
      .catch(fail);
    return () => {
      pausedPreview.current = { project: project?.id, time: p.time };
      p.destroy();
      player.current = null;
    };
  }, [screen, project?.id, urls]);
  useEffect(() => {
    if (!doc || !player.current) return;
    player.current.doc = doc;
    const size = canvasSize(doc, resolution);
    const current = player.current;
    // Assigning either canvas dimension clears the picture even at the same size.
    if (current.canvas.width !== size.width) current.canvas.width = size.width;
    if (current.canvas.height !== size.height) current.canvas.height = size.height;
    void current
      .init()
      .then(() => {
        if (player.current === current)
          current.seek(Math.min(current.time, duration(doc)));
      })
      .catch(fail);
  }, [doc, resolution]);
  const textFonts = [...new Set(doc?.texts.map((t) => t.font) || [])]
    .sort()
    .join("|");
  useEffect(() => {
    for (const font of textFonts.split("|").filter(Boolean)) {
      void document.fonts
        .load(`600 30px "${font}"`)
        .then(() => player.current?.draw())
        .catch(fail);
    }
  }, [textFonts, fail]);
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (e.key === "Tab") editorRoot.current?.removeAttribute("data-pointer-focus");
      if (
        (e.target as HTMLElement).closest(
          "input,textarea,select,[contenteditable]",
        ) ||
        screen !== "editor" ||
        helpOpen ||
        supportOpen ||
        exportOpen ||
        !!busy ||
        privacy
      )
        return;
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "a" && doc) {
        e.preventDefault();
        selectTimelineItems(timelineTracks.flatMap((track) => doc[track].map((item) => item.id)));
        return;
      }
      if (e.key === "Escape" && multipleItems) {
        clearTimelineSelection();
        return;
      }
      if (
        (e.key === "Delete" || e.key === "Backspace") &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        e.preventDefault();
        deleteSelection();
        return;
      }
      if (
        e.key.toLowerCase() === "r" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        resetHoveredRange()
      ) {
        e.preventDefault();
        return;
      }
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        ["c", "v"].includes(e.key.toLowerCase())
      ) {
        if (e.key.toLowerCase() === "c") {
          if (!selection.length || !project) return;
          e.preventDefault();
          const locations = selection.map((item) => ({
            clip: copyItem(project.document, item.track, item.id),
            start: selectionTiming(project.document, item).start,
          }));
          const first = Math.min(...locations.map(({ start }) => start));
          editorCopy.current = {
            projectId: project.id,
            copies: locations.map(({ clip, start }) => ({ clip, offset: start - first })),
          };
        } else if (editorCopy.current && project) {
          e.preventDefault();
          try {
            if (editorCopy.current.projectId !== project.id)
              throw Error("Copy an item from this edit before pasting.");
            let next = project.document;
            const ids: string[] = [];
            const time = player.current?.time ?? playhead;
            for (const { clip, offset } of editorCopy.current.copies) {
              const result = pasteItem(next, clip, time + offset);
              ids.push(result.id);
              next = result.doc;
            }
            change(next);
            selectTimelineItems(ids, ids.at(-1), next);
          } catch (error) {
            fail(error);
          }
        }
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        e.shiftKey ? redo() : undo();
      }
      if (e.key.toLowerCase() === "s" && !e.metaKey && !e.ctrlKey) {
        splitSelection(player.current?.time ?? playhead);
      }
    };
    addEventListener("keydown", fn);
    return () => removeEventListener("keydown", fn);
  });
  useEffect(
    () => () => {
      for (const u of Object.values(urlsRef.current)) URL.revokeObjectURL(u);
    },
    [],
  );
  function change(d: Document, saved?: Project) {
    if (!projectRef.current) return;
    if (chatOperation.current && !saved) {
      setNotice(
        uiText(
          "EditAI is working. Cancel the request before making another edit.",
        ),
      );
      return;
    }
    try {
      fitLayers(d, projectRef.current.document);
      if (JSON.stringify(d) === JSON.stringify(projectRef.current.document))
        return;
      // A slider drag is one edit, including its final pointer-up snap.
      if (!sliderGesture.current?.changed) {
        const nextHistory = [
          ...historyRef.current.slice(-99),
          structuredClone(projectRef.current.document),
        ];
        historyRef.current = nextHistory;
        setHistory(nextHistory);
        if (sliderGesture.current) sliderGesture.current.changed = true;
      }
      futureRef.current = [];
      setFuture([]);
      const next = saved || { ...projectRef.current, document: d };
      projectRef.current = next;
      setProject(next);
    } catch (e) {
      fail(e);
    }
  }
  function patch(fn: (d: Document) => void) {
    if (!doc) return;
    const copy = structuredClone(doc);
    fn(copy);
    change(copy);
  }
  function updateTextStyle(values: Partial<TextLayer>) {
    patch((d) => {
      const selected = d.texts.find((t) => t.id === textLayer?.id);
      const applyToCaptions =
        !multipleItems && !onlySelectedText && (!selected || isCaptionLayer(selected));
      const style = Object.fromEntries(
        Object.entries(values).filter(
          ([key]) => !["id", "anchor", "text", "start", "end"].includes(key),
        ),
      );
      for (const t of d.texts.filter(
        (t) => multipleItems ? highlightedItems.has(t.id) : t.id === selected?.id || (applyToCaptions && isCaptionLayer(t)),
      ))
        Object.assign(t, style);
      if (applyToCaptions) d.captionStyle = { ...d.captionStyle, ...style };
      if (selected && (values.start != null || values.end != null)) {
        Object.assign(selected, {
          start: values.start ?? selected.start,
          end: values.end ?? selected.end,
        });
        delete selected.anchor;
      }
    });
  }
  function addTextLayer() {
    if (!doc) return;
    const start = Math.min(playhead, total - 0.1);
    const t: TextLayer = {
      kind: "text",
      id: crypto.randomUUID(),
      text: "",
      start,
      end: Math.min(total, start + 3),
      x: 0.5,
      y: 0.5,
      size: 0.055,
      color: "#ffffff",
      background: "transparent",
      ...DEFAULT_TEXT_STYLE,
      animation: "none",
    };
    patch((d) => d.texts.push(t));
    setHighlightedItems(new Set());
    setSelectedText(t.id);
    setSelectedLayer({ track: "texts", id: t.id });
    setTool("captions");
  }
  function addLibrarySource(index: number, drop?: MediaDrop) {
    if (!doc) return;
    try {
      const track =
        editorPanel === "audio"
          ? "audio"
          : editorPanel === "overlays"
            ? "overlays"
            : "segments";
      const next = placeSource(
        structuredClone(doc),
        index,
        drop || { track, time: track === "segments" ? total : playhead },
      );
      change(next);
      if (drop?.redirected) revealDroppedLayer(next, drop);
    } catch (e) {
      fail(e);
    }
  }
  function revealDroppedLayer(next: Document, drop: MediaDrop) {
    const item = drop.track === "audio" ? next.audio.at(-1) : next.overlays.at(-1);
    if (item) setRevealTimelineItem(item.id);
  }
  const reuseFingerprints = useRef(new Map<string, { bytes: number; digest: string }>());
  const readReusableMedia = useCallback(async (source: Source, signal: AbortSignal) => {
    const owner = remoteOwner.current;
    const local = await loadMedia(source.id);
    signal.throwIfAborted();
    if (owner !== remoteOwner.current) throw Error("The current account changed.");
    if (local) return local;
    const response = await fetch("/api/assets/" + source.id, { signal });
    if (!response.ok) throw Error("The saved media is unavailable.");
    const media = await response.blob();
    signal.throwIfAborted();
    if (owner !== remoteOwner.current) throw Error("The current account changed.");
    return media;
  }, []);

  const identifyReusableMedia = useCallback(async (source: Source, signal: AbortSignal) => {
    const key = remoteOwner.current + ":" + source.id;
    const cache = reuseFingerprints.current;
    if (cache.has(key)) return cache.get(key)!;
    try {
      if ((source.bytes ?? 0) > SINGLE_UPLOAD_BYTES) return null;
      const media = await readReusableMedia(source, signal);
      if (media.size > SINGLE_UPLOAD_BYTES) return null;
      const bytes = await (await mediaBlob(media)).arrayBuffer();
      signal.throwIfAborted();
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      signal.throwIfAborted();
      const identity = {
        bytes: bytes.byteLength,
        digest: Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(""),
      };
      if (cache.size >= 512) cache.delete(cache.keys().next().value!);
      cache.set(key, identity);
      return identity;
    } catch {
      signal.throwIfAborted();
      return null;
    }
  }, [readReusableMedia]);

  async function reuseLibraryMedia(sourceId: string, role: ReusableMediaRole) {
    const targetId = projectRef.current?.id;
    const owner = remoteOwner.current;
    if (!targetId) return;
    await run("Adding media", async () => {
      const projects = await listProjects(owner);
      const current = projectRef.current;
      if (!current || current.id !== targetId || owner !== remoteOwner.current) return;
      const options = await reusableMedia(projects, current.document.sources, targetId, role,
        (source) => identifyReusableMedia(source, activeSignal!));
      const source = options.find(({ id }) => id === sourceId);
      if (!source) throw Error("This media is no longer available to import.");
      const media = await loadProjectMedia(source);
      activeSignal?.throwIfAborted();
      const latest = projectRef.current;
      if (!latest || latest.id !== targetId || owner !== remoteOwner.current) return;
      if (latest.document.sources.some(({ id }) => id === source.id)) return;
      const document = reuseSource(structuredClone(latest.document), source, role);
      const saved = { ...latest, document, updatedAt: Date.now() };
      await saveProject(saved, owner);
      if (owner !== remoteOwner.current) return;
      if (projectRef.current?.id === targetId) {
        if (!urlsRef.current[source.id])
          setUrls({ ...urlsRef.current, [source.id]: mediaURL(media) });
        persistedProject.current = saved;
        change(document, saved);
      }
      setProjects(await listProjects(owner));
      await persistRemoteProject(saved);
    });
  }
  async function removeLibraryMedia(index: number) {
    const current = projectRef.current;
    if (!current || removingMedia || operationActive.current) return;
    setRemovingMedia(true);
    operationActive.current = true;
    try {
      const id = current.document.sources[index].id;
      const removed = current.document.sources.filter((source) => source.id === id || source.cleanupOf === id);
      const next = {
        ...current,
        document: removeUnusedSource(current.document, index),
        updatedAt: Date.now(),
      };
      setHistory([]);
      setFuture([]);
      editorCopy.current = null;
      projectRef.current = next;
      persistedProject.current = next;
      setProject(next);
      await saveProject(next);
      await persistRemoteProject(next);
      const nextUrls = { ...urlsRef.current };
      for (const source of removed) {
        await api("assets/" + source.id, undefined, "DELETE");
        await deleteUnusedMedia(source.id);
        if (nextUrls[source.id]?.startsWith("blob:")) URL.revokeObjectURL(nextUrls[source.id]);
        delete nextUrls[source.id];
      }
      setUrls(nextUrls);
      setProjects(await listProjects());
    } catch (e) {
      fail(e);
    } finally {
      operationActive.current = false;
      setRemovingMedia(false);
    }
  }
  function cropSelection() {
    if (!doc || (!canCrop && (!inspectorMedia?.id || inspectorMedia.track === "audio")) || busy) return;
    player.current?.pause();
    setPlaying(false);
    const anchor = selection.find(({ id }) => id === primaryItem);
    if (multipleItems && anchor) {
      const { start, end } = selectionTiming(doc, anchor);
      if (playhead < start || playhead >= end) {
        const time = (start + end) / 2;
        player.current?.seek(time);
        setPlayhead(time);
      }
    }
    setCropping(true);
  }
  function splitSelection(time: number) {
    if (!doc) return;
    try {
      if (multipleItems) {
        if (canSplitSelection(doc, selection, time))
          change(editTimelineSelection(doc, selection, "split", time));
      } else if (selectedLayer && selectedLayer.track !== "segments") {
        change(layerAction(doc, selectedLayer.track, selectedLayer.id, "split", time));
      } else {
        const active = atTime(doc, time);
        if (active) change(split(doc, active.segment.id, active.sourceTime));
      }
    } catch (e) {
      fail(e);
    }
  }
  function deleteSelection() {
    if (!doc || !selection.length || busy) return;
    if (!canDelete) {
      setNotice(uiText("Keep at least one video clip in your edit. Add another clip before deleting this one."));
      return;
    }
    try {
      change(deleteTimelineSelection(doc, selection));
      clearTimelineSelection();
    } catch (e) {
      fail(e);
    }
  }
  function clearTimelineSelection() {
    closeCrop();
    rememberInspectorItem();
    setSelected("");
    setSelectedLayer(null);
    setSelectedText("");
    setHighlightedItems(new Set());
  }
  function rememberInspectorItem() {
    const item = selection.find(({ id }) => id === primaryItem);
    if (item) setInspectorItem(item);
  }
  function selectInspectorFor(tracks: Track[]) {
    const next = tracks.every((track) => track === "texts") ? "captions" :
      tool === "filter" && tracks.every((track) => track === "segments" || track === "overlays")
        ? "filter" : "clip";
    if (next !== tool) {
      setTool(next);
      scrollInspector();
    }
  }
  function selectTimelineItems(ids: Iterable<string>, primary?: string, timeline = doc) {
    if (!timeline) return;
    const group = new Set(ids);
    const id = primary || [...group].at(-1);
    const track = timelineTracks.find((track) => timeline[track].some((item) => item.id === id));
    if (!id || !track) {
      clearTimelineSelection();
      return;
    }
    setHighlightedItems(group.size > 1 ? group : new Set());
    closeCrop();
    player.current?.pause();
    setPlaying(false);
    setSelectedLayer({ track, id });
    if (track === "segments") setSelected(id);
    setSelectedText(track === "texts" ? id : "");
    selectInspectorFor(timelineSelection(timeline, group).map(({ track }) => track));
  }
  function selectTimeline(track: Track, id: string, selection?: "toggle" | "range") {
    if (!doc) return;
    if (!selection) {
      selectTimelineItems([id]);
      return;
    }
    const group = new Set(highlightedItems.size ? highlightedItems : primaryItem ? [primaryItem] : []);
    const items = doc[track].map((item) => item.id);
    const anchor = items.indexOf(primaryItem);
    if (selection === "range" && anchor >= 0) {
      const target = items.indexOf(id);
      for (const item of items.slice(Math.min(anchor, target), Math.max(anchor, target) + 1))
        group.add(item);
    } else if (selection === "toggle" && group.delete(id)) {
      selectTimelineItems(group);
      return;
    } else group.add(id);
    selectTimelineItems(group, id);
  }
  function updateClip(fn: (s: Segment) => void) {
    if (!segment) return;
    patch((d) => fn(d.segments.find((s) => s.id === segment.id)!));
  }
  function undo() {
    const current = projectRef.current;
    if (!historyRef.current.length || !current || chatOperation.current) return;
    const previous = historyRef.current.at(-1)!;
    futureRef.current = [
      structuredClone(current.document),
      ...futureRef.current,
    ];
    historyRef.current = historyRef.current.slice(0, -1);
    setFuture(futureRef.current);
    setHistory(historyRef.current);
    restoreHistory(previous);
  }
  function redo() {
    const current = projectRef.current;
    if (!futureRef.current.length || !current || chatOperation.current) return;
    const next = futureRef.current[0];
    historyRef.current = [
      ...historyRef.current.slice(-99),
      structuredClone(current.document),
    ];
    futureRef.current = futureRef.current.slice(1);
    setHistory(historyRef.current);
    setFuture(futureRef.current);
    restoreHistory(next);
  }
  function restoreHistory(document: Document) {
    setHighlightedItems((group) => {
      if (!group.size) return group;
      const retained = new Set(timelineTracks.flatMap((track) =>
        document[track].filter(({ id }) => group.has(id)).map(({ id }) => id)));
      return retained.size === group.size ? group : retained.size > 1 ? retained : new Set();
    });
    sliderGesture.current = null;
    player.current?.pause();
    setPlaying(false);
    const restored = structuredClone(document);
    // Keep already generated audio available across undo and redo.
    for (const source of projectRef.current!.document.sources) {
      if (source.cleanupOf && restored.sources.length < 100 &&
          restored.sources.some((item) => item.id === source.cleanupOf) &&
          !restored.sources.some((item) => item.cleanupOf === source.cleanupOf &&
            item.cleanupVersion === source.cleanupVersion))
        restored.sources.push(source);
    }
    const next = { ...projectRef.current!, document: restored };
    projectRef.current = next;
    setProject(next);
    if (!restored.segments.some((s) => s.id === selected)) setSelected("");
    if (!restored.texts.some((t) => t.id === selectedText)) setSelectedText("");
    if (
      selectedLayer &&
      !restored[selectedLayer.track].some(
        (item) => item.id === selectedLayer.id,
      )
    )
      setSelectedLayer(null);
  }
  function togglePlay() {
    if (!player.current) return;
    if (previewSourceError) {
      void retryPreview();
      return;
    }
    if (playing) {
      player.current.pause();
      setPlaying(false);
    } else {
      player.current.play();
      setPlaying(true);
    }
  }
  function seekPreview(time: number, pause = true) {
    hasPositionedPlayhead.current = true;
    if (pause) {
      player.current?.pause();
      setPlaying(false);
    }
    player.current?.seek(time);
    setPlayhead(time);
  }
  async function choose(choice: string) {
    try {
      if (choice === "resume" || choice === "switch_account") {
        await api("resume", { forget: choice === "switch_account" });
        await refresh();
        setScreen("home");
        return;
      }
      if (choice === "sign_in" || choice === "get_plan") {
        const url = session?.claimURL;
        if (url) {
          const popup = window.open(
            "about:blank",
            "editai-publik",
            "popup,width=540,height=720",
          );
          setAuthPurpose(choice);
          if (popup) {
            setBlockedAuthURL("");
            popup.opener = null;
            popup.location.href = url;
            authPopup.current = popup;
          } else setBlockedAuthURL(url);
        }
        return;
      }
      await api("choice", {
        choice: choice === "own_key" ? "own_key" : "publik",
      });
      await refresh();
      setScreen("home");
    } catch (e) {
      fail(e);
    }
  }
  async function run(
    label: string,
    fn: () => Promise<void>,
    presentation: "default" | "chat" = "default",
  ) {
    if (operationActive.current) {
      setNotice(uiText("Finish or cancel the current operation first."));
      return;
    }
    operationActive.current = true;
    chatOperation.current = presentation === "chat";
    setChatWorking(chatOperation.current);
    let finishOperation!: () => void;
    operationDone.current = new Promise<void>((resolve) => {
      finishOperation = resolve;
    });
    backgroundRequested.current = false;
    abort.current = new AbortController();
    activeSignal = abort.current.signal;
    setBusy(label);
    setProgress(0);
    setError("");
    setErrorURL("");
    try {
      await desktop()?.setBackgroundWork?.(true).catch(() => {});
      await fn();
    } catch (e) {
      if (!activeSignal?.aborted) fail(e);
    } finally {
      await desktop()?.setBackgroundWork?.(false).catch(() => {});
      activeSignal = undefined;
      operationActive.current = false;
      chatOperation.current = false;
      setChatWorking(false);
      finishOperation();
      setBusy("");
      setProgress(0);
    }
  }
  async function signOut(forget = false) {
    if (operationActive.current) {
      setNotice(uiText("Finish or cancel processing before signing out."));
      return;
    }
    if (!(await settingsSave.flush()) || !(await confirmToolExit())) return;
    await discardTool();
    try {
      player.current?.pause();
      setPlaying(false);
      const current = projectRef.current;
      if (current) {
        const saved = { ...current, updatedAt: Date.now() };
        const owner = session.profile.ownerId || session.profile.handle;
        await saveProject(saved, owner);
        // Finish the last edit before invalidating its session. Local media is
        // retained even if a cloud request is unavailable during sign-out.
        await remoteProjectWrite.current.catch(() => {});
        await api("projects", {
          id: saved.id,
          title: saved.title,
          document: saved.document,
        }).catch(() => {});
        persistedProject.current = current;
      }
      await api("logout", { forget });
      if (desktop()) await desktop()!.signOut(forget);
      else location.assign("/");
    } catch (e) {
      fail(e);
    }
  }
  async function clearNewProjectBadge(p: Project) {
    if (!p.isNew) return;
    await dismissProjectNewBadge(p.id);
    setProjects((items) =>
      items.map((item) =>
        item.id === p.id ? { ...item, isNew: false } : item,
      ),
    );
    setProject((current) =>
      current?.id === p.id ? { ...current, isNew: false } : current,
    );
  }
  async function loadProjectMedia(source: Source, signal = activeSignal) {
    const owner = remoteOwner.current;
    const checkOwner = () => {
      signal?.throwIfAborted();
      if (owner !== remoteOwner.current) throw Error("Open the edit from the account that owns it.");
    };
    const local = await loadMedia(source.id);
    checkOwner();
    if (local) return local;
    for (let attempt = 0; attempt < 2; attempt++) {
      checkOwner();
      let response: Response | undefined;
      try {
        response = await fetch("/api/assets/" + source.id, { signal });
        checkOwner();
        if (response.ok) {
          const media = await saveDownloadedMedia(source.id, response);
          checkOwner();
          return desktop() ? (await loadMedia(source.id)) ?? media : media;
        }
      } catch (error) {
        checkOwner();
        if (!(error instanceof TypeError) &&
            !(error instanceof Error && error.message === "The original media transfer was interrupted."))
          throw error;
      }
      if (response && response.status < 500 && response.status !== 408 && response.status !== 429 && !response.ok)
        throw Error(`The source “${source.name}” is missing. Restore its original file on this device.`);
      await response?.body?.cancel().catch(() => {});
    }
    throw Error(`Couldn’t download “${source.name}”. Check your connection and retry.`);
  }
  async function retryPreview() {
    const current = player.current;
    const source = current?.doc.sources.find(
      ({ id }) => id === previewSourceError,
    );
    if (!source || retryingPreview) return;
    setRetryingPreview(true);
    try {
      const media = await loadProjectMedia(source);
      if (player.current !== current) return;
      const previous = urlsRef.current[source.id];
      setUrls({ ...urlsRef.current, [source.id]: mediaURL(media) });
      if (previous?.startsWith("blob:")) URL.revokeObjectURL(previous);
    } catch (error) {
      if (player.current === current) fail(error);
    } finally {
      setRetryingPreview(false);
    }
  }
  async function openProject(p: Project) {
    let opened = false;
    await run("Opening your project", async () => {
      p = { ...p, document: fitLayers(structuredClone(p.document)) };
      const next = { ...urlsRef.current };
      for (const s of p.document.sources) {
        if (next[s.id]) continue;
        next[s.id] = mediaURL(await loadProjectMedia(s));
      }
      activeSignal?.throwIfAborted();
      if (p.isNew) {
        try {
          await clearNewProjectBadge(p);
          p = { ...p, isNew: false };
        } catch (error) {
          fail(error);
        }
      }
      setUrls(next);
      persistedProject.current = p;
      setProject(p);
      setSelectedLayer(null);
      setSelectedText("");
      setSelected(p.document.segments[0]?.id || "");
      setPlayhead(0);
      setHistory([]);
      setFuture([]);
      setSummary(null);
      setMessages([]);
      clearReference();
      setPrompt("");
      promptRecall.current = null;
      setScreen("editor");
      opened = true;
    });
    if (
      opened &&
      p.firstCutTask?.status === "pending" &&
      p.firstCutTask.provider === session.profile.choice &&
      session.profile.consent
    ) {
      await sendUpload({ project: p, media: [] });
    }
  }
  function pick(p = "edit") {
    purpose.current = p;
    input.current?.click();
  }
  async function importFiles(files: File[], kind = "edit") {
    if (!files.length) return;
    let prepared: UploadDraft | null = null;
    await run("Importing your footage", async () => {
      if (files.length > 50) throw Error("Choose up to 50 files.");
      files = await orderRecordings(files);
      const d = newDocument(),
        next = { ...urlsRef.current };
      const media: { id: string; file: File; mime: string }[] = [];
      const urlIds: string[] = [];
      let saved = false;
      try {
        for (let i = 0; i < files.length; i++) {
          activeSignal?.throwIfAborted();
          const f = /^Take \d+\.webm$/.test(files[i].name)
              ? await normalizeRecording(files[i])
              : files[i],
            s = await probe(f);
          if (s.kind !== "video")
            throw Error(
              "Choose video files for the main timeline. Add images or audio from inside the editor.",
            );
          s.primaryFootage = true;
          media.push({ id: s.id, file: f, mime: s.mime });
          d.sources.push(s);
          d.segments.push(newSegment(i, s.duration));
        }
        if (projectMediaBytes(d.sources) > PROJECT_MEDIA_BYTES)
          throw Error(PROJECT_STORAGE_ERROR);
        for (const { id, file, mime } of media) {
          activeSignal?.throwIfAborted();
          await saveMedia(id, file, mime);
          const stored = desktop() ? await loadMedia(id) : file;
          if (!stored) throw Error("The imported video could not be read from local storage.");
          next[id] = mediaURL(stored);
          urlIds.push(id);
          setProgress(urlIds.length / files.length);
        }
        activeSignal?.throwIfAborted();
        const p: Project = {
          id: kind === "edit" && upload ? upload.project.id : crypto.randomUUID(),
          title: files[0].name.replace(/\.[^.]+$/, "").trim().slice(0, 140) || "Untitled edit",
          document: d,
          updatedAt: Date.now(),
          isNew:
            kind === "edit" && upload
              ? upload.project.isNew
              : kind === "edit" || kind === "recording",
        };
        if (kind === "edit" || kind === "recording") {
          await saveProject(p);
          saved = true;
          setUrls(next);
          await listProjects().then(setProjects).catch(fail);
          prepared = { project: p, media };
          setUpload(prepared);
          setActiveUploadIndex(0);
          setNotice(uiText(""));
          setScreen("review");
          return;
        }
        sessionStorage.setItem(
          "editai.temporary-tool:" + projectsOwner,
          JSON.stringify(p.document.sources.map((source) => source.id)),
        );
        saved = true;
        setUrls(next);
        temporaryTool.current = p;
        prepared = { project: p, media };
        persistedProject.current = p;
        setProject(p);
        setSelectedLayer(null);
        setSelectedText("");
        setSelected(p.document.segments[0].id);
        setPlayhead(0);
        setHistory([]);
        setFuture([]);
        setSummary(null);
        setMessages([]);
        clearReference();
        setPrompt("");
        promptRecall.current = null;
        setScreen(kind === "transcript" ? "transcript" : "analysis");
      } finally {
        if (!saved) {
          for (const id of urlIds) URL.revokeObjectURL(next[id]);
          await Promise.allSettled(media.map(({ id }) => deleteUnusedMedia(id)));
        }
      }
    });
    const ready = prepared as UploadDraft | null;
    if (ready) trackUsage({ event: "media_imported" });
    if (ready && (kind === "analysis" || kind === "transcript")) {
      await run(
        kind === "analysis"
          ? "Preparing video analysis"
          : "Preparing speech recognition",
        async () => {
          const d = await ensureWords(ready.project.document, null);
          activeSignal?.throwIfAborted();
          setProject({ ...ready.project, document: d });
          if (kind === "analysis") {
            setBusy("Finding your main point and highlights");
            setSummary(
              await api("ai/summary", {
                words: d.words,
                responseLanguage: effectiveLanguage,
              }),
            );
          }
        },
      );
    }
  }
  async function sendUpload(
    prepared: UploadDraft | null = upload,
    retry = false,
    background = false,
  ) {
    if (!prepared || operationActive.current ||
        (prepared.project.firstCutTask && cancelledEditing.current.has(prepared.project.firstCutTask.id)))
      return;
    const { project: original, media } = prepared;
    await run("EditAI is preparing your footage", async () => {
      if (!session?.profile.choice)
        throw Error("Sign in before sending your footage.");
      // Stable task ID recovers completed model stages without reposting paid jobs.
      const p: Project = {
        ...original,
        document: structuredClone(original.document),
      };
      if (p.firstCutTask && !session?.profile.consent) {
        setNotice(
          uiText("Enable AI processing in Settings to resume automatic editing."),
        );
        return;
      }
      if (p.firstCutTask && p.firstCutTask.provider !== session.profile.choice) {
        setError(
          "Select the original AI provider in Settings before resuming this edit.",
        );
        return;
      }
      fitLayers(p.document);
      const options = p.firstCutTask ?? prepared.options;
      if ((options?.autoCut !== false || options?.addCaptions) && !session.profile.consent)
        throw Error("Enable AI processing in Settings, or turn off automatic editing before sending.");
      p.firstCutTask =
        p.firstCutTask && ["pending", "failed"].includes(p.firstCutTask.status)
          ? { ...p.firstCutTask, status: "pending", failureMessage: undefined, retryAt: undefined }
          : {
              id: crypto.randomUUID(),
              status: "pending",
              progress: 0,
              provider: session.profile.choice,
              startedAt: Date.now(),
              autoCut: prepared.options?.autoCut ?? true,
              addCaptions: prepared.options?.addCaptions ?? false,
            };
      await saveProject(p);
      firstCutTarget.current = { ...prepared, project: p };
      setUpload(firstCutTarget.current);
      setFirstCutStage(
        p.firstCutTask.autoCut !== false || p.firstCutTask.addCaptions
          ? "transcribe"
          : "save",
      );
      cutTask.current = p.firstCutTask;
      stayedOnUpload.current = !background && (screen === "review" || screen === "record");
      setFirstCut(true);
      try {
        await listProjects().then(setProjects).catch(fail);
        if (!background) {
          persistedProject.current = p;
          projectRef.current = p;
          setProject(p);
          setSelectedLayer(null);
          setSelectedText("");
          setSelected(p.document.segments[0].id);
          setPlayhead(0);
          setHistory([]);
          setFuture([]);
          setSummary(null);
          setMessages([]);
          clearReference();
          setPrompt("");
          promptRecall.current = null;
        }
        if (
          session?.profile.consent &&
          (p.firstCutTask!.autoCut !== false || p.firstCutTask!.addCaptions)
        ) {
          try {
            if (p.firstCutTask!.batchAdmission) {
              const grants = await admitBatch(p.firstCutTask!.batchAdmission);
              p.firstCutTask = {
                ...p.firstCutTask!,
                batchAdmission: undefined,
                batchGrant: grants.get(p.firstCutTask!.id),
              };
              cutTask.current = p.firstCutTask;
            }
            const transcribed = await ensureWords(p.document, p, true, background);
            setBusy(
              p.firstCutTask!.autoCut !== false
                ? "EditAI is creating your first cut"
                : "Preparing captions",
            );
            p.document = transcribed;
            updateCutProgress(1, "edit", p.document.sources.length);
            p.firstCutTask = {
              ...cutTask.current!,
              progress: firstCutProgress(
                cutTask.current?.progress || 0,
                1,
                p.document.sources.length,
                "edit",
              ),
            };
            await saveProject(p);
            activeSignal?.throwIfAborted();
            let edited = transcribed;
            const hasSpeech = transcribed.words.some((word) => !isNonSpeechMarker(word.text));
            if (hasSpeech && p.firstCutTask!.autoCut !== false) {
              requireAudioAnalysis(transcribed, QUIET_CUT_VERSION);
              setFirstCutStage("cut");
              const statusPath = "ai/edit-job/" + p.firstCutTask.id;
              const grant = p.firstCutTask.batchGrant;
              let status = await api(statusPath, undefined, undefined, grant);
              for (let attempt = 0; status.state === "running" && attempt < 240; attempt++) {
                await new Promise((resolve) => setTimeout(resolve, 2000));
                activeSignal?.throwIfAborted();
                status = await api(statusPath, undefined, undefined, grant);
              }
              let plan;
              switch (status.state) {
                case "complete":
                  plan = status.result;
                  break;
                case "running":
                  throw Object.assign(Error("Your saved edit is still running."), { status: 425 });
                case "failed":
                case "interrupted":
                  if (!retry)
                    throw Error("This stage was interrupted. Your transcript is saved. Select Resume editing to retry the unfinished stage.");
                  // An explicit retry is only allowed for a terminal failed job.
                  plan = await api("ai/edit", { words: transcribed.words, jobId: p.firstCutTask.id, retry: true }, undefined, grant);
                  break;
                case "missing":
                  plan = await api("ai/edit", { words: transcribed.words, jobId: p.firstCutTask.id }, undefined, grant);
                  break;
                default:
                  throw Error("EditAI could not verify the status of your saved edit. Try reopening it.");
              }
              updateCutProgress(1, "save", p.document.sources.length);
              activeSignal?.throwIfAborted();
              edited = applyAutomaticCuts(transcribed, [
                ...planCuts(transcribed, plan),
                ...(transcribed.quietCuts || []),
              ]);
            }
            if (hasSpeech && p.firstCutTask!.addCaptions) {
              setFirstCutStage("captions");
              // Let the actual caption stage paint before its local work runs.
              // A timeout keeps background tabs from waiting on animation frames.
              await new Promise<void>((resolve) => {
                let frame = 0;
                const done = () => {
                  clearTimeout(timer);
                  cancelAnimationFrame(frame);
                  resolve();
                };
                const timer = setTimeout(done, 80);
                frame = requestAnimationFrame(() => {
                  frame = requestAnimationFrame(done);
                });
              });
              activeSignal?.throwIfAborted();
              edited = captions(edited, edited.captionFormat);
            }
            setFirstCutStage("save");
            const finished: Project = {
              ...p,
              document: fitLayers(edited),
              firstCutTask: { ...p.firstCutTask, status: "complete", progress: 1 },
            };
            await saveProject(finished);
            Object.assign(p, finished);
            cutTask.current = finished.firstCutTask;
            if (!background || stayedOnUpload.current) {
              persistedProject.current = finished;
              if (edited !== transcribed) setHistory([transcribed]);
              setProject(finished);
              setSelected(edited.segments[0].id);
            }
            setFirstCutStage("complete");
            updateCutProgress(1, "complete", p.document.sources.length);
            setNotice(
              !hasSpeech
                ? "No speech detected. Your original footage is saved."
                : p.firstCutTask!.autoCut !== false
                ? p.firstCutTask!.addCaptions
                  ? "Your cut and captions are ready."
                  : "Your first cut is ready."
                : "Your captions are ready.",
            );
          } catch (e: any) {
            // WebKit can reject fetch during reload before destroying its context.
            // Retain pending recovery; a transport teardown is not user cancellation.
            if (unloading.current && !activeSignal?.aborted) return;
            // Original media and any persisted transcription job remain recoverable.
            if (activeSignal?.aborted) {
              const saved = (await listProjects()).find(
                (item) => item.id === p.id,
              );
              const cancelled = {
                ...(saved || p),
                firstCutTask: {
                  ...p.firstCutTask!,
                  status: "cancelled" as const,
                },
              };
              await saveProject(cancelled);
              if (firstCutTarget.current)
                firstCutTarget.current.project = cancelled;
              if (!background || stayedOnUpload.current) setProject(cancelled);
              setNotice(
                uiText(
                  "Automatic editing cancelled. Your original footage is saved in Edits.",
                ),
              );
              if (!background || stayedOnUpload.current) setScreen("home");
              return;
            } else {
              const failure = taskFailure(e, p.firstCutTask?.retryCount);
              if (!failure.retryAt) fail(e);
              else if (stayedOnUpload.current) {
                stayedOnUpload.current = false;
                setScreen("home");
              }
              try {
                const saved = (await listProjects()).find((item) => item.id === p.id);
                const failed: Project = {
                  ...(saved || p),
                  firstCutTask: {
                    ...p.firstCutTask!,
                    status: "failed",
                    ...failure,
                  },
                };
                await saveProject(failed);
                if (firstCutTarget.current) firstCutTarget.current.project = failed;
                if (!background || stayedOnUpload.current) {
                  persistedProject.current = failed;
                  setProject(failed);
                }
              } catch (storageError) {
                fail(storageError);
              }
              setNotice(
                uiText(
                  failure.retryAt
                    ? failure.failureMessage
                    : "Automatic editing could not finish. Your original footage is ready to edit; ask EditAI for changes.",
                ),
              );
            }
          }
        } else {
          const finished: Project = {
            ...p,
            firstCutTask: { ...p.firstCutTask, status: "complete", progress: 1 },
          };
          await saveProject(finished);
          Object.assign(p, finished);
          cutTask.current = finished.firstCutTask;
          if (!background || stayedOnUpload.current) {
            persistedProject.current = finished;
            setProject(finished);
          }
          setFirstCutStage("complete");
          setNotice(uiText("Your footage is ready."));
        }
        activeSignal?.throwIfAborted();
        if (stayedOnUpload.current) setScreen("editor");
        try {
          const saved = (await listProjects()).find((item) => item.id === p.id);
          const backup = syncProject(saved || p, media, p.firstCutTask?.batchGrant);
          if (media.some(({ file }) => file.size > SINGLE_UPLOAD_BYTES))
            void backup.catch((error) => fail(error));
          else await backup;
        } catch (e: any) {
          if (e.name !== "AbortError")
            setError(uiText("Saved") + ". " + e.message);
        }
      } finally {
        if (activeSignal?.aborted && (!background || stayedOnUpload.current)) setScreen("home");
        setUpload(null);
        setFirstCut(false);
        cutTask.current = undefined;
        await listProjects().then(setProjects).catch(fail);
      }
    });
  }
  function updateCutProgress(
    value: number,
    stage: "transcribe" | "edit" | "save" | "complete" = "transcribe",
    sources = upload?.project.document.sources.length || 1,
  ) {
    const task = cutTask.current;
    if (!task) return;
    task.progress = firstCutProgress(task.progress, value, sources, stage);
  }
  function backgroundUpload() {
    stayedOnUpload.current = false;
    setScreen("home");
    setNotice(uiText("Editing continues in the background."));
  }
  function closeUpload() {
    if (operationActive.current) {
      abort.current?.abort();
      cancelFFmpeg();
      setNotice(
        uiText("Cancelling editing. Your original footage is saved in Edits."),
      );
      if (firstCut) return;
    }
    setUpload(null);
    setScreen("home");
  }
  async function writeProjectSources(
    p: Project,
    media: { id: string; file: File; mime: string }[],
    grant?: string,
  ) {
    const signal = activeSignal;
    const owner = remoteOwner.current;
    const checkActive = () => {
      signal?.throwIfAborted();
      if (owner !== remoteOwner.current) throw new DOMException("The active account changed.", "AbortError");
    };
    await persistRemoteProject(p, grant);
    if (desktop()) return;
    const failures: string[] = [];
    for (const { id, file, mime } of media) {
      checkActive();
      try {
        await uploadPrivateMedia(id, file, mime, {
          ...batchHeaders(grant),
          "x-editai-project": p.id,
        }, checkActive, signal);
      } catch (e: any) {
        if (e.name === "AbortError") throw e;
        failures.push(`${file.name} · ${e.message}`);
      }
    }
    if (failures.length)
      throw Error(
        "Some sources could not be saved to your private cloud. " + failures[0],
      );
  }
  function syncProject(...args: Parameters<typeof writeProjectSources>) {
    return trackSave(() => writeProjectSources(...args));
  }
  function pickAdditionalMedia(kind: "clip" | "overlay" | "audio", replacement: string[] | null = null, at?: number) {
    mediaKind.current = kind;
    footageInsertionTime.current = at;
    replacingAudio.current = replacement;
    const picker = extraInput.current;
    if (!picker) return;
    picker.accept = kind === "audio" ? "audio/*,video/*" : "video/*,image/*";
    picker.click();
  }
  async function addMedia(files: File[], drop?: MediaDrop, voiceRecording = false) {
    if (!doc) return;
    const projectId = project!.id;
    const kind = mediaKind.current;
    const replacement = drop ? null : replacingAudio.current;
    const insertAt = drop ? undefined : footageInsertionTime.current;
    if (!drop) footageInsertionTime.current = undefined;
    if (replacement && files.length !== 1) {
      replacingAudio.current = null;
      fail(Error("Choose one file to replace this sound."));
      return;
    }
    await run("Adding media", async () => {
      const imported: { source: Source; file: File; url: string }[] = [];
      const startBytes = projectMediaBytes(doc.sources);
      let addedBytes = 0;
      for (const f of await orderRecordings(files)) {
        activeSignal?.throwIfAborted();
        const source = await probe(f);
        if (voiceRecording) source.voiceRecording = true;
        addedBytes += source.bytes ?? 0;
        if (startBytes + addedBytes > PROJECT_MEDIA_BYTES) throw Error(PROJECT_STORAGE_ERROR);
        const track = drop?.track ?? (kind === "audio" ? "audio" : kind === "overlay" ? "overlays" : "segments");
        if (track === "overlays") {
          if (source.kind === "audio") throw Error("Choose a video or image for an overlay.");
          source.libraryRole = "overlay";
        } else if (track === "audio") {
          if (source.kind === "image") throw Error("Choose playable audio or a video for an audio track.");
          source.libraryRole = "audio";
        } else {
          source.primaryFootage = true;
        }
        await saveMedia(source.id, f, source.mime);
        activeSignal?.throwIfAborted();
        imported.push({
          source,
          file: f,
          url: desktop()
            ? mediaURL((await loadMedia(source.id))!)
            : URL.createObjectURL(f),
        });
      }
      const latest = projectRef.current;
      if (!latest || latest.id !== projectId) {
        imported.forEach(({ url }) => {
          if (url.startsWith("blob:")) URL.revokeObjectURL(url);
        });
        return;
      }
      let d = structuredClone(latest.document);
      const footage: Segment[] = [];
      const total = duration(d);
      const placement = Math.min(playhead, total - 0.1);
      let dropTime = drop?.time || 0;
      const next = { ...urlsRef.current };
      const media: { id: string; file: File; mime: string }[] = [];
      for (const { source: s, file: f, url } of imported) {
        media.push({ id: s.id, file: f, mime: s.mime });
        next[s.id] = url;
        const i = d.sources.length;
        d.sources.push(s);
        if (drop) {
          placeSource(d, i, { ...drop, time: dropTime });
          if (drop.track === "segments" && s.kind !== "audio") {
            const inserted = d.segments.findIndex(
              (segment) => segment.sourceIndex === i,
            );
            dropTime = d.segments
              .slice(0, inserted + 1)
              .reduce((sum, segment) => sum + segmentDuration(segment), 0);
          }
          continue;
        }
        if (kind === "clip") {
          if (s.kind === "audio")
            throw Error(
              "Choose a video or image for the main track. Use Audio to add sound.",
            );
          footage.push(newSegment(i, s.kind === "image" ? 3 : s.duration));
        } else if (kind === "audio") {
          if (replacement) {
            const clips = d.audio.filter((clip) => replacement.includes(clip.id));
            if (clips.length !== replacement.length || s.kind === "image")
              throw Error("Choose playable audio to replace this sound.");
            for (const clip of clips) {
              clip.sourceIndex = i;
              delete clip.audioCleanup;
              delete clip.audioCleanupVersion;
              clip.sourceStart = 0;
              clip.end = Math.min(clip.end, clip.start + s.duration / (clip.speed ?? 1));
            }
            continue;
          }
          const lane = Array.from(
            { length: LANE_LIMITS.audio },
            (_, i) => i,
          ).find(
            (l) =>
              !d.audio.some(
                (a) =>
                  a.lane === l &&
                  a.start < placement + s.duration &&
                  a.end > placement,
              ),
          );
          if (lane === undefined)
            throw Error("All audio lanes are occupied at this position.");
          d.audio.push({
            id: crypto.randomUUID(),
            sourceIndex: i,
            start: placement,
            end: Math.min(total, placement + s.duration),
            sourceStart: 0,
            volume: 0.7,
            fadeIn: 0,
            fadeOut: 0,
            lane,
          });
        } else
          d.overlays.push({
            id: crypto.randomUUID(),
            sourceIndex: i,
            start: placement,
            end: Math.min(
              total,
              placement + (s.kind === "image" ? 5 : s.duration),
            ),
            sourceStart: 0,
            x: 0.75,
            y: 0.25,
            width: 0.3,
            opacity: 1,
          });
      }
      if (footage.length) d = insertFootage(d, footage, insertAt);
      validate(d);
      const current = {
        ...projectRef.current!,
        document: d,
        updatedAt: Date.now(),
      };
      setUrls(next);
      persistedProject.current = current;
      change(d, current);
      if (drop?.redirected) revealDroppedLayer(d, drop);
      await saveProject(current);
      const addedIndex = d.sources.length - 1;
      const addedAudio = d.audio.findLast((x) => x.sourceIndex === addedIndex),
        addedOverlay = d.overlays.findLast((x) => x.sourceIndex === addedIndex),
        addedClip = d.segments.findLast((x) => x.sourceIndex === addedIndex);
      if (addedAudio) setSelectedLayer({ track: "audio", id: addedAudio.id });
      else if (addedOverlay)
        setSelectedLayer({ track: "overlays", id: addedOverlay.id });
      else if (addedClip) {
        setSelectedLayer({ track: "segments", id: addedClip.id });
        setSelected(addedClip.id);
      }
      setHighlightedItems(new Set());
      setSelectedText("");
      if (addedAudio || addedOverlay || addedClip)
        selectInspectorFor([addedAudio ? "audio" : addedOverlay ? "overlays" : "segments"]);

      setProjects(await listProjects());
      const backup = syncProject(current, media);
      if (media.some(({ file }) => file.size > SINGLE_UPLOAD_BYTES))
        void backup.catch(fail);
      else await backup;
    });
    replacingAudio.current = null;
  }
  function moveSelectedToOverlay() {
    if (!doc || !canOverlay || busy) return;
    try {
      const ids = selection.map(({ id }) => id);
      const next = makeOverlays(doc, ids, playhead);
      change(next);
      selectTimelineItems(ids, primaryItem, next);
    } catch (e) {
      fail(e);
    }
  }
  function detachClipAudio() {
    const targets = selection.length ? selection : inspectorMedia ? [inspectorMedia] : [];
    if (!doc || !targets.length || busy || targets.some(({ track, id }) => {
      const clip = doc.segments.find((item) => item.id === id);
      return track !== "segments" || !clip || doc.sources[clip.sourceIndex].kind !== "video" ||
        doc.sources[clip.sourceIndex].hasAudio === false;
    })) return;
    try {
      const d = structuredClone(doc);
      const extracted: string[] = [];
      for (const { id } of targets) {
        const clip = d.segments.find((s) => s.id === id)!;
        const start = d.segments
          .slice(0, d.segments.indexOf(clip))
          .reduce((sum, s) => sum + segmentDuration(s), 0);
        const end = start + segmentDuration(clip);
        const lane = Array.from({ length: LANE_LIMITS.audio }, (_, i) => i).find(
          (l) =>
            !d.audio.some((a) => a.lane === l && a.start < end && a.end > start),
        );
        if (lane == null)
          throw Error(
            "All audio tracks are occupied here. Move or trim a sound first.",
          );
        const audio = {
          id: crypto.randomUUID(),
          sourceIndex: clip.sourceIndex,
          audioCleanup: clip.audioCleanup,
          audioCleanupVersion: clip.audioCleanupVersion,
          sourceStart: clip.start,
          start,
          end,
          speed: clip.speed,
          lane,
          volume: clip.volume,
          fadeIn: clip.fadeIn ?? 0,
          fadeOut: clip.fadeOut ?? 0,
        };
        d.audio.push(audio);
        extracted.push(audio.id);
        clip.volume = 0;
      }
      validate(d);
      change(d);
      selectTimelineItems(extracted, extracted.at(-1), d);
    } catch (e) {
      fail(e);
    }
  }
  async function toggleAudioCleanup() {
    const current = projectRef.current;
    if (!current || !canCleanup || operationActive.current) return;
    const selectedIds = new Set(cleanupClips.map((clip) => clip.id));
    if (cleanupApplied) {
      patch((draft) => {
        for (const clip of [...draft.segments, ...draft.overlays, ...draft.audio])
          if (selectedIds.has(clip.id)) {
            delete clip.audioCleanup;
            delete clip.audioCleanupVersion;
          }
      });
      return;
    }
    player.current?.pause();
    setPlaying(false);
    await run("Cleaning audio", async () => {
      const draft = structuredClone(current.document);
      const additions: { id: string; file: File; mime: string }[] = [];
      const nextUrls = { ...urlsRef.current };
      let committed = false;
      try {
        const originals = [...new Set(cleanupClips.map((clip) => draft.sources[clip.sourceIndex]))];
        const cleaned = new Set(draft.sources.filter((source) =>
          source.cleanupVersion === CLEAN_AUDIO_VERSION).map((source) => source.cleanupOf));
        for (const [index, source] of originals.entries()) {
          activeSignal?.throwIfAborted();
          if (!cleaned.has(source.id)) {
            const media = await loadProjectMedia(source);
            const audio = await cleanAudio(media, source.duration, activeSignal);
            if (audio) {
              const id = crypto.randomUUID();
              const file = new File([audio], source.name + ".clean.m4a", { type: audio.type });
              if (draft.sources.length >= 100) throw Error("This project exceeds the editor limits.");
              await saveMedia(id, file, file.type);
              additions.push({ id, file, mime: file.type });
              draft.sources.push({
                id, name: file.name, kind: "audio", mime: file.type, bytes: file.size,
                duration: source.duration, width: 0, height: 0, cleanupOf: source.id,
                cleanupVersion: CLEAN_AUDIO_VERSION,
              });
              nextUrls[id] = mediaURL(desktop() ? (await loadMedia(id))! : file);
              cleaned.add(source.id);
            } else source.hasAudio = false;
          }
          setProgress((index + 1) / originals.length);
        }
        activeSignal?.throwIfAborted();
        if (projectRef.current?.id !== current.id) return;
        if (projectRef.current.document !== current.document)
          throw Error("The edit changed while cleaning audio. Try again.");
        for (const clip of [...draft.segments, ...draft.overlays, ...draft.audio])
          if (selectedIds.has(clip.id) && cleaned.has(draft.sources[clip.sourceIndex].id)) {
            clip.audioCleanup = true;
            clip.audioCleanupVersion = CLEAN_AUDIO_VERSION;
          }
        const count = cleanupClips.filter((clip) => cleaned.has(draft.sources[clip.sourceIndex].id)).length;
        if (!count) throw Error(NO_AUDIO);
        validate(draft);
        const saved = { ...current, document: draft, updatedAt: Date.now() };
        await saveProject(saved);
        committed = true;
        persistedProject.current = saved;
        if (additions.length) setUrls(nextUrls);
        change(draft, saved);
        setProjects(await listProjects());
        await syncProject(saved, additions);
        setNotice(count === cleanupClips.length
          ? uiText("Audio cleaned.")
          : uiText("Audio cleaned. Clips without audio were skipped."));
      } finally {
        if (!committed) {
          for (const { id } of additions) {
            if (nextUrls[id]?.startsWith("blob:")) URL.revokeObjectURL(nextUrls[id]);
            await deleteUnusedMedia(id).catch(() => {});
          }
        }
      }
    });
  }
  async function ensureWords(
    d: Document,
    contextProject: Project | null = projectRef.current,
    allowNoSpeech: boolean | "reference" = false,
    background = false,
    captionScope?: "all" | "voice",
  ) {
    const grant = allowNoSpeech === true ? contextProject?.firstCutTask?.batchGrant : undefined;
    const voiceSources = new Set(captionScope ? voiceCaptionClips(d).map((clip) => clip.sourceIndex) : []);
    const wanted = (source: Source, index: number) =>
      (captionScope !== "voice" && source.kind === "video") || voiceSources.has(index);
    const pending = d.sources.filter((source, index) => wanted(source, index) && !source.transcribed);
    const hasWords = (words: Word[]) => words.some((word) => wanted(d.sources[word.clip], word.clip));
    if (pending.some((source) => source.duration > 900))
      throw Error("AI features support videos up to 15 minutes per source. Trim or split the original first.");
    if (pending.length) warmSpeechDetector();
    if (!pending.length) {
      if (!hasWords(d.words)) {
        if (allowNoSpeech) return d;
        throw Error(NO_AUDIO);
      }
      if (captionScope === "voice" || d.quietCutVersion === QUIET_CUT_VERSION) return d;
      const refreshed = structuredClone(d);
      refreshed.quietCuts = [];
      refreshed.speechRegions = [];
      let complete = true;
      for (let i = 0; i < d.sources.length; i++) {
        const source = d.sources[i];
        if (source.kind !== "video" || !d.words.some((w) => w.clip === i))
          continue;
        setBusy("Checking speech pauses");
        const media = await loadMedia(source.id);
        if (!media) throw Error("Source media is missing.");
        const audio = await extractAudio(media, 0, source.duration);
        activeSignal?.throwIfAborted();
        refreshed.quietCuts.push(
          ...(await quietPauses(
            audio,
            d.words,
            i,
            0,
            (ready, bounds, regions) => {
              recordSpeechRegions(refreshed, i, regions);
              complete &&= ready;
              if (bounds)
                refreshed.wordAudioBounds = {
                  ...refreshed.wordAudioBounds,
                  ...bounds,
                };
            },
          )),
        );
      }
      refreshed.quietCutVersion = complete ? QUIET_CUT_VERSION : 0;
      return refreshed;
    }
    const out = structuredClone(d),
      words: Word[] = [...d.words];
    const saveTranscriptCheckpoint = async () => {
      if (!contextProject) return;
      const checkpoint = {
        ...contextProject,
        document: structuredClone(out),
        updatedAt: Date.now(),
      };
      await saveProject(checkpoint);
      if (!background && projectRef.current?.id === checkpoint.id) {
        persistedProject.current = checkpoint;
        projectRef.current = checkpoint;
        setProject(checkpoint);
        if (cutTask.current?.id !== checkpoint.firstCutTask?.id || !cutTask.current)
          void persistRemoteProject(checkpoint, grant).catch(() => {});
      }
    };
    const wordIds = new Set(words.map((word) => word.id));
    let wordOrdinal = words.length;
    let speechComplete = true;
    const refreshCachedAudio = captionScope !== "voice" && d.quietCutVersion !== QUIET_CUT_VERSION;
    if (refreshCachedAudio) {
      out.quietCuts = [];
      out.speechRegions = [];
    }
    const initialAutoCut = allowNoSpeech === true &&
      contextProject?.firstCutTask?.status === "pending" &&
      contextProject.firstCutTask.autoCut !== false;
    const ahead = new AbortController();
    const speechSignal = activeSignal ? AbortSignal.any([activeSignal, ahead.signal]) : ahead.signal;
    const loading = new Map<number, ReturnType<typeof loadMedia>>();
    const sourceMedia = (index: number) => {
      let pending = loading.get(index);
      if (!pending) {
        pending = loadMedia(d.sources[index].id);
        loading.set(index, pending);
      }
      return pending;
    };
    async function preparePublikSource(index: number) {
      const source = d.sources[index];
      const send = (path: string, body?: unknown) =>
        requestApi(path, body, undefined, grant, source.id, speechSignal);
      const recovery = await send("ai/speech-source/" + source.id);
      if (recovery.pending)
        throw Object.assign(Error("Your existing transcription is being created."), { status: 425 });
      const jobId = recovery.failed ? undefined
        : recovery.id === undefined ? source.speechJob : recovery.id || undefined;
      if (recovery.failed) await send("ai/speech-reset", { sourceId: source.id });
      if (jobId) {
        if (!/^trx_[a-zA-Z0-9_-]{1,160}$/.test(jobId))
          throw Error("EditAI could not read the saved transcription ID.");
        return { jobId };
      }
      const media = await sourceMedia(index);
      if (!media) throw Error("Source media is missing.");
      speechSignal.throwIfAborted();
      const audio = await extractAudio(media, 0, source.duration);
      if (!(await hasAudioSignal(audio))) throw Error(NO_AUDIO);
      const uploadId = await uploadSpeechAudio(audio, send, speechSignal, batchHeaders(grant, source.id));
      speechSignal.throwIfAborted();
      const started = await send("ai/transcription-job", { uploadId, sourceId: source.id, language });
      if (typeof started.id !== "string" || !/^trx_[a-zA-Z0-9_-]{1,160}$/.test(started.id))
        throw Error("EditAI could not read the transcription ID. Retry to recover the existing job.");
      void prepareAudioEvidence(audio).catch(() => {});
      return { jobId: started.id as string, audio };
    }
    const preparing = new Map<number, ReturnType<typeof preparePublikSource>>();
    const prepareSource = (index: number) => {
      let pending = preparing.get(index);
      if (!pending) {
        pending = preparePublikSource(index);
        preparing.set(index, pending);
        void pending.catch(() => {});
      }
      return pending;
    };
    try {
      for (let i = 0; i < d.sources.length; i++) {
        const s = d.sources[i];
        if (!wanted(s, i)) continue;
        const speechApi = (path: string, body?: unknown) =>
          api(path, body, undefined, grant, s.id);
        if (s.transcribed) {
          if (s.kind === "video" && refreshCachedAudio && words.some((word) => word.clip === i)) {
            setBusy("Checking speech pauses");
            const media = await loadMedia(s.id);
            if (!media) throw Error("Source media is missing.");
            const audio = await extractAudio(media, 0, s.duration);
            activeSignal?.throwIfAborted();
            out.quietCuts!.push(
              ...(await quietPauses(
                audio,
                words,
                i,
                0,
                (ready, bounds, regions) => {
                  speechComplete &&= ready;
                  recordSpeechRegions(out, i, regions);
                  if (bounds)
                    out.wordAudioBounds = { ...out.wordAudioBounds, ...bounds };
                },
              )),
            );
          }
          continue;
        }
        setActiveUploadIndex(i);
        const blob = await sourceMedia(i);
        if (!blob) throw Error("Source media is missing.");
        const addWords = (recognized: ReturnType<typeof normalizeTranscript>) => {
          for (const word of recognized) {
            let id = `${i}:${wordOrdinal++}`;
            while (wordIds.has(id)) id = `${i}:${wordOrdinal++}`;
            wordIds.add(id);
            words.push({ ...word, clip: i, id });
          }
        };
        const recognize = (
          reply: Parameters<typeof normalizeTranscript>[0],
          offset = 0,
          length = s.duration,
        ) => {
          const source = allowNoSpeech === "reference" && typeof reply.text === "string" &&
            !isReferenceSpeechWord(reply.text) ? { ...reply, text: "" } : reply;
          const recognized = normalizeTranscript(source, length).filter((word) =>
            allowNoSpeech !== "reference" || isReferenceSpeechWord(word.text));
          requireEditorialWordTiming(recognized);
          return recognized.map((word) => ({
            ...word,
            start: word.start + offset,
            end: word.end + offset,
          }));
        };
        const audioSection = async (start: number, length: number) => {
          const audio = await extractAudio(blob, start, length);
          if (!(await hasAudioSignal(audio))) throw Error(NO_AUDIO);
          return audio;
        };
        const persistTranscript = async () => {
          out.words = [...words];
          if (!contextProject) return;
          await saveTranscriptCheckpoint();
        };
        const automaticCut = initialAutoCut;
        const transcribeSections = async (alignmentJob?: string) => {
          const cursor = alignmentJob
            ? (out.sources[i].speechAlignment?.until ?? 0)
            : 0;
          // A 60-second mono WAV leaves headroom for the multipart body limit.
          // Only retry a size rejection, before the provider accepts any audio.
          let preferredSectionSeconds = alignmentJob && automaticCut ? 30 : 60;
          let sectionSeconds = preferredSectionSeconds;
          let subdivideUntil = 0;
          for (let start = cursor; start < s.duration;) {
            activeSignal?.throwIfAborted();
            setBusy(
              `${alignmentJob ? "Recovering speech timing" : "Transcribing"} · ${s.name} · ${time(start)} / ${time(s.duration)}`,
            );
            const length = Math.min(
              sectionSeconds,
              (subdivideUntil || s.duration) - start,
            );
            let audio: Blob | undefined;
            try {
              audio = await audioSection(start, length);
            } catch (e) {
              if ((e as Error).message !== NO_AUDIO) throw e;
            }
            if (audio) {
              void prepareAudioEvidence(audio).catch(() => {});
              const form = new FormData();
              form.set("file", audio, "audio.wav");
              if (language !== "auto") form.set("language", language);
              if (alignmentJob) {
                form.set("alignmentJob", alignmentJob);
                form.set("sourceId", s.id);
                form.set("offset", String(start));
                form.set("length", String(length));
              }
              try {
                const res = await speechApi("ai/transcribe", form);
                activeSignal?.throwIfAborted();
                addWords(recognize(res, start, length));
              } catch (error) {
                if (error instanceof TranscriptTimingError && length > 5) {
                  subdivideUntil ||= start + length;
                  sectionSeconds = length > 15 ? 15 : 5;
                  continue;
                }
                if (
                  (error as { status?: number }).status === 413 &&
                  sectionSeconds === 60 &&
                  length > 30
                ) {
                  preferredSectionSeconds = sectionSeconds = 30;
                  continue;
                }
                throw error;
              }
              if (s.kind === "video") (out.quietCuts ??= []).push(
                ...(await quietPauses(
                  audio,
                  words,
                  i,
                  start,
                  (ready, bounds, regions) => {
                    recordSpeechRegions(out, i, regions);
                    speechComplete &&= ready;
                    if (bounds)
                      out.wordAudioBounds = { ...out.wordAudioBounds, ...bounds };
                  },
                )),
              );
            }
            if (alignmentJob) {
              out.sources[i].speechAlignment = {
                job: alignmentJob,
                until: start + length,
              };
              await persistTranscript();
            }
            setProgress(
              (i + Math.min(1, (start + length) / s.duration)) / d.sources.length,
            );
            updateCutProgress(
              (i + Math.min(1, (start + length) / s.duration)) / d.sources.length,
              "transcribe",
              d.sources.length,
            );
            start += length;
            if (subdivideUntil && start >= subdivideUntil) {
              subdivideUntil = 0;
              sectionSeconds = preferredSectionSeconds;
            }
          }
        };
        try {
          let evidenceAudio: Blob | undefined;
          const rebuildAcousticEvidence = s.kind === "video" && refreshCachedAudio &&
            (out.sources[i].speechAlignment?.until ?? 0) > 0;
          const sourceWords = () => words
            .filter((word) => word.clip === i)
            .sort((a, b) => a.start - b.start);
          const rebuildSourceAudio = async () => {
            evidenceAudio ??= await audioSection(0, s.duration);
            out.quietCuts = (out.quietCuts ?? []).filter((cut) => cut.clip !== i);
            out.speechRegions = (out.speechRegions ?? []).filter((region) => region.clip !== i);
            out.quietCuts.push(...await quietPauses(
              evidenceAudio, sourceWords(), i, 0, (ready, bounds, regions) => {
                speechComplete &&= ready;
                recordSpeechRegions(out, i, regions);
                if (bounds) out.wordAudioBounds = { ...out.wordAudioBounds, ...bounds };
              },
            ));
          };
          if (
            session.profile.choice === "publik" &&
            out.sources[i].speechAlignment
          ) {
            await transcribeSections(out.sources[i].speechAlignment!.job);
          } else if (session.profile.choice === "publik") {
            setBusy(`Preparing audio · ${s.name}`);
            const { jobId, audio } = await prepareSource(i);
            evidenceAudio = audio;
            preparing.delete(i);
            // Keep at most one additional provider job in flight. IDs and
            // checkpoints still commit in the same source order as before.
            if (automaticCut || allowNoSpeech === "reference") {
              const next = d.sources.findIndex((source, index) =>
                index > i && wanted(source, index) && !source.transcribed && !source.speechAlignment);
              if (next >= 0) void prepareSource(next);
            }
            if (out.sources[i].speechJob !== jobId) {
              // Persist before polling so reopening reuses the accepted paid job.
              out.sources[i].speechJob = jobId;
              await persistTranscript();
            }
            let waitedForReferenceLimit = false;
            for (let attempt = 0; attempt < 460; attempt++) {
              activeSignal?.throwIfAborted();
              setBusy(`Transcribing with publik · ${s.name}`);
              let job;
              try {
                job = await speechApi("ai/transcription-job/" + jobId);
              } catch (error: any) {
                const retryAt = rateLimitRetryAt(error);
                const delay = retryAt === undefined ? Infinity : retryAt - Date.now();
                if (allowNoSpeech === "reference" && !waitedForReferenceLimit && attempt < 459 && delay <= 45000) {
                  // Keep this saved job. Retrying its read does not submit new audio.
                  waitedForReferenceLimit = true;
                  setBusy("Waiting for the transcription limit to reset");
                  await waitForTranscription(Math.max(0, delay) + 250, activeSignal);
                  continue;
                }
                if (error?.status === 410) error.status = 503;
                throw error;
              }
              if (job.status === "completed") {
                evidenceAudio ??= await audioSection(0, s.duration);
                try {
                  addWords(recognize(job));
                  if (s.kind === "video") (out.quietCuts ??= []).push(
                    ...(await quietPauses(
                      evidenceAudio,
                      words,
                      i,
                      0,
                      (ready, bounds, regions) => {
                        recordSpeechRegions(out, i, regions);
                        speechComplete &&= ready;
                        if (bounds)
                          out.wordAudioBounds = {
                            ...out.wordAudioBounds,
                            ...bounds,
                          };
                      },
                    )),
                  );
                } catch (e) {
                  if (!(e instanceof TranscriptTimingError)) throw e;
                  out.sources[i].speechAlignment = { job: jobId!, until: 0 };
                  await persistTranscript();
                  await transcribeSections(jobId);
                }
                break;
              }
              if (job.status === "failed")
                throw Error("Transcription failed. Your original video is saved.");
              if (typeof job.status !== "string" || !job.status)
                throw Error("EditAI could not read the transcription status. Try reopening the edit.");
              if (attempt === 459)
                throw Object.assign(Error("Transcription is still running."), { status: 425 });
              setProgress(
                (i + (Number(job.progress) || 0) / 100) / d.sources.length,
              );
              // Provider progress is advisory and can reset on retries. Only completed
              // sources count toward the whole task; no fabricated time estimate.
              updateCutProgress(
                i / d.sources.length,
                "transcribe",
                d.sources.length,
              );
              const pollDelay = allowNoSpeech === "reference"
                ? Math.min(2400, 900 + attempt * 300)
                : attempt < 6 ? 500 : attempt < 20 ? 1000 : 2000;
              await waitForTranscription(pollDelay, activeSignal);
            }
          } else {
            await transcribeSections();
          }
          if (rebuildAcousticEvidence && sourceWords().length) await rebuildSourceAudio();
          if (automaticCut && speechComplete) {
            const windows = speechRecoveryWindows(
              s.duration,
              sourceWords(),
              (out.speechRegions ?? []).filter((region) => region.clip === i),
            );
            let changed = false;
            for (const window of windows) {
              activeSignal?.throwIfAborted();
              const length = window.end - window.start;
              setBusy(`Checking missed speech · ${s.name}`);
              try {
                const audio = await audioSection(window.start, length);
                const form = new FormData();
                form.set("file", audio, "audio.wav");
                if (language !== "auto") form.set("language", language);
                const alignmentJob = out.sources[i].speechJob;
                if (alignmentJob || grant) {
                  if (alignmentJob) form.set("alignmentJob", alignmentJob);
                  form.set("sourceId", s.id);
                  form.set("gapRecovery", "1");
                  form.set("offset", String(window.start));
                  form.set("length", String(length));
                }
                const reply = await speechApi("ai/transcribe", form);
                activeSignal?.throwIfAborted();
                const recovered = recognize(reply, window.start, length);
                const stretched = window.stretched;
                if (stretched) {
                  const retimed = recovered.find((word) =>
                    word.text.toLowerCase() === stretched.text.toLowerCase() &&
                    word.start >= window.gap.start - 0.08 &&
                    word.start <= stretched.end + 0.35);
                  if (!retimed) continue;
                  const old = words.indexOf(stretched as Word);
                  if (old < 0) continue;
                  words[old] = { ...words[old], start: retimed.start, end: retimed.end };
                  changed = true;
                }
                const added = recoveredSpeechWords(recovered, sourceWords(), window.gap);
                if (added.length) {
                  addWords(added);
                  changed = true;
                }
              } catch (error) {
                if (!(error instanceof TranscriptTimingError) && errorMessage(error) !== NO_AUDIO)
                  throw error;
              }
            }
            if (changed) await rebuildSourceAudio();
          }
          out.sources[i].transcribed = true;
          updateCutProgress(
            (i + 1) / d.sources.length,
            "transcribe",
            d.sources.length,
          );
        } catch (e) {
          if (errorMessage(e) === NO_AUDIO) {
            out.sources[i].transcribed = true;
            continue;
          }
          throw e;
        } finally {
          loading.delete(i);
          preparing.delete(i);
        }
      }
    } finally {
      ahead.abort();
      await Promise.allSettled(preparing.values());
    }
    words.sort((a, b) => a.clip - b.clip || a.start - b.start);
    out.words = words;
    if (captionScope !== "voice") out.quietCutVersion = speechComplete ? QUIET_CUT_VERSION : 0;
    await saveTranscriptCheckpoint();
    if (!hasWords(words) && !allowNoSpeech) throw Error(NO_AUDIO);
    return out;
  }
  async function transcribe() {
    if (!doc) return;
    await run("Preparing speech recognition", async () => {
      const d = await ensureWords(
        doc,
        temporaryTool.current ? null : projectRef.current,
      );
      change(d);
      setNotice(uiText("Transcript ready."));
    });
  }
  async function analyze() {
    if (!doc) return;
    await run("Preparing video analysis", async () => {
      const d = await ensureWords(
        doc,
        temporaryTool.current ? null : projectRef.current,
      );
      change(d);
      setBusy("Finding your main point and highlights");
      setSummary(
        await api("ai/summary", {
          words: d.words,
          responseLanguage: effectiveLanguage,
        }),
      );
    });
  }
  async function generateCaptions() {
    if (!doc) return;
    await run("Preparing captions", async () => {
      change(captions(await ensureWords(doc, projectRef.current, false, false, "all"), doc.captionFormat));
      setTool("captions");
      trackUsage({ event: "captions_generated" });
    });
  }
  const draftPrompt = appendPrompt(prompt, livePrompt);
  function addDictation(text: string) {
    cancelPromptCaret();
    promptRecall.current = null;
    setPrompt((draft) => appendPrompt(draft, text));
    setLivePrompt("");
  }
  function stopDictation() {
    setDictationVersion((version) => version + 1);
    setLivePrompt("");
  }
  async function transcribeShortAudio(
    file: File,
    signal: AbortSignal,
    saved?: { id?: string },
    spokenLanguage = language,
  ) {
    if (!session?.profile.consent)
      throw Error("Allow AI processing in Settings before sending audio.");
    if (!(await hasAudioSignal(file))) throw Error("No speech detected in this recording.");
    signal.throwIfAborted();
    const speechApi = (path: string, body?: unknown) =>
      requestApi(path, body, undefined, undefined, undefined, signal);
    let transcript: Parameters<typeof normalizeTranscript>[0] | undefined;
    if (session.profile.choice === "publik") {
      let jobId = saved?.id;
      if (!jobId) {
        const uploadId = await uploadSpeechAudio(file, speechApi, signal);
        const started = await speechApi("ai/transcription-job", {
          uploadId,
          sourceId: crypto.randomUUID(),
          language: spokenLanguage,
        });
        if (typeof started.id !== "string" || !/^trx_[a-zA-Z0-9_-]{1,160}$/.test(started.id))
          throw Error("EditAI could not read the transcription ID.");
        jobId = started.id;
        if (saved) saved.id = jobId;
      }
      const deadline = Date.now() + 120000;
      let pollDelay = saved ? 1000 : 400;
      while (Date.now() < deadline) {
        const job = await speechApi("ai/transcription-job/" + jobId);
        if (job.status === "completed") {
          transcript = job;
          break;
        }
        if (job.status === "failed") throw Error("Transcription failed.");
        if (typeof job.status !== "string" || !job.status)
          throw Error("EditAI could not read the transcription status.");
        await waitForTranscription(pollDelay, signal);
        pollDelay = Math.min(1500, pollDelay * 2);
      }
    } else {
      const form = new FormData();
      form.set("file", file);
      if (validLanguage(spokenLanguage)) form.set("language", spokenLanguage);
      transcript = await speechApi("ai/transcribe", form);
    }
    if (!transcript) throw Error("Transcription is still running.");
    return transcript;
  }
  async function dictatePrompt(file: File, signal: AbortSignal) {
    const transcript = await transcribeShortAudio(file, signal);
    const cleanText = (value: unknown) => typeof value === "string" ? value.trim() : "";
    const segments = Array.isArray(transcript.segments) ? transcript.segments : [];
    const words = Array.isArray(transcript.words) ? transcript.words : [];
    const line =
      cleanText(transcript.text) ||
      segments.map((segment) => cleanText(segment?.text)).filter(Boolean).join(" ") ||
      words.map((word) => cleanText(word?.word ?? word?.text)).filter(Boolean).join(" ");
    if (!line) throw Error("No speech detected in this recording.");
    signal.throwIfAborted();
    addDictation(line);
  }
  async function cutChatPauses(d: Document, start: number, end: number) {
    const cuts: { clip: number; start: number; end: number; segmentId: string }[] = [];
    let verifiedClips = 0;
    for (const segment of d.segments.slice(start, end)) {
      activeSignal?.throwIfAborted();
      const source = d.sources[segment.sourceIndex];
      if (source.kind !== "video" || source.hasAudio === false || segment.volume === 0) continue;
      setBusy(`Checking speech pauses · ${source.name}`);
      const media = await loadMedia(source.id);
      if (!media) throw Error("Source media is missing.");
      let audio;
      try {
        audio = await extractAudio(media, segment.start, segment.end - segment.start);
      } catch (error) {
        if (errorMessage(error) === NO_AUDIO) continue;
        throw error;
      }
      let hasSpeech = false;
      const words = d.words.filter((word) => word.clip === segment.sourceIndex &&
        word.start < segment.end && word.end > segment.start);
      const ranges = await quietPauses(audio, words, segment.sourceIndex, segment.start,
        (complete, _bounds, regions) => {
          hasSpeech = complete && Boolean(regions?.length || words.some((word) => !isNonSpeechMarker(word.text)));
        }, true);
      if (!hasSpeech) continue;
      verifiedClips++;
      // Keep a clip with no verified speech intact, including intentional B-roll.
      for (const range of ranges)
        cuts.push({ ...range, segmentId: segment.id });
    }
    activeSignal?.throwIfAborted();
    return {
      document: cuts.length ? applyCuts(d, cuts) : d,
      message: cuts.length ? "Removed the measured pauses from the requested clips."
        : verifiedClips ? "I found no long pauses to trim in the requested clips."
        : "I found no verifiable speech pauses in the requested clips.",
    };
  }
  function clearReference() {
    referenceRequest.current = null;
    setReference(null);
    setReferenceLoad(null);
  }
  async function attachReference(file: File, owner: string) {
    const request = Symbol();
    referenceRequest.current = request;
    const name = file.name.slice(0, 255);
    setReference(null);
    setReferenceLoad({ name });
    promptField.current?.focus();
    const isCurrent = () => referenceRequest.current === request && projectRef.current?.id === owner;
    try {
      const next = await makeReference(file);
      if (!isCurrent()) return;
      setReference(next);
      setReferenceLoad(null);
    } catch (error) {
      if (isCurrent()) setReferenceLoad({ name, error: errorMessage(error) });
    } finally {
      if (isCurrent()) referenceRequest.current = null;
    }
  }
  async function sendChat(choice?: string) {
    if (!doc || referenceRequest.current || (!choice && !draftPrompt.trim() && !reference) || operationActive.current)
      return;
    const initiatingProject = projectRef.current;
    if (!initiatingProject) return;
    const draft = choice ?? draftPrompt;
    const message = draft.trim() || "Match this reference’s style";
    const requestPrompt = draft.trim() || defaultReferenceRequest;
    if (requestPrompt.length > 2000) {
      fail(Error("Enter a message up to 2,000 characters."));
      return;
    }
    const outgoing = { role: "user" as const, text: message };
    await run(
      "EditAI is working",
      async () => {
        if (cropping) closeCrop();
        promptRecall.current = null;
        stopDictation();
        setPrompt(choice ? draftPrompt : "");
        setMessages((m) => [...m, outgoing]);
        try {
          const replyLanguage = validLanguage(language)
            ? language
            : mostUsedLanguage(
                [...JSON.parse(languageEvidence), draft.trim()],
                chatLanguageUsage.owner === languageOwner ? chatLanguageUsage.scores : {},
              );
          if (draft.trim()) rememberLanguageUse(draft.trim());
          const finishChatEdit = async (d: Document, message: string) => {
            const current = projectRef.current;
            activeSignal?.throwIfAborted();
            if (current?.id !== initiatingProject.id)
              throw Error("Reopen the original edit before sending this message again.");
            if (d !== current.document && d !== doc) {
              fitLayers(d, current.document);
              if (JSON.stringify(d) !== JSON.stringify(current.document)) {
                const saved = { ...current, document: d, updatedAt: Date.now() };
                await saveProject(saved);
                change(d, saved);
                persistedProject.current = saved;
                void persistRemoteProject(saved).catch(() => {});
                await listProjects().then(setProjects).catch(fail);
              }
            }
            if (backgroundRequested.current)
              setNotice(
                uiText("EditAI finished. Your changes are saved in Edits."),
              );
            setMessages((m) => [...m, { role: "assistant", text: message }]);
          };
          const pauseScope = !reference ? pauseCutScope(requestPrompt, doc.segments.length) : undefined;
          if (pauseScope) {
            const result = await cutChatPauses(doc, pauseScope.start, pauseScope.end);
            await finishChatEdit(result.document, result.message);
            return;
          }
          if (!reference && asksForAutomaticCut(requestPrompt)) {
            const transcribed = await ensureWords(doc, initiatingProject, "reference");
            const videoWords = transcribed.words.filter((word) => transcribed.sources[word.clip].kind === "video");
            if (!videoWords.some((word) => !isNonSpeechMarker(word.text))) {
              await finishChatEdit(transcribed, "I found no spoken takes to auto-cut.");
              return;
            }
            requireAudioAnalysis(transcribed, QUIET_CUT_VERSION);
            setBusy("EditAI is creating your cut");
            const plan = await api("ai/edit", { words: videoWords });
            await finishChatEdit(applyAutomaticCuts(transcribed, [
              ...planCuts(transcribed, plan), ...(transcribed.quietCuts || []),
            ]), "Applied Auto Cut to tighten the edit.");
            return;
          }
          // Reference pacing needs source words before planning cuts; reuse cached
          // jobs/transcripts. Silent target footage can still receive a visual match.
          let context = doc;
          const voiceOnly = requestsVoiceCaptions(requestPrompt);
          const hasRecording = voiceCaptionClips(doc).length > 0;
          const captionRequest = requestsSpeechCaptions(requestPrompt) && hasRecording &&
            !/\b(?:future|later|placeholders?|script)\b/i.test(requestPrompt);
          if (voiceOnly && captionRequest && !reference &&
              !/\b(?:cut|trim|style|format|color|font|animate|position|translate)\b/i.test(requestPrompt)) {
            const transcribed = await ensureWords(doc, initiatingProject, "reference", false, "voice");
            const next = captions(transcribed, doc.captionFormat, true);
            if (!next.texts.some((layer) => layer.anchor?.audioSourceId)) {
              await finishChatEdit(transcribed, "I couldn’t detect speech in the voice recordings on your timeline.");
            } else {
              await finishChatEdit(next, "Added captions to the voice recordings on your timeline.");
            }
            return;
          }
          const hasManualText = doc.texts.some((layer) => !isCaptionLayer(layer) && layer.text.trim());
          const knownTextOnly = isTextTemplateRequest(requestPrompt) ||
            (hasManualText && requestsExistingTextStyle(requestPrompt));
          if (captionRequest) {
            context = await ensureWords(doc, initiatingProject, "reference", false, voiceOnly ? "voice" : "all");
          } else if ((reference || needsCutEvidence(requestPrompt)) &&
              !knownTextOnly && !explicitlyNoSpeech(requestPrompt) &&
              doc.segments.some(({ sourceIndex }) => {
                const source = doc.sources[sourceIndex];
                return source.kind === "video" && !source.transcribed;
              })) {
            context = await ensureWords(doc, initiatingProject, "reference");
          }
          const hasSpeech = !explicitlyNoSpeech(requestPrompt) && context.words.some((word) => {
            if (!isReferenceSpeechWord(word.text) || isNonSpeechMarker(word.text)) return false;
            const midpoint = (word.start + word.end) / 2;
            return context.segments.some((segment) => segment.sourceIndex === word.clip &&
              midpoint >= segment.start && midpoint < segment.end) ||
              (captionRequest && voiceCaptionClips(context).some((clip) => clip.sourceIndex === word.clip &&
                midpoint >= clip.sourceStart && midpoint < clip.sourceStart + (clip.end - clip.start) * (clip.speed ?? 1)));
          });
          const sourceDurations = context.sources.map((s) => s.duration);
          const referenceSequenceV1 = reference?.kind === "video" &&
            context.segments.every((clip) => context.sources[clip.sourceIndex]?.kind === "video") &&
            canAssembleReference(context, sourceDurations);
          const textMode = reference && referenceTextMode(requestPrompt, hasSpeech, hasManualText, referenceSequenceV1);
          const referenceTextTemplate = textMode === "template";
          if (referenceTextTemplate) setBusy("Matching reference text layout");
          else if (textMode === "restyle") setBusy("Matching your text to the reference");
          else if (reference) setBusy("Matching reference text and pacing");
          const { speechAudio, ...referenceEvidence } = reference ?? {};
          let referenceTranscript: ReturnType<typeof normalizeTranscript> | undefined;
          const useReferenceMedia = reference?.kind === "video" && session?.profile.consent &&
            !textMode && !knownTextOnly;
          if (useReferenceMedia && reference.duration && speechAudio && activeSignal) {
            const saved = referenceSpeech.current.get(reference) ?? {};
            referenceSpeech.current.set(reference, saved);
            if (!saved.words) {
              setBusy("Reading the reference speech");
              try {
                const transcript = await transcribeShortAudio(speechAudio, activeSignal, saved, "auto");
                saved.words = normalizeTranscript(transcript, reference.duration)
                  .filter((word) => isReferenceSpeechWord(word.text)).slice(0, 600);
              } catch {
                activeSignal.throwIfAborted();
              }
            }
            referenceTranscript = saved.words;
          }
          const payload = {
            mode: "chat",
            captionPhrasesV1: true,
            referenceLayoutV1: true,
            referenceSequenceV1: referenceSequenceV1 && !textMode,
            referenceTextMotionV1: true,
            mutedPrimaryClipV1: true,
            wordTextEffectsV1: true,
            referenceBoxesV1: true,
            referenceTextTemplate,
            referenceTextMode: textMode || undefined,
            prompt: requestPrompt,
            responseLanguage: replyLanguage,
            messages: messages.slice(-10).map((entry) => ({
              ...entry,
              text: entry.text.slice(0, 2000),
            })),
            document: {
              ...context,
              words: textMode ? [] : context.words.filter((word) =>
                captionRequest || context.sources[word.clip].kind === "video"),
              speechRegions: undefined,
              segments: context.segments.map((s) => ({
                ...s,
                source: s.sourceIndex,
              })),
              overlays: doc.overlays.map((o) => ({
                start: o.start,
                centerX: o.x,
                centerY: o.y,
                width: o.width,
                segment: {
                  id: o.id,
                  source: o.sourceIndex,
                  start: o.sourceStart,
                  end: o.sourceStart + (o.end - o.start) * (o.speed ?? 1),
                  speed: o.speed ?? 1,
                  volume: o.volume ?? 0,
                  appearance: o.appearance,
                },
              })),
              audioClips: doc.audio.map((a) => ({
                start: a.start,
                lane: a.lane,
                fadeIn: a.fadeIn,
                fadeOut: a.fadeOut,
                isMuted: a.muted ?? false,
                segment: {
                  id: a.id,
                  source: a.sourceIndex,
                  start: a.sourceStart,
                  end: a.sourceStart + (a.end - a.start) * (a.speed ?? 1),
                  speed: a.speed ?? 1,
                  volume: a.volume,
                },
              })),
            },
            sources: doc.sources.map((s) => ({
              name: s.name,
              isAudioOnly: s.kind === "audio",
            })),
            sourceDurations,
            selectedClipID:
              selectedLayer?.track !== "texts"
                ? selectedLayer?.id || selected
                : selected,
            selectedCaptionID: selectedText || null,
            playhead,
            captionFormat: doc.captionFormat,
            supportedOperations,
            reference: reference ? referenceEvidence : reference,
            ...(referenceTranscript?.length ? { referenceTranscript } : {}),
          };
          const previewSources = useReferenceMedia
            ? context.sources.flatMap((source, index) => {
                const url = urlsRef.current[source.id];
                return source.kind === "video" && url
                  ? [{ source: index, url, duration: source.duration }]
                  : [];
              })
            : [];
          const previewBudget = previewSources.length
            ? Math.min(400_000, 2_050_000 - new TextEncoder().encode(JSON.stringify(payload)).length)
            : 0;
          if (previewBudget >= 16_000) setBusy("Comparing footage previews");
          const sourcePreviews = await collectSourcePreviews(previewSources, previewBudget, activeSignal);
          activeSignal?.throwIfAborted();
          if (reference && sourcePreviews.length) setBusy("Matching footage to reference");
          const reply = await api("ai/chat", {
            ...payload,
            ...(sourcePreviews.length ? { sourcePreviews } : {}),
          });
          activeSignal?.throwIfAborted();
          if (typeof reply.message !== "string" || !reply.message.trim() ||
              !Array.isArray(reply.operations) ||
              reply.operations.some((op: unknown) => !op || typeof op !== "object"))
            throw Error("Eva’s reply could not be read. Send your message again.");
          if (textMode && (reply.generateCaptions || reply.captionFormat ||
            reply.captionStyleCycle?.length || reply.captionPhrases?.length)) {
            throw Error("Eva couldn’t match the reference text in this reply. Try sending the reference again.");
          }
          let d = context;
          const styleCycle = reference ? reply.captionStyleCycle : undefined;
          const usesStyleCycle = styleCycle?.length > 0;
          const generateSpeechCaptions = reply.generateCaptions || reply.captionFormat;
          if (generateSpeechCaptions)
            d = await ensureWords(d, initiatingProject, false, false, voiceOnly ? "voice" : "all");
          if (reply.referenceSequence != null) {
            if (!payload.referenceSequenceV1)
              throw Error("Eva returned a footage sequence for a text-only or existing edit.");
            d = assembleReference(d, reply.referenceSequence);
          }
          if (generateSpeechCaptions && !usesStyleCycle)
            d = captions(d, reply.captionFormat || d.captionFormat, voiceOnly);
          const fittedBoxes = new Set<string>();
          const boxContext = reference
            ? await prepareReferenceBoxes(reply.operations)
            : null;
          if (reply.operations.length)
            d = applyOperations(
              d,
              reply.operations,
              boxContext
                ? (layer, box, result) => {
                    const { width, height } = canvasSize(result);
                    fittedBoxes.add(layer.id);
                    return calibratedReferenceBox(
                      boxContext, layer, box, width, height,
                      reference?.textObservations,
                    );
                  }
                : undefined,
            );
          if (usesStyleCycle) {
            // Regenerate against the final segments. Cutting prebuilt caption spans
            // can split a word into two layers and advance the cycle twice.
            d = applyCaptionStyleCycle(
              captions(d, reply.captionFormat, voiceOnly),
              styleCycle,
            );
          } else if (!voiceOnly && (reply.generateCaptions || reply.captionFormat)) {
            d = referenceCaptionPhrases(d, reply.captionPhrases);
          }
          if (reference) {
            const { width, height } = canvasSize(d);
            const layouts = usesStyleCycle
              ? reply.referenceLayouts?.filter(
                  (layout: { scope: string }) => layout.scope !== "captions",
                )
              : reply.referenceLayouts;
            d = await calibrateReferenceText(
              context,
              d,
              layouts,
              width,
              height,
              reference.textObservations,
              fittedBoxes,
            );
          }
          if (reference?.safePlacement) {
            const { width, height } = canvasSize(d);
            const result = await protectReferenceText(
              context, d, width, height, fittedBoxes,
            );
            d = result.document;
          }
          await finishChatEdit(d, reply.message);
        } catch (error) {
          setMessages((m) => m.filter((entry) => entry !== outgoing));
          if (!choice) setPrompt((value) => value || draft);
          throw error;
        }
      },
      "chat",
    );
  }
  async function exportVideo() {
    const preview = player.current;
    const current = projectRef.current;
    const owner = remoteOwner.current;
    if (!preview || !current) return;
    setExportOpen(false);
    await run(
      desktop() ? "Rendering your video locally" : "Rendering your video",
      async () => {
        const latest = projectRef.current;
        if (latest?.id !== current.id || owner !== remoteOwner.current) return;
        const signal = abort.current!.signal;
        await saveProject({ ...latest, updatedAt: Date.now() }, owner);
        signal.throwIfAborted();
        let b: Blob | undefined;
        try {
          b = await preview.export(
            structuredClone(latest.document), fps, setProgress, signal,
            (source) => loadProjectMedia(source, signal),
          );
        } catch (error) {
          if (!signal.aborted) trackUsage({ event: "export_failed" });
          if (error instanceof TypeError && /fetch|load failed/i.test(error.message))
            throw Error("A media read was interrupted during export. Your edit is saved. Reopen the edit and try again.");
          throw error;
        }
        signal.throwIfAborted();
        if (b) download(b, latest.title + ".mp4");
        trackUsage({ event: "export_succeeded" });
        await clearNewProjectBadge(latest).catch(() => {});
        setNotice(
          desktop()
            ? "MP4 exported to Downloads. Your editable project is saved."
            : "MP4 exported. Your editable project is saved.",
        );
      },
    );
    setPlaying(false);
  }
  function download(b: Blob, name: string) {
    const u = URL.createObjectURL(b),
      a = document.createElement("a");
    a.href = u;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 30000);
  }
  async function downloadToolReport() {
    if (reportDownloading || !project) return;
    const { sources, words } = project.document;
    const result =
      screen === "analysis" && summary
        ? { kind: "analysis" as const, analysis: summary }
        : screen === "transcript" && words.length
          ? { kind: "transcript" as const, words }
          : null;
    if (!result) return;
    const title = uiText(
      result.kind === "analysis" ? "Video analysis" : "Video transcript",
    );
    const names = sources.map(({ name }) => name);
    const fileStem = (names.length === 1 ? names[0].replace(/\.[^.]+$/, "") : project.title)
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
      .trim()
      .slice(0, 120);
    setReportDownloading(true);
    try {
      const { makeToolPdf } = await import("@/lib/editor/tool-pdf");
      download(
        await makeToolPdf({ ...result, title, sources: names }),
        `${fileStem || "EditAI"} - ${title}.pdf`,
      );
    } catch (error) {
      fail(error);
    } finally {
      setReportDownloading(false);
    }
  }
  async function chooseConsent(allow: boolean) {
    setConsentSaving(true);
    setConsentError("");
    try {
      await api("consent", { allow });
      setConsent(allow);
      setSession((current: any) => ({
        ...current,
        profile: { ...current.profile, consent: allow, consentDecided: true },
      }));
    } catch (e: any) {
      setConsentError(e.message);
    } finally {
      setConsentSaving(false);
    }
  }
  function startRename(p: Project) {
    setRenameTitle(p.title);
    setRenameError("");
    setRenaming(p);
  }
  async function renameProject() {
    if (!renaming || renameSaving || !renameTitle.trim()) return;
    setRenameSaving(true);
    setRenameError("");
    const working =
      projectRef.current?.id === renaming.id ? projectRef.current : null;
    const updated = {
      ...(working || renaming),
      title: renameTitle.trim(),
      updatedAt: Date.now(),
    };
    try {
      const needsSync = working && working !== persistedProject.current;
      if (!needsSync) {
        try {
          const result = await api(
            "projects/" + updated.id,
            { title: updated.title },
            "PATCH",
          );
          updated.updatedAt = result.updatedAt;
        } catch (e: any) {
          if (e.status !== 404) throw e;
          await syncProject(updated, []);
        }
      } else {
        await syncProject(updated, []);
      }
      await saveProject(updated);
      if (working) {
        persistedProject.current = updated;
        setProject(updated);
      }
      setProjects(await listProjects());
      setRenaming(null);
    } catch (e: any) {
      setRenameError(e.message);
    } finally {
      setRenameSaving(false);
    }
  }
  function toggleSelectedEdit(id: string) {
    setSelectedEdits((previous) => {
      if (!previous) return previous;
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  async function removeProjects() {
    const deleted = new Set<string>();
    const failed: Project[] = [];
    let firstError: unknown;
    const owner = projectsOwner;
    // Both stores clean up unreferenced media. Delete one project at a time
    // so each cleanup sees the current set of projects sharing its sources.
    for (const item of deletingProjects) {
      try {
        await api("projects/" + item.id, undefined, "DELETE");
        await deleteProject(item.id, owner);
        deleted.add(item.id);
      } catch (error) {
        firstError ??= error;
        failed.push(item);
      }
    }
    if (projectRef.current && deleted.has(projectRef.current.id))
      setProject(null);
    setProjects((items) => items.filter(({ id }) => !deleted.has(id)));
    setSelectedEdits((items) =>
      items && new Set([...items].filter((id) => !deleted.has(id))),
    );
    setDeletingProjects(failed);
    if (failed.length) throw Error(errorMessage(firstError));
  }
  const nav = async (s: Screen) => {
    if (!(await settingsSave.flush())) return;
    if ((screen === "analysis" || screen === "transcript") && s !== screen) {
      if (!(await confirmToolExit())) return;
      await discardTool();
    }
    if (
      screen === "record" &&
      recordingDirty.current &&
      s !== "record" &&
      !confirm(uiText("Discard your recorded takes and leave the recorder?"))
    )
      return;
    player.current?.pause();
    setPlaying(false);
    if (screen === "editor" && s !== "editor" && projectRef.current) {
      if (chatOperation.current) backgroundRequested.current = true;
      const current = projectRef.current;
      const saved = { ...current, updatedAt: Date.now() };
      try {
        await saveProject(saved);
        persistedProject.current = current;
        setProjects(await listProjects());
        void api("projects", {
          id: saved.id,
          title: saved.title,
          document: saved.document,
        }).catch(() => {});
      } catch (e) {
        fail(e);
        return;
      }
    }
    stayedOnUpload.current = false;
    if (s !== "library") setSelectedEdits(null);
    setScreen(s);
    if (s === "settings") void settingsSave.flush();
    setMenu(false);
  };
  useEffect(() => {
    if (!aiBusy || backgroundAI || !temporaryTool.current) return;
    const leave = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) {
        event.preventDefault();
        void nav("home");
      }
    };
    window.addEventListener("keydown", leave);
    return () => window.removeEventListener("keydown", leave);
  }, [aiBusy, backgroundAI, screen, exitPreference]);
  const accountGate = pending ? (
    <section className="studio-loading" role="status" aria-live="polite">
      <EditAIMascot size={124} greeting interactive={false} />
      <h2>{uiText("Opening your studio…")}</h2>
    </section>
  ) : (
    <StudioAccount
      title={gateScreen?.title || "Sign in with publik"}
      signIn={
        !gateError && gateScreen?.id === "sign_in" && Boolean(session?.claimURL)
      }
    >
      {gateError ? (
        <>
          <p role="alert">{uiText(gateError)}</p>
          <Button
            onClick={() => {
              setPending(true);
              void refresh();
            }}
          >
            {uiText("Retry")}
          </Button>
        </>
      ) : (
        <>
          {["choose", "remembered"].includes(gateScreen?.id) && (
            <p>{gateScreen.body}</p>
          )}
          {gateScreen?.buttons?.map(
            (button: { action: string; label: string }, index: number) => (
              <Button
                key={button.action}
                secondary={index > 0}
                disabled={button.action === "sign_in" && !session?.claimURL}
                onClick={() => void choose(button.action)}
              >
                {button.label}
              </Button>
            ),
          )}
          {gateScreen?.id === "sign_in" && !session?.claimURL && (
            <Button onClick={() => void refresh()}>{uiText("Retry")}</Button>
          )}
        </>
      )}
      {authPurpose && (
        <p role="status">
          {authPurpose === "sign_in"
            ? uiText(
                "Finish signing in in the Publik window, then return here.",
              )
            : uiText(
                "Finish connecting your plan in the Publik window, then return here.",
              )}
        </p>
      )}
      {blockedAuthURL && (
        <a href={blockedAuthURL} target="_blank" rel="noreferrer">
          {uiText("Open Publik sign-in")}
        </a>
      )}
    </StudioAccount>
  );
  const temporaryProcessing =
    !!temporaryTool.current ||
    (!!busy && ["analysis", "transcript"].includes(purpose.current));
  const processingFile = busy.includes(" · ")
    ? busy.slice(busy.indexOf(" · ") + 3)
    : temporaryTool.current?.document.sources[0]?.name;
  const processingTitle = temporaryTool.current
    ? uiText(screen === "analysis" ? "Analyzing video" : "Transcribing video")
    : uiText(busy.split(" · ")[0]);
  const cutCompleteNotice =
    [
      "Your first cut is ready.",
      "Your cut and captions are ready.",
      "Your captions are ready.",
      "Your footage is ready.",
      "No speech detected. Your original footage is saved.",
    ].some((message) => notice === message || notice === uiText(message)) &&
    firstCutTarget.current?.project.firstCutTask?.status === "complete";
  const busyUI = aiBusy && !chatWorking && !firstCut && !backgroundAI && (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && temporaryTool.current)
          void nav("home");
      }}
    >
      <div
        className="modal progress-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="processing-title"
      >
        <EditAIMascot working size={112} />
        <h2 id="processing-title">{processingTitle}</h2>
        {processingFile && (
          <p className="processing-filename">{processingFile}</p>
        )}
        <div
          className="processing-progress"
          role="progressbar"
          aria-label={uiText("Loading")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress > 0 ? Math.round(progress * 100) : undefined}
        >
          <span
            className={progress > 0 ? "" : "indeterminate"}
            style={{
              width: progress > 0 ? `${Math.min(100, progress * 100)}%` : "40%",
            }}
          />
        </div>
        <span>
          {progress > 0 ? Math.round(progress * 100) + "%" : uiText("Loading")}
        </span>
        {!temporaryProcessing && (
          <Button
            secondary
            onClick={() => {
              player.current?.pause();
              setPlaying(false);
              backgroundRequested.current = true;
              setBackgroundAI(true);
              setScreen("home");
            }}
          >
            {uiText("Continue in background")}
          </Button>
        )}
        <Button
          secondary
          onClick={() => {
            abort.current?.abort();
            cancelFFmpeg();
            setNotice(uiText("Cancelling the current media operation…"));
          }}
        >
          {uiText("Cancel media processing")}
        </Button>
        {batchItemAbort.current && (
          <Button secondary onClick={cancelActiveBatchItem}>
            {uiText("Cancel this edit")}
          </Button>
        )}
      </div>
    </div>
  );
  const resumableProject =
    screen === "home" && !busy
      ? projects.find(
          (item) =>
            item.firstCutTask?.status === "pending" ||
            item.firstCutTask?.status === "failed",
        )
      : undefined;
  return (
    <AppThemeContext.Provider value={appTheme}>
      <input
        ref={input}
        type="file"
        accept="video/*,.mov,.mp4,.webm"
        multiple
        hidden
        onChange={(e) => {
          void importFiles(Array.from(e.target.files || []), purpose.current);
          e.target.value = "";
        }}
      />
      <input
        ref={extraInput}
        type="file"
        accept="video/*,image/*,audio/*"
        multiple
        hidden
        onChange={(e) => {
          void addMedia(Array.from(e.target.files || []));
          e.target.value = "";
        }}
      />
      <input
        ref={referenceInput}
        type="file"
        accept="image/*,video/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          const owner = projectRef.current?.id;
          e.target.value = "";
          if (f && owner) void attachReference(f, owner);
        }}
      />
      <input
        ref={avatarInput}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file)
            void run("Preparing your avatar", async () => {
              if (file.size > 5 * 1024 * 1024)
                throw Error("Choose an avatar smaller than 5 MB.");
              const image = await createImageBitmap(file),
                c = document.createElement("canvas");
              c.width = 192;
              c.height = 192;
              const size = Math.min(image.width, image.height);
              c.getContext("2d")!.drawImage(
                image,
                (image.width - size) / 2,
                (image.height - size) / 2,
                size,
                size,
                0,
                0,
                192,
                192,
              );
              image.close();
              updatePhoto(c.toDataURL("image/jpeg", 0.8));
            });
          e.target.value = "";
        }}
      />
      {pending || session?.screen.id !== "ready" ? (
        !signedOut && (signIn || desktop()) ? (
          <MarketingSignIn loading={pending} onPrivacy={() => setPrivacy(true)}>
            {pending || ["choose", "remembered"].includes(gateScreen?.id) ? (
              accountGate
            ) : (
              <StudioOnboarding>{accountGate}</StudioOnboarding>
            )}
          </MarketingSignIn>
        ) : (
          <MarketingLanding onPrivacy={() => setPrivacy(true)} />
        )
      ) : session.profile.needsName ? (
        <MarketingSignIn onPrivacy={() => setPrivacy(true)}>
          <StudioNameOnboarding
            key={session.profile.ownerId || session.profile.handle || "account"}
            onSave={async (firstName, lastName) => {
              const saved = await api("onboarding/name", {
                firstName,
                lastName,
              });
              trackUsage({ event: "profile_completed" });
              latestProfileName.current = saved.displayName;
              setProfileName(saved.displayName);
              setSession((current: any) => ({
                ...current,
                profile: {
                  ...current.profile,
                  displayName: saved.displayName,
                  needsName: false,
                },
              }));
            }}
          />
        </MarketingSignIn>
      ) : consentRequired ? (
        <main className="consent-page">
          <section
            className="settings-card consent-card"
            aria-labelledby="consent-title"
          >
            <Wordmark />
            <h1 id="consent-title">{uiText("Allow AI processing?")}</h1>
            <p>
              {uiText(
                "When you use AI features, EditAI processes transcripts and visual samples on its servers and sends the required data to your selected AI provider. Style matching may use frames from your footage and the attached reference. Transcription sends extracted audio. Provider privacy and retention policies apply.",
              )}
            </p>
            <p>
              {desktop()
                ? uiText(
                    "Imported clips are copied into project storage on this computer.",
                  )
                : uiText(
                    "Imported clips are saved in this browser and automatically backed up to your private EditAI storage within its limits.",
                  )}
            </p>
            <button className="text-button" onClick={() => setPrivacy(true)}>
              {uiText("Read Privacy & data")}
            </button>
            {consentError && <p role="alert">{consentError}</p>}
            <div className="consent-actions">
              <Button
                disabled={consentSaving}
                onClick={() => void chooseConsent(true)}
              >
                {uiText("Allow")}
              </Button>
              <Button
                secondary
                disabled={consentSaving}
                onClick={() => void chooseConsent(false)}
              >
                {uiText("Continue without AI")}
              </Button>
            </div>
          </section>
        </main>
      ) : (
        <div
          className={`app-shell ${screen === "editor" ? "is-editor" : ""}`}
          data-app-theme={appTheme}
          style={appThemeStyle(appTheme, darkAppearance) as React.CSSProperties}
        >
          <aside
            inert={screen === "review"}
            className={`sidebar ${menu ? "open" : ""}`}
          >
            <button
              className="logo-button"
              aria-label={uiText("EditAI home")}
              onClick={() => nav("home")}
            >
              <Wordmark />
            </button>

            <nav>
              {[
                { id: "home", label: uiText("Home"), icon: Home },
                { id: "library", label: uiText("Edits"), icon: FolderOpen },
                { id: "settings", label: uiText("Settings"), icon: Settings },
              ].map((n) => (
                <button
                  key={n.id}
                  data-nav={n.id}
                  className={screen === n.id ? "active" : ""}
                  onClick={() => nav(n.id as Screen)}
                >
                  <n.icon size={19} />
                  {n.label}
                  {n.id === "library" && (
                    <span className="nav-count" aria-hidden="true">
                      {projects.length}
                    </span>
                  )}
                </button>
              ))}
            </nav>

            <div className="sidebar-bottom">
              <button
                className="profile-row"
                aria-label={uiText("Open profile customization")}
                onClick={() => nav("settings")}
              >
                <ProfileAvatar
                  name={profileName || session.profile.handle || ""}
                  photo={avatar}
                  preset={avatarPreset}
                />
                <span>
                  <strong>
                    {profileName || session.profile.handle || "Your studio"}
                  </strong>
                  <small>{session.profile.plan}</small>
                </span>
              </button>
            </div>
          </aside>
          <div className="main-shell">
            <header className="topbar" inert={screen === "review"}>
              <div className="breadcrumb">
                <button
                  className="mobile-menu icon-button"
                  onClick={() => setMenu(!menu)}
                  aria-label={uiText("Open navigation")}
                >
                  <Menu />
                </button>
                <span>{uiText("EditAI Studio")}</span>
                <span>/</span>
                <strong>
                  {screen === "editor"
                    ? project?.title
                    : screen === "library"
                      ? uiText("Edits")
                      : screen === "profile"
                        ? uiText("Customize profile")
                        : screen === "analysis"
                          ? uiText("Analyze")
                          : screen === "transcript"
                            ? uiText("Transcribe")
                            : uiText(screen[0].toUpperCase() + screen.slice(1))}
                </strong>
              </div>
              <div className="topbar-right">
                {!desktop() && <DesktopDownloads placement="topbar" />}
                {screen === "home" && (
                  <Button secondary onClick={() => nav("settings")}>
                    <UserRound size={16} /> {uiText(" Account")}
                  </Button>
                )}
              </div>
            </header>
            {screen === "review" && upload && (
              <UploadFlow
                key={upload.project.id}
                sources={upload.project.document.sources}
                urls={urls}
                sizes={upload.media.map((item) => item.file.size)}
                preparing={!!busy && !firstCut}
                processing={firstCut}
                stage={firstCutStage}
                progress={progress}
                options={{
                  autoCut: upload.project.firstCutTask?.autoCut ?? true,
                  addCaptions:
                    upload.project.firstCutTask?.addCaptions ?? false,
                }}
                activeIndex={activeUploadIndex}
                error={uiText(error)}
                onRetake={() => pick()}
                onSend={(options) => void sendUpload({ ...upload, options })}
                onClose={closeUpload}
                onBackground={backgroundUpload}
              />
            )}
            {screen === "home" && (
              <main className="dashboard">
                {resumableProject && (
                  <div className="saved-edit-status">
                    <p>
                      {resumableProject.firstCutTask?.failureMessage
                        ? `${resumableProject.title}: ${resumableProject.firstCutTask.failureMessage}`
                        : uiText(
                            "An automatic edit is saved and ready to resume.",
                          )}
                    </p>
                    {resumableProject.firstCutTask?.status === "failed" &&
                      !resumableProject.firstCutTask.retryAt && (
                        <Button secondary onClick={() =>
                          void sendUpload({ project: resumableProject, media: [] }, true)}>
                          {uiText("Resume editing")}
                        </Button>
                      )}
                    <Button secondary onClick={() => void cancelSavedEditing(resumableProject).catch(fail)}>
                      {uiText("Cancel edit")}
                    </Button>
                    {resumableProject.firstCutTask?.batchRunId && (
                      <Button secondary onClick={() => void cancelSavedEditing(resumableProject, true).catch(fail)}>
                        {uiText("Cancel batch")}
                      </Button>
                    )}
                  </div>
                )}

                <div className="dashboard-grid">
                  <section
                    className="upload-card"
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      void importFiles(Array.from(e.dataTransfer.files));
                    }}
                  >
                    <span className="upload-card-badge">
                      <Sparkles size={13} /> {uiText(" YOUR CREATIVE SHORTCUT")}
                    </span>
                    <HomeMascot />
                    <h2>
                      {uiText("Welcome")}
                      {session.profile.displayName?.trim()
                        ? `, ${session.profile.displayName.trim().split(/\s+/)[0]}`
                        : ""}
                    </h2>
                    <p>{uiText("Upload your clips here, we do the rest")}</p>
                    <Button onClick={() => pick()}>
                      <Upload size={18} />
                      {uiText("Upload clips")}
                    </Button>
                  </section>
                  <div className="quick-tools">
                    <button
                      className="tool-card ice"
                      onClick={() => nav("record")}
                    >
                      <div className="tool-card-icon">
                        <Video />
                      </div>
                      <h3>{uiText("Record")}</h3>
                      <p>
                        {uiText("Record your ideas")}
                        <br />
                        {uiText("Read your script")}
                      </p>
                    </button>
                    <button
                      className="tool-card lavender"
                      onClick={() => nav("batch")}
                    >
                      <div className="tool-card-icon">
                        <Layers />
                      </div>
                      <h3>{uiText("Batch")}</h3>
                      <p>
                        {uiText("Edit more videos")}
                        <br />
                        {uiText("Up to 10 uploads")}
                      </p>
                    </button>
                    <button
                      className="tool-card peach"
                      onClick={() => pick("analysis")}
                    >
                      <div className="tool-card-icon">
                        <ActionSparkles />
                      </div>
                      <h3>{uiText("Analyze")}</h3>
                      <p>
                        {uiText("Understand your video")}
                        <br />
                        {uiText("Find key moments")}
                      </p>
                    </button>
                    <button
                      className="tool-card mint"
                      onClick={() => pick("transcript")}
                    >
                      <div className="tool-card-icon">
                        <AudioLines />
                      </div>
                      <h3>{uiText("Transcribe")}</h3>
                      <p>
                        {uiText("Speech to text")}
                        <br />
                        {uiText("Copy your transcript")}
                      </p>
                    </button>
                  </div>
                </div>
                <div className="section-heading">
                  <h2>{uiText("Your edits")}</h2>
                  <button
                    className="text-button"
                    onClick={() => nav("library")}
                  >
                    {uiText("View ")}
                    <ArrowRight size={14} aria-hidden="true" />
                  </button>
                </div>
                {projects.length ? (
                  <div className="project-grid">
                    {projects.slice(0, 6).map((p) => (
                      <ProjectCard
                        key={p.id}
                        p={p}
                        open={() => void openProject(p)}
                        remove={() => setDeletingProjects([p])}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="empty-library">
                    <FolderOpen size={27} />
                    <p>{uiText("No saved edits yet.")}</p>
                  </div>
                )}
              </main>
            )}
            {screen === "library" && (
              <main className="dashboard edits-library">
                <div className="page-heading">
                  <div>
                    <h1>{uiText("Edits")}</h1>
                  </div>
                  <div className="library-actions">
                    {projects.length > 0 && (
                      <Button
                        secondary
                        onClick={() =>
                          setSelectedEdits(selectedEdits ? null : new Set())
                        }
                      >
                        {uiText(selectedEdits ? "Done" : "Select")}
                      </Button>
                    )}
                    {selectedEdits && projects.length > 0 && (
                      <>
                        <span className="edits-selection-count" role="status">
                          {uiText("{0} selected", { 0: selectedProjects.length })}
                        </span>
                        <Button
                          secondary
                          className="edits-icon-action"
                          title={uiText(
                            selectedProjects.length === projects.length
                              ? "Clear selection"
                              : "Select all",
                          )}
                          onClick={() =>
                            setSelectedEdits(
                              new Set(
                                selectedProjects.length === projects.length
                                  ? []
                                  : projects.map(({ id }) => id),
                              ),
                            )
                          }
                        >
                          <span className="edits-compact-icon" aria-hidden="true">
                            {selectedProjects.length === projects.length ? (
                              <X size={16} />
                            ) : (
                              <ListChecks size={16} />
                            )}
                          </span>
                          <span className="edits-action-label">
                            {uiText(
                              selectedProjects.length === projects.length
                                ? "Clear selection"
                                : "Select all",
                            )}
                          </span>
                        </Button>
                        <Button
                          className="edits-icon-action edits-delete-selected"
                          title={uiText("Delete selected")}
                          disabled={!selectedProjects.length}
                          onClick={() => setDeletingProjects(selectedProjects)}
                        >
                          <Trash2 size={16} aria-hidden="true" />
                          <span className="edits-action-label">
                            {uiText("Delete selected")}
                          </span>
                        </Button>
                      </>
                    )}
                    <div
                      className="edits-layout-toggle"
                      role="group"
                      aria-label={uiText("Edits layout")}
                    >
                      {[
                        {
                          id: "grid",
                          label: uiText("Grid view"),
                          icon: LayoutGrid,
                        },
                        { id: "list", label: uiText("List view"), icon: List },
                      ].map((view) => (
                        <button
                          key={view.id}
                          aria-label={view.label}
                          aria-pressed={editsLayout === view.id}
                          onClick={() => {
                            setEditsLayout(view.id);
                            localStorage.setItem(
                              "editai.library.layout",
                              view.id,
                            );
                          }}
                        >
                          <view.icon size={18} />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div
                  className={`project-grid ${editsLayout === "list" ? "project-list" : ""}`}
                >
                  {projects.map((p) => (
                    <ProjectCard
                      key={p.id}
                      p={p}
                      open={() => void openProject(p)}
                      remove={() => setDeletingProjects([p])}
                      rename={() => startRename(p)}
                      selection={
                        selectedEdits
                          ? {
                              checked: selectedEdits.has(p.id),
                              toggle: () => toggleSelectedEdit(p.id),
                            }
                          : undefined
                      }
                    />
                  ))}
                </div>
                {!projects.length && (
                  <div className="empty-library">
                    <Film />
                    <p>{uiText("No saved edits yet.")}</p>
                  </div>
                )}
              </main>
            )}
            {screen === "editor" && doc && (
              <div
                className="editor"
                ref={editorRoot}
                onPointerDownCapture={(event) => {
                  if (event.button === 0) {
                    const editor = event.currentTarget;
                    editor.setAttribute("data-pointer-focus", "");
                    const focused = document.activeElement;
                    // Timeline gestures prevent the browser's default focus change.
                    if (focused instanceof HTMLElement && editor.contains(focused) &&
                        !focused.contains(event.target as Node))
                      focused.blur();
                  }
                  if (
                    event.target instanceof HTMLInputElement &&
                    event.target.type === "range"
                  )
                    sliderGesture.current = { changed: false };
                }}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes("Files"))
                    e.preventDefault();
                }}
                onDrop={(e) => e.preventDefault()}
              >
                <div className="editor-top">
                  <div className="editor-top-left">
                    <span className="studio-wordmark">
                      <Wordmark />
                    </span>
                    <button
                      className="text-button"
                      onClick={() => nav("library")}
                    >
                      <ArrowLeft size={16} />
                      {uiText("My Edits")}
                    </button>
                  </div>
                  <EditableProjectTitle
                    value={project!.title}
                    onChange={(title) =>
                      setProject((p) => (p ? { ...p, title } : p))
                    }
                  />
                  <div className="editor-top-right">
                    <AutosaveStatus
                      dirty={!!project && project !== persistedProject.current}
                      error={localSaveError}
                    />
                    <button
                      type="button"
                      className="support-button"
                      aria-label={uiText("Support")}
                      title={uiText("Support")}
                      onClick={() => {
                        player.current?.pause();
                        setPlaying(false);
                        setSupportOpen(true);
                      }}
                    >
                      <MessageCircle size={17} aria-hidden="true" />
                    </button>
                    <IconButton
                      label={uiText("Help")}
                      onClick={() => setHelpOpen(true)}
                    >
                      <CircleHelp size={18} />
                    </IconButton>
                    <Button
                      onClick={() => {
                        player.current?.pause();
                        setPlaying(false);
                        setExportOpen(true);
                      }}
                    >
                      <Download size={16} />
                      {uiText("Export")}
                    </Button>
                  </div>
                </div>
                <div className="editor-workspace">
                  <div
                    className="editor-left"
                    role="region"
                    aria-label={uiText("Media and tools")}
                  >
                    <div
                      className="studio-tool-rail"
                      aria-label={uiText("Editor tools")}
                    >
                      {[
                        { id: "media", label: uiText("Media"), icon: Film },
                        { id: "audio", label: uiText("Audio"), icon: Music },
                        { id: "text", label: uiText("Text"), icon: Type },
                        {
                          id: "captions",
                          label: uiText("Auto"),
                          icon: Subtitles,
                        },
                        {
                          id: "overlays",
                          label: uiText("Overlays"),
                          icon: Layers,
                        },
                        {
                          id: "adjust",
                          label: uiText("Adjust"),
                          icon: SlidersHorizontal,
                        },
                        { id: "chat", label: "EditAI", icon: Sparkles },
                      ].map((item) => (
                        <button
                          key={item.id}
                          aria-label={
                            item.id === "chat"
                              ? uiText("Open EditAI chat")
                              : item.id === "captions"
                                ? uiText("Auto captions workspace")
                                : item.label + " workspace"
                          }
                          title={
                            item.label === "EditAI"
                              ? uiText("Ask EditAI to edit your video")
                              : item.label
                          }
                          className={`${editorPanel === item.id ? "selected" : ""} ${item.id === "chat" ? "editai-tool" : ""}`}
                          aria-pressed={editorPanel === item.id}
                          onClick={() => {
                            closeCrop();
                            if (item.id === "adjust") {
                              if (selectedLayer?.track === "audio" && segment) {
                                setSelectedLayer({
                                  track: "segments",
                                  id: segment.id,
                                });
                                setSelectedText("");
                              }
                              setTool("filter");
                              scrollInspector("adjust");
                              return;
                            }
                            setEditorPanel(item.id);
                            if (item.id === "text" || item.id === "captions") {
                              setTool("captions");
                              setCaptionStyleOpen(true);
                              scrollInspector();
                            }
                          }}
                        >
                          <span className="tool-icon">
                            <item.icon size={20} />
                          </span>
                          <span>{item.label}</span>
                        </button>
                      ))}
                    </div>
                    {editorPanel === "chat" ? (
                      <div className="chat-panel">
                        <h3>{uiText("Edit with Eva")}</h3>
                        {!messages.length && (
                          <p>{uiText("Tell Eva what you’d like to change.")}</p>
                        )}
                        <div
                          className="chat-messages"
                          ref={chatMessagesRef}
                          role="log"
                          aria-label={uiText("Eva conversation")}
                        >
                          {messages.map((m, i) => {
                            const clarification = m.role === "assistant" && i === messages.length - 1
                              ? chatClarificationLines(m.text) : undefined;
                            return (
                              <div
                                key={i}
                                className={"chat-message-row " + m.role}
                                role="group"
                                aria-label={
                                  m.role === "user" ? uiText("You") : "EditAI"
                                }
                              >
                                {m.role === "assistant" ? (
                                  <EditAIMascot size={42} />
                                ) : (
                                  <ProfileAvatar
                                    name={
                                      profileName || session.profile.handle || ""
                                    }
                                    photo={avatar}
                                    preset={avatarPreset}
                                  />
                                )}
                                <div className={"message " + m.role}>
                                  {clarification ? (
                                    <>
                                      <div>{clarification[0]}</div>
                                      <div className="eva-choices" role="group" aria-label={uiText("Reply to Eva")}>
                                        {clarification.slice(1).map((choice) => (
                                          <button key={choice} type="button" disabled={!!busy || Boolean(referenceLoad && !referenceLoad.error)}
                                            onClick={() => void sendChat(choice)}>
                                            <span className="eva-choice-letter">{choice[0]}</span>
                                            <span>{choice.slice(3)}</span>
                                          </button>
                                        ))}
                                        <button className="eva-choice-other" type="button" disabled={!!busy}
                                          onClick={() => promptField.current?.focus()}>
                                          {uiText("Other")}
                                        </button>
                                      </div>
                                    </>
                                  ) : m.role === "assistant" ? briefChatMessage(m.text) : m.text}
                                </div>
                              </div>
                            );
                          })}
                          {chatWorking && (
                            <div className="chat-message-row assistant typing-row">
                              <EditAIMascot working size={48} />
                              <div
                                className="message assistant typing-bubble"
                                role="status"
                                aria-label={uiText("EditAI is working")}
                              >
                                <TypingDots />
                              </div>
                              <IconButton
                                label={uiText("Cancel EditAI request")}
                                onClick={() => {
                                  abort.current?.abort();
                                  cancelFFmpeg();
                                }}
                              >
                                <X size={14} />
                              </IconButton>
                            </div>
                          )}
                          {!messages.length &&
                            [
                              "Add captions",
                              "Give it a warmer look",
                              "Make the cuts more relaxed",
                            ].map((s) => (
                              <button
                                className="suggestion"
                                key={s}
                                onClick={() => {
                                  promptRecall.current = null;
                                  setPrompt(s);
                                }}
                              >
                                {s}
                                <ArrowUpRight size={13} />
                              </button>
                            ))}
                        </div>
                        <div className="reference-picker">
                          {reference?.frames[0] && (
                            <img
                              className="reference-thumbnail"
                              src={`data:image/jpeg;base64,${reference.frames[0].base64JPEG}`}
                              alt={uiText("{0} preview", { 0: reference.name })}
                            />
                          )}
                          <button
                            className="text-button"
                            onClick={() => referenceInput.current?.click()}
                          >
                            <ImageIcon size={14} />
                            {reference?.name ?? referenceLoad?.name ?? uiText("Add a style reference")}
                          </button>
                          {referenceLoad && !referenceLoad.error && (
                            <small className="reference-load-status" role="status">{uiText("Preparing…")}</small>
                          )}
                          {(reference || referenceLoad) && (
                            <IconButton
                              label={uiText("Remove reference")}
                              onClick={clearReference}
                            >
                              <X size={13} />
                            </IconButton>
                          )}
                        </div>
                        {referenceLoad?.error && (
                          <small className="reference-load-status" role="alert">{uiText(referenceLoad.error)}</small>
                        )}
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void sendChat();
                          }}
                        >
                          <textarea
                            ref={promptField}
                            aria-label={uiText("Message EditAI")}
                            placeholder={uiText("Make it yours…")}
                            value={draftPrompt}
                            onChange={(e) => {
                              cancelPromptCaret();
                              promptRecall.current = null;
                              if (livePrompt) stopDictation();
                              setPrompt(e.target.value);
                            }}
                            onBlur={cancelPromptCaret}
                            onKeyDown={(e) => {
                              cancelPromptCaret();
                              if (e.nativeEvent.isComposing) return;
                              const field = e.currentTarget;
                              if (e.key === "Enter" && !e.shiftKey) {
                                e.preventDefault();
                                void sendChat();
                                return;
                              }
                              if (
                                livePrompt ||
                                e.altKey ||
                                e.shiftKey ||
                                e.ctrlKey ||
                                e.metaKey ||
                                field.selectionStart !== field.selectionEnd
                              )
                                return;
                              const sent = messages
                                .filter((m) => m.role === "user")
                                .map((m) => m.text);
                              const atTop = !prompt
                                .slice(0, field.selectionStart)
                                .includes("\n");
                              const atBottom = !prompt
                                .slice(field.selectionEnd)
                                .includes("\n");
                              if (e.key === "ArrowUp" && atTop && sent.length) {
                                e.preventDefault();
                                const index = promptRecall.current
                                  ? Math.max(0, promptRecall.current.index - 1)
                                  : sent.length - 1;
                                const draft =
                                  promptRecall.current?.draft ?? prompt;
                                promptRecall.current = { index, draft };
                                recallPrompt(sent[index], field);
                              } else if (
                                e.key === "ArrowDown" &&
                                atBottom &&
                                promptRecall.current
                              ) {
                                e.preventDefault();
                                const next = promptRecall.current.index + 1;
                                const value =
                                  next < sent.length
                                    ? sent[next]
                                    : promptRecall.current.draft;
                                promptRecall.current =
                                  next < sent.length
                                    ? { ...promptRecall.current, index: next }
                                    : null;
                                recallPrompt(value, field);
                              }
                            }}
                            maxLength={2000}
                          />
                          <div className="prompt-actions">
                            <VoiceRecorder
                              key={`${project?.id}:${dictationVersion}`}
                              dictation
                              maxDuration={30}
                              language={language}
                              onPreview={setLivePrompt}
                              onDictated={addDictation}
                              beforeStart={() => {
                                if (!session?.profile.consent)
                                  throw Error("Allow AI processing in Settings before sending audio.");
                              }}
                              onRecorded={dictatePrompt}
                              onError={fail}
                            />
                            <button
                              aria-label={uiText("Send message")}
                              disabled={(!draftPrompt.trim() && !reference) || !!busy || Boolean(referenceLoad && !referenceLoad.error)}
                            >
                              <ArrowRight size={18} />
                            </button>
                          </div>
                        </form>
                      </div>
                    ) : editorPanel === "text" || editorPanel === "captions" ? (
                      <div className="editor-tool-panel">
                        {editorPanel === "text" ? (
                          <>
                            <span className="tool-eyebrow">
                              {uiText("TEXT")}
                            </span>
                            <h3>{uiText("Make it your own.")}</h3>
                            <p>
                              {uiText(
                                "Add text, then choose its font and style in the inspector. Select text on the timeline to edit it.",
                              )}
                            </p>
                            <Button secondary onClick={addTextLayer}>
                              <Type size={17} />
                              {uiText("Add text")}
                            </Button>
                          </>
                        ) : (
                          <>
                            <div className="caption-generate-card">
                              <span className="caption-generate-icon">
                                <Subtitles size={26} />
                              </span>
                              <h3>{uiText("Auto captions")}</h3>
                              <p>
                                {uiText(
                                  "Recognize speech and place captions on your edited timeline.",
                                )}
                              </p>
                              <label>
                                {uiText("Spoken language")}
                                <select
                                  aria-label={uiText("Caption spoken language")}
                                  value={language}
                                  onChange={(e) => setLanguage(e.target.value)}
                                >
                                  {Object.entries({
                                    auto: "Detect automatically",
                                    en: "English",
                                    es: "Spanish",
                                    fr: "French",
                                    de: "German",
                                    it: "Italian",
                                    pt: "Portuguese",
                                    ja: "Japanese",
                                    ko: "Korean",
                                    zh: "Chinese",
                                  }).map(([id, name]) => (
                                    <option key={id} value={id}>
                                      {name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label>
                                {uiText("Words per caption")}
                                <select
                                  aria-label={uiText("Caption grouping")}
                                  value={doc.captionFormat}
                                  onChange={(e) =>
                                    change(
                                      captions(
                                        doc,
                                        e.target
                                          .value as Document["captionFormat"],
                                      ),
                                    )
                                  }
                                >
                                  <option value="standard">
                                    {uiText("Standard · 6 words")}
                                  </option>
                                  <option value="boxed">
                                    {uiText("Boxed · 4 words")}
                                  </option>
                                  <option value="single">
                                    {uiText("One word")}
                                  </option>
                                </select>
                              </label>
                              <Button onClick={() => void generateCaptions()}>
                                <Subtitles size={16} />
                                {uiText("Generate captions")}
                              </Button>
                            </div>
                          </>
                        )}
                      </div>
                    ) : (
                      <>
                        <EditorSourceLibrary
                          key={project!.id + ":" + editorPanel}
                          doc={doc}
                          urls={urls}
                          mode={
                            editorPanel === "audio"
                              ? "audio"
                              : editorPanel === "overlays"
                                ? "overlay"
                                : "all"
                          }
                          onImport={() => pickAdditionalMedia(
                            editorPanel === "audio" ? "audio" : editorPanel === "overlays" ? "overlay" : "clip",
                          )}
                          onRemove={(index) => void removeLibraryMedia(index)}
                          removing={removingMedia || !!busy}
                          projects={projects}
                          projectId={project!.id}
                          loadReusableMedia={readReusableMedia}
                          identifyReusableMedia={identifyReusableMedia}
                          onReuse={(source, role) => void reuseLibraryMedia(source, role)}
                          playing={playing}
                          onPreviewAudio={() => {
                            player.current?.pause();
                            setPlaying(false);
                          }}
                        />
                      </>
                    )}
                  </div>
                  <div
                    className="preview-area"
                    role="region"
                    aria-label={uiText("Video monitor")}
                  >
                    <div className="preview-controls-top">
                      <IconButton
                        label={uiText("Expand video preview")}
                        onClick={() => {
                          if (document.fullscreenElement)
                            void document.exitFullscreen().catch(fail);
                          else void previewStage.current?.requestFullscreen().catch(fail);
                        }}
                      >
                        <Maximize size={16} />
                      </IconButton>
                      <details className="preview-canvas-options">
                        <summary>
                          <Square size={13} />
                          {uiText("Canvas")}
                        </summary>
                        <div className="canvas-settings">
                          <h3>{uiText("Canvas")}</h3>{" "}
                          <select
                            aria-label={uiText("Canvas aspect ratio")}
                            value={doc.canvas}
                            onChange={(e) =>
                              patch((d) => {
                                d.canvas = e.target.value as Document["canvas"];
                              })
                            }
                          >
                            <option value="original">
                              {uiText("Original ratio")}
                            </option>
                            <option value="9:16">
                              {uiText("9:16 Portrait")}
                            </option>
                            <option value="16:9">
                              {uiText("16:9 Landscape")}
                            </option>
                            <option value="1:1">{uiText("1:1 Square")}</option>
                          </select>
                          <select
                            aria-label={uiText("Framing")}
                            value={doc.framing}
                            onChange={(e) =>
                              patch((d) => {
                                d.framing = e.target.value as "fit" | "fill";
                              })
                            }
                          >
                            <option value="fit">{uiText("Fit")}</option>
                            <option value="fill">{uiText("Fill")}</option>
                          </select>
                        </div>
                      </details>
                    </div>
                    <div
                      className="canvas-stage"
                      ref={previewStage}
                      onPointerDown={(e) => {
                        if (
                          !(e.target as HTMLElement).closest(
                            "button,input,textarea,.preview-selection,.preview-text-hit,.crop-selection,.fullscreen-preview-controls",
                          )
                        ) {
                          rememberInspectorItem();
                          setSelected("");
                          setSelectedLayer(null);
                          setHighlightedItems(new Set());
                        }
                      }}
                    >
                      <canvas
                        ref={canvas}
                        aria-label={uiText("Video preview")}
                      />
                      {!cropping && !chatWorking && (!multipleItems || canTransformPreview) && (
                        <PreviewHandles
                          canvas={canvas}
                          doc={doc}
                          id={
                            selectedLayer?.track === "overlays"
                              ? selectedLayer.id
                              : tool === "captions"
                                ? selectedText
                                : ""
                          }
                          time={playhead}
                          onlySelectedText={onlySelectedText}
                          group={multipleItems ? highlightedItems : undefined}
                          onChange={change}
                          onSelect={(id, track) => {
                            if (multipleItems && highlightedItems.has(id)) {
                              selectTimelineItems(highlightedItems, id);
                              return;
                            }
                            setHighlightedItems(new Set());
                            setSelectedText(track === "texts" ? id : "");
                            setSelectedLayer({ track, id });
                            selectInspectorFor([track]);
                            player.current?.pause();
                            setPlaying(false);
                          }}
                          onPreview={(d) => {
                            if (player.current) {
                              player.current.pause();
                              setPlaying(false);
                              player.current.doc = d;
                              player.current.draw();
                            }
                          }}
                        />
                      )}
                      {cropping && mediaSelection.track !== "audio" && (
                        <CropEditor
                          key={mediaSelection.id}
                          canvas={canvas}
                          doc={doc}
                          track={mediaSelection.track}
                          id={mediaSelection.id}
                          group={multipleItems ? selection : undefined}
                          onPreview={(next) => {
                            if (player.current) {
                              player.current.doc = next;
                              player.current.draw();
                            }
                          }}
                          onApply={(next) => {
                            setCropping(false);
                            change(next);
                          }}
                          onCancel={closeCrop}
                        />
                      )}
                      <FullscreenPreviewControls
                        stage={previewStage}
                        playing={playing}
                        playhead={playhead}
                        duration={total}
                        onTogglePlay={togglePlay}
                        onSeek={(time) => seekPreview(time, false)}
                        onExit={() => void document.exitFullscreen().catch(fail)}
                      />
                    </div>
                    {previewSourceError && (
                      <div className="preview-recovery" role="status">
                        <span>{uiText("The preview couldn’t load this clip.")}</span>
                        <button
                          type="button"
                          onClick={() => void retryPreview()}
                          disabled={retryingPreview}
                        >
                          {uiText(
                            retryingPreview ? "Reloading preview…" : "Retry preview",
                          )}
                        </button>
                      </div>
                    )}
                    <div className="transport">
                      <span>
                        {time(playhead)}
                        <small> / {time(total)}</small>
                      </span>
                      <div>
                        <button
                          className="play-button"
                          onClick={togglePlay}
                          aria-label={
                            playing ? uiText("Pause") : uiText("Play")
                          }
                          title={
                            playing
                              ? uiText("Pause (Space)")
                              : uiText("Play (Space)")
                          }
                        >
                          {playing ? (
                            <Pause size={19} fill="currentColor" />
                          ) : (
                            <Play
                              size={24}
                              strokeWidth={0}
                              fill="currentColor"
                            />
                          )}
                        </button>
                      </div>
                      <span className="preview-quality">
                        {resolution
                          ? resolution === 1920
                            ? "1080p"
                            : resolution === 854
                              ? "480p"
                              : "720p"
                          : uiText("Original")}{" "}
                        · {fps ? `${fps} fps` : uiText("Source frame rate")}
                      </span>
                    </div>
                  </div>
                  <div
                    className="inspector"
                    role="region"
                    aria-label={uiText("Editing inspector")}
                  >
                    <div className="inspector-tabs">
                      {[
                        {
                          id: "clip",
                          icon: SlidersHorizontal,
                          label: uiText("Clip"),
                        },
                        {
                          id: "captions",
                          icon: Subtitles,
                          label: uiText("Text"),
                        },
                        {
                          id: "filter",
                          icon: ImageIcon,
                          label: uiText("Filter"),
                        },
                      ].map((t) => (
                        <button
                          className={tool === t.id ? "selected" : ""}
                          key={t.id}
                          disabled={multipleItems && (t.id === "captions" ? !allText : t.id === "filter" ? !canFilterSelection : !allMedia)}
                          onClick={() => {
                            closeCrop();
                            setTool(t.id);
                            scrollInspector();
                            if (t.id === "captions") setCaptionStyleOpen(true);
                          }}
                        >
                          <t.icon size={16} />
                          {t.label}
                        </button>
                      ))}
                    </div>
                    {multipleItems && (
                      <p className="inspector-selection-status" role="status">{uiText("{0} timeline items selected", { 0: highlightedItems.size })}</p>
                    )}
                    {(!multipleItems || allText || hasMediaInspector) && (tool === "captions" ? (
                      <>
                        <div className="section-heading">
                          <h3>{uiText("Text")}</h3>
                          <IconButton
                            label={uiText("Add text")}
                            onClick={addTextLayer}
                          >
                            <Plus size={17} />
                          </IconButton>
                        </div>
                        {textLayer && (
                          <textarea
                            aria-label={uiText("Caption text")}
                            placeholder={uiText("Text")}
                            value={allText && doc.texts.some((t) => highlightedItems.has(t.id) && t.text !== textLayer.text) ? "" : textLayer.text}
                            onChange={(e) =>
                              patch((d) => {
                                for (const t of d.texts)
                                  if (allText ? highlightedItems.has(t.id) : t.id === textLayer.id)
                                    t.text = e.target.value;
                              })
                            }
                          />
                        )}
                        {textLayer && (
                          <MotionControls
                            wordStyle={textLayer}
                            onWordStyleChange={updateTextStyle}
                            value={{
                              animationIn: textLayer.animation,
                              animationOut: textLayer.animationOut,
                              animationDuration: textLayer.animationDuration,
                            }}
                            onChange={(values) =>
                              updateTextStyle({
                                ...(values.animationIn !== undefined
                                  ? { animation: values.animationIn }
                                  : {}),
                                ...(values.animationOut !== undefined
                                  ? { animationOut: values.animationOut }
                                  : {}),
                                ...(values.animationDuration !== undefined
                                  ? {
                                      animationDuration:
                                        values.animationDuration,
                                    }
                                  : {}),
                              })
                            }
                          />
                        )}
                        <details
                          className="caption-style-panel"
                          open={captionStyleOpen}
                          onToggle={(e) =>
                            setCaptionStyleOpen(e.currentTarget.open)
                          }
                        >
                          <summary>{uiText("Text style")}</summary>
                          {!manualTextSelected && !multipleItems && (
                            <label className="checkbox">
                              <input
                                type="checkbox"
                                checked={onlySelectedText}
                                disabled={!textLayer}
                                onChange={(e) =>
                                  setOnlySelectedText(e.target.checked)
                                }
                              />
                              {uiText("Only apply to selected text")}
                            </label>
                          )}
                          <FontPreviewPicker
                            font={
                              (individualTextStyle
                                ? textLayer.font
                                : doc.captionStyle?.font) || "TikTok Sans"
                            }
                            weight={
                              individualTextStyle
                                ? (textLayer.fontWeight ?? 600)
                                : (doc.captionStyle?.fontWeight ??
                                  DEFAULT_TEXT_STYLE.fontWeight)
                            }
                            onWeight={(fontWeight) =>
                              updateTextStyle({ fontWeight })
                            }
                            onFont={(font) => updateTextStyle({ font })}
                          />
                          {textLayer && (
                            <>
                              <TextStyleEditor
                                text={textLayer}
                                onChange={(values) => updateTextStyle(values)}
                              />
                              {[
                                ["Size", "size", 0.02, 0.2],
                                ["Horizontal", "x", 0.07, 0.93],
                                ["Vertical", "y", 0.12, 0.88],
                              ].map(([label, key, min, max]) => (
                                <Range
                                  key={String(key)}
                                  label={String(label)}
                                  value={(textLayer as any)[key]}
                                  min={Number(min)}
                                  max={Number(max)}
                                  onChange={(n) =>
                                    updateTextStyle({ [String(key)]: n })
                                  }
                                />
                              ))}
                              <Button secondary disabled={!canDelete || !!busy} onClick={deleteSelection}>
                                <Trash2 size={15} />
                                {multipleItems ? uiText("Delete selected") : uiText("Delete text")}
                              </Button>
                            </>
                          )}
                        </details>
                      </>
                    ) : (
                      <SelectedMediaInspector
                        doc={doc}
                        selection={mediaSelection}
                        group={multipleItems ? selection : undefined}
                        urls={urls}
                        filter={tool === "filter"}
                        onChange={(next) => {
                          closeCrop();
                          change(next);
                        }}
                        onCrop={cropSelection}
                        onExtract={detachClipAudio}
                        onReplace={(ids) => pickAdditionalMedia("audio", ids)}
                      />
                    ))}
                  </div>
                </div>
                <div
                  className="timeline"
                  role="region"
                  aria-label={uiText("Editing timeline")}
                >
                  <TimelineResizeHandle />
                  <div className="timeline-toolbar">
                    <div className="timeline-history">
                      <IconButton
                        label={uiText("Undo")}
                        onClick={undo}
                        disabled={!history.length || chatWorking}
                      >
                        <Undo size={20} />
                      </IconButton>
                      <IconButton
                        label={uiText("Redo")}
                        onClick={redo}
                        disabled={!future.length || chatWorking}
                      >
                        <Redo size={20} />
                      </IconButton>
                      <VoiceRecorder
                        key={project!.id}
                        maxDuration={total - playhead}
                        onStart={() => {
                          voiceStart.current = playhead;
                          player.current?.pause();
                          setPlaying(false);
                        }}
                        onError={fail}
                        onRecorded={async (file) => {
                          await addMedia([file], {
                            track: "audio",
                            time: voiceStart.current,
                          }, true);
                        }}
                      />
                    </div>
                    <div className="timeline-edit-actions">
                      <IconButton
                        label={uiText("Split")}
                        disabled={!canSplit || !!busy}
                        onClick={() => splitSelection(playhead)}
                      >
                        <Scissors size={17} />
                      </IconButton>
                      <IconButton
                        label={uiText("Overlay")}
                        disabled={!canOverlay || !!busy}
                        onClick={moveSelectedToOverlay}
                      >
                        <Layers size={17} />
                      </IconButton>
                      <IconButton
                        label={uiText("Crop")}
                        disabled={!canCrop || !!busy}
                        onClick={() => {
                          setTool("clip");
                          scrollInspector("crop");
                          cropSelection();
                        }}
                      >
                        <Crop size={20} />
                      </IconButton>
                      <IconButton
                        label={uiText("Duplicate")}
                        disabled={!canDuplicate || !!busy}
                        onClick={() => {
                          try {
                            change(editTimelineSelection(doc, selection, "duplicate", playhead));
                          } catch (e) {
                            fail(e);
                          }
                        }}
                      >
                        <Copy size={16} />
                      </IconButton>
                      <IconButton
                        label={uiText("Cleanup audio")}
                        pressed={cleanupApplied}
                        disabled={!canCleanup || !!busy}
                        onClick={() => void toggleAudioCleanup()}
                      >
                        <AudioWaveform size={17} />
                      </IconButton>
                      <IconButton
                        label={uiText("Delete")}
                        disabled={!canDelete || !!busy}
                        onClick={deleteSelection}
                      >
                        <Trash2 size={17} />
                      </IconButton>
                    </div>
                  </div>
                  <EditorTimeline
                    urls={urls}
                    doc={doc}
                    playhead={playhead}
                    selected={primaryItem}
                    highlighted={highlightedItems}
                    onSeek={seekPreview}
                    onDeselect={clearTimelineSelection}
                    onSelectItems={selectTimelineItems}
                    onSelect={selectTimeline}
                    onAddAudio={() => pickAdditionalMedia("audio")}
                    onAddText={addTextLayer}
                    playing={playing}
                    getPlaybackTime={getPlaybackTime}
                    revealItemId={revealTimelineItem}
                    onSourceDrop={(id, drop) => {
                      const index = doc.sources.findIndex((s) => s.id === id);
                      if (index >= 0) addLibrarySource(index, drop);
                    }}
                    onFilesDrop={(files, drop) => void addMedia(files, drop)}
                    onChange={change}
                    onError={fail}
                    onAdd={() => {
                      const time = hasPositionedPlayhead.current ? player.current?.time ?? playhead : undefined;
                      pickAdditionalMedia("clip", null, time);
                    }}
                  />
                </div>
              </div>
            )}
            {(screen === "analysis" || screen === "transcript") && doc && (
              <main className="dashboard analysis-page">
                <div className="page-heading">
                  <h1>
                    {screen === "analysis"
                      ? uiText("Analyze")
                      : uiText("Transcribe")}
                  </h1>
                </div>
                <div className="analysis-layout">
                  <video
                    className="analysis-video"
                    style={{
                      aspectRatio: `${doc.sources[0]?.width || 16} / ${doc.sources[0]?.height || 9}`,
                      width: `min(100%, calc(70dvh * ${(doc.sources[0]?.width || 16) / (doc.sources[0]?.height || 9)}))`,
                    }}
                    src={urls[doc.sources[0]?.id]}
                    controls
                    playsInline
                  />
                  {screen === "analysis" && summary ? (
                    <div className="summary-card">
                      <h3>{uiText("Main point")}</h3>
                      <p>{summary.summary}</p>
                      <h3>{uiText("Hook")}</h3>
                      <p>{summary.hook}</p>
                      <h3>{uiText("Highlights")}</h3>
                      {summary.highlights.map((h: string) => (
                        <p key={h}>{h}</p>
                      ))}
                      <div className="tool-result-actions">
                        <Button
                          secondary
                          onClick={() =>
                            void navigator.clipboard
                              .writeText(
                                [
                                  summary.summary,
                                  summary.hook,
                                  ...summary.highlights,
                                ].join("\n\n"),
                              )
                              .then(() => setNotice(uiText("Analysis copied.")))
                          }
                        >
                          <Copy size={16} />
                          {uiText("Copy analysis")}
                        </Button>
                        <Button
                          disabled={reportDownloading}
                          onClick={() => void downloadToolReport()}
                        >
                          <Download size={16} />
                          {uiText("Download PDF")}
                        </Button>
                      </div>
                    </div>
                  ) : screen === "transcript" && doc.words.length ? (
                    <div className="transcript-card">
                      <div className="tool-result-actions transcript-actions">
                        <h3>
                          {doc.words.length} {uiText(" words")}
                        </h3>
                        <Button
                          secondary
                          onClick={() =>
                            void navigator.clipboard
                              .writeText(doc.words.map((w) => w.text).join(" "))
                              .then(() =>
                                setNotice(uiText("Transcript copied.")),
                              )
                          }
                        >
                          <Copy size={15} />
                          {uiText("Copy transcript")}
                        </Button>
                        <Button
                          disabled={reportDownloading}
                          onClick={() => void downloadToolReport()}
                        >
                          <Download size={15} />
                          {uiText("Download PDF")}
                        </Button>
                      </div>
                      <div>
                        {doc.words.map((w) => (
                          <button
                            className="transcript-word"
                            key={w.id}
                            onClick={() => {
                              const v = document.querySelector(
                                ".analysis-video",
                              ) as HTMLVideoElement;
                              if (v) {
                                const url = urls[doc.sources[w.clip].id];
                                const seek = () => {
                                  v.currentTime = w.start;
                                  void v.play();
                                };
                                if (v.src !== url) {
                                  v.onloadedmetadata = seek;
                                  v.src = url;
                                } else seek();
                              }
                            }}
                          >
                            {w.text}{" "}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="empty-library" role="status">
                      <AudioLines />
                      <p>
                        {busy
                          ? uiText("Preparing your results…")
                          : uiText("Your results aren’t ready yet.")}
                      </p>
                      {!busy && (
                        <Button
                          secondary
                          onClick={() =>
                            void (screen === "analysis"
                              ? analyze()
                              : transcribe())
                          }
                        >
                          {uiText("Retry")}
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </main>
            )}
            {screen === "settings" && (
              <main className="dashboard settings-page">
                <div className="page-heading">
                  <h1>{uiText("Settings")}</h1>
                  <div
                    className="settings-save-state"
                    role={settingsSave.status === "error" ? "alert" : "status"}
                  >
                    {settingsSave.status === "saving" ? (
                      uiText("Saving…")
                    ) : settingsSave.status === "saved" ? (
                      uiText("All changes saved")
                    ) : settingsSave.status === "error" ? (
                      <>
                        {uiText("Changes couldn't be saved. ")}
                        {uiText(settingsSave.error.message)}{" "}
                        {settingsSave.error.url && (
                          <a
                            href={settingsSave.error.url}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {uiText("Top up")}
                          </a>
                        )}{" "}
                        <button
                          className="text-button"
                          onClick={() => void settingsSave.flush()}
                        >
                          {uiText("Retry")}
                        </button>
                      </>
                    ) : (
                      uiText("Changes save automatically")
                    )}
                  </div>
                </div>
                <div className="settings-grid">
                  <div className="settings-column">
                    <section className="settings-card">
                      <h2>{uiText("General")}</h2>
                      <ProfileFields
                        name={profileName}
                        handle={session.profile.handle}
                        photo={avatar}
                        preset={avatarPreset}
                        onName={updateName}
                        choosePhoto={() => avatarInput.current?.click()}
                        removePhoto={() => updatePhoto(null)}
                      />
                      <dl className="general-details">
                        <div>
                          <dt>{uiText("Saved edits")}</dt>
                          <dd>{projects.length}</dd>
                        </div>
                      </dl>
                      <label>
                        {uiText("App language")}
                        <select
                          id="app-language"
                          aria-label={uiText("App language")}
                          value={language}
                          onChange={(e) => setLanguage(e.target.value)}
                        >
                          <option value="auto">
                            {uiText("Detected automatically")} (
                            {uiText(languageNames[detectedLanguage])})
                          </option>
                          {Object.entries(languageNames).map(([code, name]) => (
                            <option key={code} value={code}>
                              {uiText(name)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <Button secondary onClick={() => void signOut()}>
                        <LogOut size={16} />
                        {uiText("Sign out")}
                      </Button>
                      <Button secondary onClick={() => void signOut(true)}>
                        {uiText("Use another Publik account")}
                      </Button>
                      <div className="general-account-actions">
                        <Button secondary onClick={() => setSupportOpen(true)}>
                          {uiText("Feedback &amp; help")}
                        </Button>
                        <button
                          className="danger-link"
                          onClick={() => setDeleteAccountOpen(true)}
                        >
                          {uiText("Delete my account")}
                        </button>
                      </div>
                    </section>
                    <section className="settings-card">
                      <h2>
                        <ShieldCheck size={20} />
                        {uiText("Privacy & data")}
                      </h2>
                      <label className="checkbox">
                        <input
                          type="checkbox"
                          checked={consent}
                          onChange={(e) => {
                            setConsent(e.target.checked);
                            settingsSave.schedule({
                              consent: e.target.checked,
                            });
                          }}
                        />
                        {uiText(
                          "Allow AI processing of audio, transcripts and attached reference frames",
                        )}
                      </label>
                      <p>
                        {uiText(
                          "Editing and export stay on your device. AI editing and summaries process transcripts and reference frames on EditAI servers before calling your selected provider. Transcription sends extracted audio to that provider. Publik",
                        )}{" "}
                        {session.profile.choice === "own_key"
                          ? uiText(
                              "is not used for these AI requests. EditAI securely forwards your own key to OpenAI for editing and summaries without storing it on the AI service",
                            )
                          : `currently identifies these providers: ${session.profile.aiProviders.join(", ") || "available after connection"}`}
                        {uiText(". No AI upload happens until you allow it.")}
                      </p>
                      <label className="checkbox">
                        <input
                          type="checkbox"
                          checked={telemetry}
                          onChange={(e) => {
                            setTelemetry(e.target.checked);
                            settingsSave.schedule({
                              telemetry: e.target.checked,
                            });
                          }}
                        />
                        {uiText("Share official usage events with publik")}
                      </label>
                      <p>
                        {uiText(
                          "Events contain app/version and install identity, never your videos, transcripts or prompts. Background tabs do not send active-session events.",
                        )}
                      </p>
                      <button
                        className="text-button"
                        onClick={() => setPrivacy(true)}
                      >
                        {uiText("Read privacy & data details")}
                      </button>
                    </section>
                  </div>
                  <div className="settings-column">
                    <section className="settings-card appearance-card">
                      <h2>{uiText("Appearance")}</h2>
                      <fieldset className="appearance-options">
                        <legend>{uiText("Display mode")}</legend>
                        {appearances.map((value) => (
                          <label key={value}>
                            <input
                              type="radio"
                              name="appearance"
                              checked={theme === value}
                              onChange={() => {
                                setTheme(value);
                                settingsSave.schedule({
                                  avatarPreset,
                                  appearance: value,
                                });
                              }}
                            />
                            {value === "light" ? (
                              <Sun size={22} />
                            ) : value === "dark" ? (
                              <Moon size={22} />
                            ) : (
                              <Monitor size={22} />
                            )}
                            <span>
                              {uiText(value[0].toUpperCase() + value.slice(1))}
                            </span>
                          </label>
                        ))}
                      </fieldset>
                      <div
                        className="settings-eva-preview"
                        role="img"
                        aria-label={uiText("Eva app theme preview")}
                      >
                        <EditAIMascot size={112} shadow interactive={false} />
                      </div>
                      <fieldset className="app-theme-options">
                        <legend>{uiText("App theme")}</legend>
                        {(Object.keys(avatarPresets) as AppColorTheme[]).map(
                          (value) => (
                            <label key={value}>
                              <input
                                type="radio"
                                name="app-theme"
                                checked={appTheme === value}
                                onChange={() => setAppTheme(value)}
                              />
                              <span
                                className="theme-swatch"
                                style={{
                                  background: appThemeStyle(
                                    value,
                                    darkAppearance,
                                  )["--app-brand"],
                                }}
                                aria-hidden="true"
                              />
                              {uiText(avatarPresets[value].label)}
                            </label>
                          ),
                        )}
                      </fieldset>
                    </section>
                    <section className="settings-card">
                      <h2>
                        <Sparkles size={20} />
                        {uiText("AI connection")}
                      </h2>
                      <p>
                        {uiText("Connected to")}{" "}
                        <strong>
                          {session.profile.handle
                            ? "@" + session.profile.handle
                            : uiText("your publik account")}
                        </strong>
                      </p>
                      <div className="plan-card">
                        <span>{session.profile.plan}</span>
                        {session.profile.usedPercent != null ? (
                          <>
                            <progress
                              value={session.profile.usedPercent}
                              max={100}
                            />
                            <small>
                              {session.profile.usedPercent}
                              {uiText("% of this plan period used")}
                            </small>
                          </>
                        ) : session.profile.prepaidRemainingPercent != null ? (
                          <>
                            <progress
                              value={session.profile.prepaidRemainingPercent}
                              max={100}
                            />
                            <small>
                              {session.profile.prepaidRemainingPercent}
                              {uiText("% of prepaid credits remaining")}
                            </small>
                          </>
                        ) : (
                          <small>
                            {uiText(
                              "Plan usage appears when a plan is connected.",
                            )}
                          </small>
                        )}
                      </div>
                      <label>
                        {uiText("AI provider")}
                        <select
                          value={session.profile.choice || "publik"}
                          onChange={(e) => void selectProvider(e.target.value)}
                        >
                          <option value="publik">{uiText("publik")}</option>
                          <option value="own_key">
                            {uiText("My OpenAI key")}
                          </option>
                        </select>
                      </label>
                      <label>
                        {uiText("Own OpenAI API key")}
                        <input
                          type="password"
                          autoComplete="off"
                          value={ownKey}
                          onChange={(e) => setOwnKey(e.target.value)}
                          onBlur={() => {
                            if (ownKey.trim())
                              settingsSave.schedule({ ownKey: ownKey.trim() });
                          }}
                          placeholder={
                            session.profile.hasOwnKey
                              ? uiText("A key is securely saved")
                              : uiText("Paste a key to use your own account")
                          }
                        />
                      </label>
                      <p className="panel-note">
                        {desktop()
                          ? uiText(
                              "Your key is encrypted locally with an encryption key protected by macOS Keychain or your OS credential vault.",
                            )
                          : uiText(
                              "Your key is encrypted on the server and never returned to the browser.",
                            )}{" "}
                        {uiText(
                          "Your Publik sign-in identifies your saved edits. OpenAI bills your API account directly for AI requests. No Publik subscription is needed for this option; a ChatGPT subscription is separate.",
                        )}
                      </p>
                      <a
                        className="text-button"
                        href="https://publikhq.com/wallet"
                        target="_blank"
                        rel="noreferrer"
                      >
                        {uiText("Manage publik plan ")}
                        <ArrowUpRight size={14} />
                      </a>
                    </section>
                  </div>
                </div>
              </main>
            )}
            {screen === "record" && (
              <Recorder
                onDone={(files) => {
                  recordingDirty.current = false;
                  void importFiles(files, "recording");
                }}
                onDirty={(dirty) => {
                  recordingDirty.current = dirty;
                }}
                onError={fail}
              />
            )}
            {screen === "batch" && (
              <Batch
                canUseAI={Boolean(session?.profile.consent)}
                onDone={async (groups, { autoCut, addCaptions }) => {
                  const automaticEditing = autoCut || addCaptions;
                  await run("Creating batch projects", async () => {
                    const saved: {
                      project: Project;
                      media: { id: string; file: File; mime: string }[];
                      job: string;
                    }[] = [];
                    const storageFailures: string[] = [];
                    for (let n = 0; n < groups.length; n++) {
                      activeSignal?.throwIfAborted();
                      const media: { id: string; file: File; mime: string }[] = [];
                      try {
                        if (groups[n].length > 50)
                          throw Error("Choose at most 50 clips per project.");
                        const d = newDocument();
                        const ordered = await orderRecordings(groups[n]);
                        for (const f of ordered) {
                          activeSignal?.throwIfAborted();
                          const source = await probe(f);
                          if (source.kind !== "video")
                            throw Error("Choose video clips.");
                          source.primaryFootage = true;
                          media.push({
                            id: source.id,
                            file: f,
                            mime: source.mime,
                          });
                          d.sources.push(source);
                          d.segments.push(
                            newSegment(d.sources.length - 1, source.duration),
                          );
                        }
                        for (const { id, file, mime } of media) {
                          activeSignal?.throwIfAborted();
                          await saveMedia(id, file, mime);
                        }
                        activeSignal?.throwIfAborted();
                        const p: Project = {
                          id: crypto.randomUUID(),
                          title:
                            `Batch ${n + 1} — ${ordered[0].name.replace(/\.[^.]+$/, "")}`.slice(
                              0,
                              140,
                            ),
                          document: d,
                          updatedAt: Date.now(),
                          isNew: true,
                        };
                        await saveProject(p);
                        saved.push({ project: p, media, job: crypto.randomUUID() });
                      } catch (error) {
                        await Promise.allSettled(media.map(({ id }) => deleteUnusedMedia(id)));
                        activeSignal?.throwIfAborted();
                        storageFailures.push(`Batch ${n + 1}: ${errorMessage(error)}`);
                      }
                      setProgress(((n + 1) / groups.length) * 0.2);
                    }
                    if (!saved.length) throw Error(storageFailures[0] || "Choose at least one video.");
                    const admission = {
                      runId: crypto.randomUUID(),
                      items: saved.map(({ project, media, job }) => ({
                        project: project.id, job, sources: media.map(({ id }) => id),
                      })),
                      autoCut,
                      addCaptions,
                    };
                    if (automaticEditing) {
                      for (const item of saved) {
                        item.project.firstCutTask = {
                          id: item.job,
                          batchRunId: admission.runId,
                          batchAdmission: admission,
                          status: "pending",
                          progress: 0,
                          provider: session.profile.choice,
                          startedAt: Date.now(),
                          autoCut,
                          addCaptions,
                        };
                      }
                      await saveProjects(saved.map(({ project }) => project));
                    }
                    let grants: Map<string, string>;
                    try {
                      grants = await admitBatch(admission);
                      for (const { project, job } of saved) {
                        if (project.firstCutTask) project.firstCutTask = {
                          ...project.firstCutTask,
                          batchAdmission: undefined,
                          batchGrant: grants.get(job),
                        };
                      }
                    } catch (error) {
                      if (automaticEditing && (!unloading.current || activeSignal?.aborted)) {
                        const cancelled = activeSignal?.aborted;
                        const failure = taskFailure(error);
                        await saveProjects(saved.map(({ project }) => ({
                          ...project,
                          firstCutTask: {
                            ...project.firstCutTask!,
                            status: cancelled ? "cancelled" : "failed",
                            ...(cancelled ? {} : failure),
                          },
                        })));
                        if (!cancelled && failure.retryAt) setNotice(failure.failureMessage);
                      }
                      setProjects(await listProjects());
                      if (!activeSignal?.aborted) setScreen("library");
                      if (!automaticEditing || !taskFailure(error).retryAt) throw error;
                      return;
                    }
                    try {
                      for (const { project, media, job } of saved) {
                        activeSignal?.throwIfAborted();
                        try {
                          await syncProject(project, media, grants.get(job));
                        } catch (error) {
                          activeSignal?.throwIfAborted();
                          storageFailures.push(errorMessage(error));
                        }
                      }
                      let completed = 0;
                      let silent = 0;
                      let deferred = 0;
                      const failures: { message: string; url?: string }[] = [];
                      if (automaticEditing)
                        for (let i = 0; i < saved.length; i++) {
                          activeSignal?.throwIfAborted();
                          const p = saved[i].project;
                          const task = p.firstCutTask!;
                          const batchSignal = activeSignal;
                          const itemAbort = new AbortController();
                          batchItemAbort.current = itemAbort;
                          activeSignal = batchSignal
                            ? AbortSignal.any([batchSignal, itemAbort.signal])
                            : itemAbort.signal;
                          try {
                            setBusy(
                              `Editing batch video ${i + 1} of ${saved.length}`,
                            );
                            const transcribed = await ensureWords(p.document, p, true);
                            activeSignal?.throwIfAborted();
                            let edited = transcribed;
                            const hasSpeech = transcribed.words.some((word) => !isNonSpeechMarker(word.text));
                            if (hasSpeech && autoCut) {
                              requireAudioAnalysis(transcribed, QUIET_CUT_VERSION);
                              const plan = await api("ai/edit", {
                                words: transcribed.words,
                                jobId: task.id,
                              }, undefined, task.batchGrant);
                              activeSignal?.throwIfAborted();
                              edited = applyAutomaticCuts(transcribed, [
                                ...planCuts(transcribed, plan),
                                ...(transcribed.quietCuts || []),
                              ]);
                            }
                            if (hasSpeech && addCaptions)
                              edited = captions(edited, edited.captionFormat);
                            const finished: Project = {
                              ...p,
                              document: fitLayers(edited),
                              updatedAt: Date.now(),
                              firstCutTask: {
                                ...task,
                                status: "complete",
                                progress: 1,
                              },
                            };
                            await saveProject(finished);
                            if (hasSpeech) completed++;
                            else silent++;
                            try {
                              await persistRemoteProject(finished, task.batchGrant);
                            } catch (e: any) {
                              if (e.name === "AbortError") throw e;
                              storageFailures.push(e.message);
                            }
                          } catch (e: any) {
                            const cancelled = Boolean(activeSignal?.aborted);
                            if (unloading.current && !cancelled) return;
                            const failure = taskFailure(e, task.retryCount);
                            try {
                              const draft = (await listProjects()).find((item) => item.id === p.id);
                              if (draft?.firstCutTask?.status !== "complete")
                                await saveProject({
                                  ...(draft || p),
                                  firstCutTask: {
                                    ...task,
                                    status: cancelled ? "cancelled" : "failed",
                                    ...(cancelled ? {} : failure),
                                  },
                                });
                            } catch (storageError) {
                              storageFailures.push(errorMessage(storageError));
                            }
                            if (batchSignal?.aborted) throw e;
                            if (!cancelled && failure.retryAt) deferred++;
                            else if (!cancelled) failures.push({
                              message: p.title + ": " + errorMessage(e),
                              url: e?.url,
                            });
                          } finally {
                            batchItemAbort.current = null;
                            activeSignal = batchSignal;
                          }
                          setProgress((i + 1) / saved.length);
                        }
                      setProjects(await listProjects());
                      setScreen("library");
                      setNotice(
                        automaticEditing
                          ? `${saved.length} projects saved; ${completed} ${autoCut ? "AI edits completed" : "captioned"}${silent ? `; ${silent} saved without speech` : ""}${deferred ? `. ${deferred} waiting to continue automatically` : ""}${failures.length ? `. ${failures.length} can be resumed from Home.` : "."}`
                          : "Batch projects saved.",
                      );
                      if (failures.length) fail(failures[0]);
                      else if (storageFailures.length) setError(storageFailures[0]);
                    } finally {
                      if (automaticEditing && activeSignal?.aborted) {
                        const ids = new Set(saved.map(({ job }) => job));
                        const pending = (await listProjects()).filter(({ firstCutTask }) =>
                          firstCutTask && ids.has(firstCutTask.id) &&
                          (firstCutTask.status === "pending" || firstCutTask.status === "failed"));
                        await saveProjects(pending.map((project) => ({
                          ...project,
                          firstCutTask: { ...project.firstCutTask!, status: "cancelled" },
                        })));
                        setProjects(await listProjects());
                      }
                    }
                  });
                }}
              />
            )}
          </div>
        </div>
      )}
      {deletingProjects.length > 0 && (
        <DeleteProjectDialog
          titles={deletingProjects.map(({ title }) => title)}
          onClose={() => setDeletingProjects([])}
          onDelete={removeProjects}
        />
      )}
      {deleteAccountOpen && (
        <DeleteAccountDialog
          onClose={() => setDeleteAccountOpen(false)}
          onDelete={async () => {
            await api("account", undefined, "DELETE");
            await clearStorage();
            localStorage.removeItem("editai-preferences");
            localStorage.removeItem("editai.language-usage." + languageOwner);
            if (desktop()) await desktop()!.signOut(true);
            else location.reload();
          }}
        />
      )}
      {toolExit && (
        <DiscardToolDialog
          onDecision={(leave, suppress) => {
            if (leave && suppress) localStorage.setItem(exitPreference, "skip");
            toolExit(leave);
            leavePending.current = null;
            setToolExit(null);
          }}
        />
      )}
      {renaming && (
        <dialog
          ref={renameDialog}
          className="modal rename-dialog"
          aria-labelledby="rename-title"
          onCancel={(e) => {
            e.preventDefault();
            if (!renameSaving) setRenaming(null);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void renameProject();
            }}
          >
            <h2 id="rename-title">{uiText("Rename edit")}</h2>
            <label>
              {uiText("Edit name")}
              <input
                ref={renameInput}
                value={renameTitle}
                maxLength={140}
                required
                onChange={(e) => setRenameTitle(e.target.value)}
              />
            </label>
            {renameError && <p role="alert">{renameError}</p>}
            <div className="consent-actions">
              <button
                className="button"
                type="submit"
                disabled={renameSaving || !renameTitle.trim()}
              >
                {uiText("Save name")}
              </button>
              <button
                className="button secondary"
                type="button"
                disabled={renameSaving}
                onClick={() => setRenaming(null)}
              >
                {uiText("Cancel")}
              </button>
            </div>
          </form>
        </dialog>
      )}
      {supportOpen && (
        <SupportDialog
          send={(body) => api("support", body)}
          onClose={() => setSupportOpen(false)}
        />
      )}
      {helpOpen && (
        <div className="modal-backdrop">
          <section
            className="modal editor-help"
            aria-labelledby="editor-help-title"
          >
            <div className="section-heading">
              <h2 id="editor-help-title">
                {uiText("Editor help & shortcuts")}
              </h2>
              <IconButton
                label={uiText("Close help")}
                onClick={() => setHelpOpen(false)}
              >
                <X size={20} />
              </IconButton>
            </div>
            <p>
              {uiText(
                "Select clips or text on the timeline to edit them in the inspector. Your original media stays intact.",
              )}
            </p>
            <dl>
              <dt>{uiText("Play / pause")}</dt>
              <dd>
                <kbd>{uiText("Space")}</kbd>
              </dd>
              <dt>{uiText("Split")}</dt>
              <dd>
                <kbd>S</kbd>
              </dd>
              <dt>{uiText("Reset a slider")}</dt>
              <dd>
                {uiText("Focus or hover a slider and press ")}
                <kbd>R</kbd> {uiText(" to restore its default value.")}
              </dd>
              <dt>{uiText("Undo / redo")}</dt>
              <dd>
                <kbd>{uiText("⌘ / Ctrl Z")}</kbd> /{" "}
                <kbd>{uiText("⌘ / Ctrl Shift Z")}</kbd>
              </dd>
              <dt>{uiText("Zoom timeline")}</dt>
              <dd>
                {uiText(
                  "Pinch on your trackpad. Scroll sideways to move through the edit. Drag source library media or files from your desktop onto a timeline row to add them.",
                )}
              </dd>
              <dt>{uiText("Move / trim")}</dt>
              <dd>
                {uiText(
                  "Drag a clip to an insertion marker and release to move it. Drop outside the timeline to cancel. Drag edges to shorten or restore footage. Use arrow keys on an edge for precise trims; Alt + arrow moves a focused layer.",
                )}
              </dd>
              <dt>{uiText("Copy / paste")}</dt>
              <dd>
                {uiText(
                  "Ctrl/Cmd + C copies the selected clip, text or audio. Ctrl/Cmd + V pastes at the cursor in this edit. Typing fields keep normal copy and paste.",
                )}
              </dd>
              <dt>{uiText("Sliders")}</dt>
              <dd>
                {uiText(
                  "Drag near a major mark to snap and hold its value. Hold Alt to bypass snapping, or enter an exact value.",
                )}
              </dd>
              <dt>{uiText("Duplicate / delete")}</dt>
              <dd>
                {uiText(
                  "Select a clip or layer, then press Delete / Backspace or use the timeline toolbar. The final video clip is protected.",
                )}
              </dd>
              <dt>{uiText("Audio")}</dt>
              <dd>
                {uiText(
                  "Import sound in Audio, or use Extract audio in Clip settings. Extraction mutes the video and creates an independently editable sound track. Undo restores it. Record voice with the microphone beside Undo, then stop to add your take at its starting cursor position. Up to seven audio tracks can overlap.",
                )}
              </dd>
              <dt>{uiText("Text / auto captions")}</dt>
              <dd>
                {uiText(
                  "Text adds your own words. Auto captions recognizes speech. Select text on the timeline to change its words, font, style or timing.",
                )}
              </dd>
              <dt>{uiText("Overlays / filters / adjustments")}</dt>
              <dd>
                {uiText(
                  "Import overlay media; drag and resize it in the preview. Select a clip to change its look, speed and volume.",
                )}
              </dd>
              <dt>EditAI</dt>
              <dd>
                {uiText(
                  "Ask for changes in the EditAI tool. Review the result and Undo when needed.",
                )}
              </dd>
              <dt>{uiText("Save / export")}</dt>
              <dd>
                {uiText(
                  "Edits save automatically on this device. Export renders your timeline as a video; My Edits returns to your library.",
                )}
              </dd>
            </dl>
          </section>
        </div>
      )}
      {exportOpen && (
        <div className="modal-backdrop">
          <section className="modal">
            <div className="section-heading">
              <h2>{uiText("Ready for the world.")}</h2>
              <IconButton
                label={uiText("Close export")}
                onClick={() => setExportOpen(false)}
              >
                <X />
              </IconButton>
            </div>
            <p>{uiText("Export your finished video as an MP4.")}</p>
            <label>
              {uiText("Resolution")}
              <select
                aria-label={uiText("Export resolution")}
                value={resolution}
                onChange={(e) => setResolution(+e.target.value)}
              >
                <option value={0}>
                  {uiText("Original dimensions · best quality")}
                </option>
                <option value={854}>{uiText("480p · smaller file")}</option>
                <option value={1280}>720p</option>
                <option value={1920}>{uiText("1080p · full HD")}</option>
              </select>
            </label>
            <label>
              {uiText("Frame rate")}
              <select value={fps} onChange={(e) => setFps(+e.target.value)}>
                <option value={0}>
                  {uiText("Source frame rate · recommended")}
                </option>
                <option value={24}>{uiText("24 fps")}</option>
                <option value={30}>{uiText("30 fps")}</option>
                <option value={60}>{uiText("60 fps")}</option>
              </select>
            </label>
            <div className="export-detail">
              <span>{uiText("Duration")}</span>
              <strong>{time(total)}</strong>
              <span>{uiText("Format")}</span>
              <strong>{uiText("MP4 · H.264 + AAC")}</strong>
            </div>

            <Button onClick={() => void exportVideo()}>
              <Download size={17} />
              {uiText("Export video")}
            </Button>
          </section>
        </div>
      )}
      {privacy && (
        <div className="modal-backdrop">
          <section className="modal privacy-modal">
            <div className="section-heading">
              <h2>{uiText("Privacy & your data")}</h2>
              <IconButton
                label={uiText("Close privacy")}
                onClick={() => setPrivacy(false)}
              >
                <X />
              </IconButton>
            </div>
            <p>
              {desktop()
                ? uiText(
                    "EditAI Desktop copies new imports into its local project storage and renders with native FFmpeg. Older projects may need their original files. Credentials are encrypted with the OS credential vault.",
                  )
                : uiText(
                    "EditAI Web edits and renders in your browser. Drafts and source files are also stored in this browser’s IndexedDB. Clearing browser storage removes local files.",
                  )}
            </p>
            <h3>{uiText("Your account and cloud storage")}</h3>
            <p>
              {uiText(
                "Publik provides sign-in and AI plan connection. EditAI stores your project timelines and profile preferences.",
              )}{" "}
              {desktop()
                ? uiText(
                    "Desktop projects and source files are stored on this computer.",
                  )
                : uiText(
                    "Web automatically backs up new sources to your private cloud. Limits are 3 GB per file, 25 GB per edit, and 500 GB across 150 saved edits.",
                  )}{" "}
              {uiText(
                "Delete EditAI data in Settings to remove your projects, stored sources and encrypted credentials. Manage your Publik account and plan on publikhq.com.",
              )}
            </p>
            <h3>{uiText("AI processing")}</h3>
            <p>
              {uiText(
                "With your permission, EditAI servers process transcripts and reference frames for AI editing and summaries using Publik or your own OpenAI account. Transcription sends extracted audio to your selected provider. AI results may be saved to recover interrupted edits. Your own key is used transiently by the AI service. Provider terms and retention apply. Review edits and captions before sharing.",
              )}
            </p>
            <h3>{uiText("Usage")}</h3>
            <p>
              {uiText(
                "Support messages are sent through Resend to EditAI support. Your video files and transcripts are not attached.",
              )}
            </p>
            <p>
              {uiText(
                "Official Publik telemetry records genuine app use and can be disabled. EditAI also uses PostHog to measure onboarding, imports, caption generation and exports per visit. PostHog receives a temporary visit ID and the app platform. These events contain no account ID, footage, filenames, transcripts or prompts. EditAI honors Do Not Track and Global Privacy Control. No advertising trackers are installed.",
              )}
            </p>
            <h3>{uiText("Service limits")}</h3>
            <p>
              {uiText(
                "Keep copies of important originals and exports. Browser codec support, memory and device performance vary. This service does not guarantee native iOS HDR fidelity. Contact editaiapp@gmail.com for support or data questions.",
              )}
            </p>
            <a
              href="https://publikhq.com/privacy"
              target="_blank"
              rel="noreferrer"
            >
              {uiText("Publik privacy policy ↗")}
            </a>
          </section>
        </div>
      )}
      {busyUI}
      <div className="notification-stack">
        {busy &&
          ((firstCut &&
            firstCutTarget.current?.project.firstCutTask?.status ===
              "pending" &&
            screen !== "review") ||
            backgroundAI ||
            (chatWorking &&
              (screen !== "editor" || editorPanel !== "chat"))) && (
            <div className="toast operation-status" role="status">
              <EditAIMascot working size={40} />
              <div className="operation-status-copy">
                <p>
                  {uiText(busy)}
                  {firstCut && (
                    <span className="upload-loading-dots" aria-hidden="true">
                      {" "}
                      •••
                    </span>
                  )}
                </p>
                {firstCut && upload && (
                  <Button secondary onClick={viewFirstCut}>
                    {uiText("View progress")}
                  </Button>
                )}
                {firstCut && upload?.project.firstCutTask?.batchRunId && (
                  <Button secondary onClick={() => void cancelSavedEditing(upload.project, true).catch(fail)}>
                    {uiText("Cancel batch")}
                  </Button>
                )}
                {batchItemAbort.current && (
                  <Button secondary onClick={cancelActiveBatchItem}>
                    {uiText("Cancel this edit")}
                  </Button>
                )}
              </div>
              <IconButton
                label={uiText("Cancel current operation")}
                onClick={() => {
                  abort.current?.abort();
                  cancelFFmpeg();
                }}
              >
                <X size={14} />
              </IconButton>
            </div>
          )}
        {busy && !aiBusy && !firstCut && !chatWorking && (
          <div className="toast operation-status" role="status">
            <EditAIMascot working size={40} />
            <div>
              <p>
                {uiText(busy)}
                {progress > 0 ? ` · ${Math.round(progress * 100)}%` : ""}
              </p>
              {progress > 0 && (
                <progress value={progress} max={1} aria-label={uiText(busy)} />
              )}
            </div>
            {batchItemAbort.current && (
              <Button secondary onClick={cancelActiveBatchItem}>
                {uiText("Cancel this edit")}
              </Button>
            )}
            <IconButton
              label={uiText("Cancel current operation")}
              onClick={() => {
                abort.current?.abort();
                cancelFFmpeg();
              }}
            >
              <X size={14} />
            </IconButton>
          </div>
        )}
        {error && screen !== "review" && (
          <div className="toast error" role="alert">
            <CircleAlert size={16} />
            <div>
              <p>{uiText(error)}</p>
              {errorURL && (
                <a href={errorURL} target="_blank" rel="noreferrer">
                  {uiText("Continue on publik ↗")}
                </a>
              )}
            </div>
            <IconButton
              label={uiText("Dismiss error")}
              onClick={() => setError("")}
            >
              <X size={17} />
            </IconButton>
          </div>
        )}
        {notice && (
          <div
            className={
              "toast" + (cutCompleteNotice ? " cut-complete-notice" : "")
            }
            role="status"
          >
            {cutCompleteNotice ? (
              <EditAIMascot size={44} greeting interactive={false} />
            ) : (
              <Check size={20} />
            )}
            <div className="notice-copy">
              <p>{uiText(notice)}</p>
              {cutCompleteNotice && screen !== "editor" && (
                <Button secondary onClick={viewFirstCut}>
                  {uiText("View edit")}
                </Button>
              )}
            </div>
            <IconButton
              label={uiText("Dismiss notification")}
              onClick={() => setNotice("")}
            >
              <X size={17} />
            </IconButton>
          </div>
        )}
      </div>
    </AppThemeContext.Provider>
  );
}
