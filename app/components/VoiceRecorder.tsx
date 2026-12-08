"use client";
import { t as uiText } from "@/lib/editor/i18n";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { IconButton } from "./ui";
import { wavFile } from "@/lib/editor/voice";
import { prepareLiveDictation, startLiveDictation } from "@/lib/editor/live-dictation";
export function VoiceRecorder({
  maxDuration,
  dictation = false,
  beforeStart,
  onStart,
  onRecorded,
  onError,
  language = "auto",
  onPreview,
  onDictated,
}: {
  maxDuration: number;
  dictation?: boolean;
  beforeStart?: () => void;
  onStart?: () => void;
  onRecorded: (file: File, signal: AbortSignal) => Promise<void>;
  onError: (error: unknown) => void;
  language?: string;
  onPreview?: (text: string) => void;
  onDictated?: (text: string) => void;
}) {
  const [state, setState] = useState<
    "idle" | "requesting" | "recording" | "saving"
  >("idle");
  const callbacks = useRef({ onRecorded, onError, onPreview, onDictated });
  useLayoutEffect(() => {
    callbacks.current = { onRecorded, onError, onPreview, onDictated };
  }, [onRecorded, onError, onPreview, onDictated]);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lifetime = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => {
      controller.abort();
      callbacks.current.onPreview?.("");
      if (timer.current) clearTimeout(timer.current);
      if (recorder.current?.state === "recording") recorder.current.stop();
      stream.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  async function start() {
    const signal = lifetime.current?.signal;
    if (!signal || signal.aborted) return;
    setState("requesting");
    try {
      beforeStart?.();
      if (
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === "undefined"
      )
        throw Error("Microphone recording is unavailable on this device.");
      const local = dictation ? prepareLiveDictation(language) : undefined;
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (signal.aborted) {
        media.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = media;
      const recognition = await local;
      if (signal.aborted) return;
      const mime = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find(
        (m) => MediaRecorder.isTypeSupported(m),
      );
      const r = new MediaRecorder(media, mime ? { mimeType: mime } : undefined);
      recorder.current = r;
      const chunks: Blob[] = [];
      let recordingFailed = false;
      let live: ReturnType<typeof startLiveDictation>;
      r.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      r.onstop = async () => {
        if (timer.current) clearTimeout(timer.current);
        if (signal.aborted) return;
        setState("saving");
        let context: AudioContext | undefined;
        try {
          const result = await live?.finish();
          media.getTracks().forEach((t) => t.stop());
          if (signal.aborted) return;
          if (result) {
            callbacks.current.onDictated?.(result);
            return;
          }
          if (recordingFailed) return;
          context = new AudioContext(dictation ? { sampleRate: 16000 } : undefined);
          const decoded = await context.decodeAudioData(
            await new Blob(chunks, { type: r.mimeType }).arrayBuffer(),
          );
          if (decoded.duration < 0.1)
            throw Error("Record a little longer before stopping.");
          const samples = decoded.getChannelData(0);
          const file = wavFile(
            samples,
            decoded.sampleRate,
            dictation
              ? "Eva prompt.wav"
              : `Voice recording ${new Date().toLocaleTimeString().replaceAll(":", "-")}.wav`,
          );
          if (!signal.aborted) await callbacks.current.onRecorded(file, signal);
        } catch (error) {
          if (!signal.aborted) {
            const partial = live?.preview();
            if (partial) callbacks.current.onDictated?.(partial);
            callbacks.current.onError(error);
          }
        } finally {
          await context?.close();
          if (!signal.aborted) {
            callbacks.current.onPreview?.("");
            setState("idle");
          }
        }
      };
      r.onerror = () => {
        recordingFailed = true;
        if (!signal.aborted)
          callbacks.current.onError(
            Error(
              "Microphone recording stopped unexpectedly. Please try again.",
            ),
          );
        if (r.state === "recording") r.stop();
      };
      onStart?.();
      r.start();
      if (recognition)
        live = startLiveDictation(
          recognition,
          media.getAudioTracks()[0],
          (text) => callbacks.current.onPreview?.(text),
          signal,
        );
      setState("recording");
      timer.current = setTimeout(
        () => {
          if (r.state === "recording") r.stop();
        },
        Math.min(600, Math.max(0.1, maxDuration)) * 1000,
      );
    } catch (error) {
      stream.current?.getTracks().forEach((t) => t.stop());
      if (!signal.aborted) {
        setState("idle");
        onError(
          error instanceof DOMException && error.name === "NotAllowedError"
            ? Error(
                "Microphone access was denied. Allow microphone access in your device or browser settings to record audio.",
              )
            : error,
        );
      }
    }
  }
  const recording = state === "recording";
  return (
    <div
      className={`voice-recorder${dictation ? " prompt-voice-recorder" : ""}${recording ? " is-recording" : ""}`}
    >
      <IconButton
        label={
          recording
            ? uiText(dictation ? "Stop dictation" : "Stop recording")
            : state === "saving"
              ? uiText(dictation ? "Transcribing voice" : "Saving recording")
              : uiText(dictation ? "Dictate message" : "Record voice")
        }
        disabled={state === "saving" || state === "requesting"}
        onClick={() => {
          if (recording) recorder.current?.stop();
          else void start();
        }}
      >
        {recording ? <Square size={15} /> : <Mic size={17} />}
      </IconButton>
      <span className="mic-recording-dot" aria-hidden="true" />
      <span className="sr-only" role="status">
        {recording
          ? uiText("Recording microphone audio")
          : state === "saving" && dictation
            ? uiText("Transcribing voice")
            : ""}
      </span>
    </div>
  );
}
