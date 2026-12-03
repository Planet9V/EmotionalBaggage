"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Download,
  Film,
  Loader2,
  RefreshCw,
  Trash2,
  Video,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ErrorLine } from "@/components/ui/states";
import { formatTimecode } from "./AssemblyVideoCompositor";
import type {
  AssemblyExperienceLevel,
  AssemblyPlan,
  AssemblyReadiness,
  VoiceAudioTier,
} from "@/lib/assembly/types";
import type { StatusTone } from "@/lib/statusTones";

/** Saved assembly video metadata returned by the readiness & videos API endpoints. */
export interface SavedAssemblyVideoClient {
  fileId: number;
  manifestFileId: number | null;
  name: string;
  mime: string;
  size: number;
  sha256: string;
  unitId: string;
  experienceLevel: AssemblyExperienceLevel;
  designFingerprint: string | null;
  durationSec: number | null;
  voiceTier: VoiceAudioTier | null;
  voiceProvider?: "kokoro" | "openrouter" | "espeak" | "browser" | null;
  voiceName?: string | null;
  transcodedFromFileId: number | null;
  stale: boolean;
  videoUrl: string;
  downloadUrl: string;
  manifestUrl: string | null;
  createdAt: string;
}

/** Voice synthesis capability info returned by `GET /api/projects/[id]/assembly/readiness`. */
export interface VoiceCapabilityClient {
  provider: "kokoro" | "openrouter" | "espeak" | "browser";
  tier: VoiceAudioTier;
  configured: boolean;
  model?: string;
  voice?: string;
  reason?: string;
}

/** Optional `.webm -> .mp4` transcode capability returned by `GET /api/projects/[id]/assembly/readiness`. */
export interface TranscodeCapabilityClient {
  available: boolean;
  configured: boolean;
  endpoint: string | null;
  reason?: string;
}

/** Response shape from `GET /api/projects/[id]/assembly/readiness`. */
export interface AssemblyReadinessPayload {
  projectId: string;
  projectName: string;
  stage: string;
  designFingerprint: string;
  readiness: AssemblyReadiness;
  plan: AssemblyPlan;
  voice: VoiceCapabilityClient;
  transcode: TranscodeCapabilityClient;
  savedVideos: SavedAssemblyVideoClient[];
  savedVideosByUnit: Record<string, SavedAssemblyVideoClient[]>;
}

/**
 * Performs a JSON `fetch()` with up to 3 automatic retries for transient network or 5xx errors
 * (skipping retries for 4xx/501 responses or user aborts) and logs failures to `console.error`.
 *
 * @param url - Request URL.
 * @param init - Standard `RequestInit` options.
 * @param maxAttempts - Maximum retry attempts (default `3`).
 * @returns Parsed JSON response body typed as `T`.
 */
export async function fetchAssemblyJson<T>(
  url: string,
  init?: RequestInit,
  maxAttempts = 3
): Promise<T> {
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetch(url, init);
      const text = await response.text();
      let parsed: unknown = null;
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = null;
        }
      }
      if (!response.ok) {
        const msg =
          parsed &&
          typeof parsed === "object" &&
          "error" in parsed &&
          typeof (parsed as { error?: unknown }).error === "string"
            ? (parsed as { error: string }).error
            : `Request failed (HTTP ${response.status})`;
        const err = new Error(msg) as Error & { status?: number };
        err.status = response.status;
        // Do not retry non-transient client errors or explicit 501 standalone responses
        if (response.status < 500 || response.status === 501) {
          throw err;
        }
        throw err;
      }
      return parsed as T;
    } catch (err) {
      lastError = err;
      if (init?.signal?.aborted) {
        throw err;
      }
      const status = (err as { status?: number } | null)?.status;
      const nonRetryable = typeof status === "number" && (status < 500 || status === 501);
      if (nonRetryable || attempt >= maxAttempts) {
        console.error(`[assembly.ui] Request failed (${url}):`, err);
        throw err instanceof Error ? err : new Error("Assembly API request failed.");
      }
      await new Promise((resolve) => setTimeout(resolve, 150 * attempt));
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Assembly API request failed.");
}

/**
 * Formats a byte size into a compact human-readable label (e.g. `4.2 MB`).
 *
 * @param bytes - File size in bytes.
 * @returns Formatted file size string.
 */
export function formatVideoSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Maps a `VoiceCapabilityClient.provider` or `VoiceAudioTier` to a user-facing label.
 *
 * @param voice - Capability info or voice tier string.
 * @returns Human-friendly label for the voice tier pill.
 */
export function voiceTierLabel(
  voice: Pick<VoiceCapabilityClient, "provider" | "tier"> | VoiceAudioTier | null | undefined
): string {
  if (!voice) return "Browser Speech + Captions";
  if (typeof voice === "string") {
    if (voice === "tier1_admin_tts") return "Neural TTS";
    if (voice === "tier2_espeak") return "Offline espeak-ng";
    return "Browser Speech + Captions";
  }
  if (voice.provider === "kokoro") return "Local Kokoro";
  if (voice.provider === "openrouter") return "OpenRouter TTS";
  if (voice.provider === "espeak") return "Offline espeak-ng";
  return "Browser Speech + Captions";
}

/**
 * Formats the voice engine & voice name badge for a saved assembly video card
 * (e.g. `"Kokoro · af_heart"`, `"OpenRouter · alloy"`, or falls back to `voiceTierLabel`).
 *
 * @param video - Saved video metadata containing optional `voiceProvider`, `voiceName`, and `voiceTier`.
 * @returns Human-readable voice badge label.
 */
export function formatSavedVideoVoiceBadge(
  video: Pick<SavedAssemblyVideoClient, "voiceProvider" | "voiceName" | "voiceTier">
): string {
  const provider = video.voiceProvider;
  const voiceName = video.voiceName?.trim();

  if (provider === "kokoro") {
    return voiceName ? `Kokoro · ${voiceName}` : "Local Kokoro";
  }
  if (provider === "openrouter") {
    return voiceName ? `OpenRouter · ${voiceName}` : "OpenRouter TTS";
  }
  if (provider === "espeak") {
    return voiceName ? `espeak-ng · ${voiceName}` : "Offline espeak-ng";
  }
  if (provider === "browser") {
    return "Browser Speech + Captions";
  }
  return voiceTierLabel(video.voiceTier);
}

/**
 * Maps an `AssemblyReadiness.state` value to its badge tone and label.
 *
 * @param state - Readiness state enum.
 * @returns `{ label, tone }` pair for `StatusBadge`.
 */
export function readinessBadgeMeta(
  state: AssemblyReadiness["state"]
): { label: string; tone: StatusTone } {
  if (state === "ready") return { label: "Ready", tone: "success" };
  if (state === "ready_with_warnings") return { label: "Ready with warnings", tone: "warning" };
  return { label: "Not ready", tone: "danger" };
}

/** Props for the reusable `SavedAssemblyVideosGallery` card list. */
export interface SavedAssemblyVideosGalleryProps {
  projectId: string;
  videos: SavedAssemblyVideoClient[];
  transcode: TranscodeCapabilityClient;
  /** Optional unit label lookup map (`unitId -> label`). */
  unitLabels?: Record<string, string>;
  /** Called after a successful `.webm -> .mp4` transcode so parent state can refresh. */
  onTranscoded?: (newVideo: SavedAssemblyVideoClient) => void;
  /** Called after a saved video is deleted so parent state can refresh. */
  onDeleted?: (deletedFileId: number) => void;
  /** Compact visual mode for banners. */
  compact?: boolean;
}

/**
 * Renders saved Guided Assembly videos with inline `<video controls>` playback (Range 206),
 * download links, staleness badges, and optional server `.webm -> .mp4` transcoding.
 *
 * @param props - Video list, transcode capability, and refresh callback.
 * @returns Video gallery grid or empty hint.
 */
export function SavedAssemblyVideosGallery({
  projectId,
  videos,
  transcode,
  unitLabels,
  onTranscoded,
  onDeleted,
  compact = false,
}: SavedAssemblyVideosGalleryProps): React.JSX.Element {
  const [transcodingId, setTranscodingId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const handleTranscode = useCallback(
    async (video: SavedAssemblyVideoClient) => {
      setTranscodingId(video.fileId);
      setActionError(null);
      setActionNotice(null);
      try {
        const res = await fetchAssemblyJson<{
          video: SavedAssemblyVideoClient;
          alreadyMp4?: boolean;
        }>(
          `/api/projects/${encodeURIComponent(projectId)}/assembly/videos/${video.fileId}/transcode`,
          { method: "POST" }
        );
        setActionNotice(
          res.alreadyMp4
            ? `${video.name} is already MP4.`
            : `Converted ${video.name} to ${res.video.name}.`
        );
        onTranscoded?.(res.video);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to transcode video to MP4.";
        setActionError(msg);
      } finally {
        setTranscodingId(null);
      }
    },
    [onTranscoded, projectId]
  );

  const handleDelete = useCallback(
    async (video: SavedAssemblyVideoClient) => {
      setDeletingId(video.fileId);
      setActionError(null);
      setActionNotice(null);
      try {
        await fetchAssemblyJson<{ ok: boolean }>(
          `/api/projects/${encodeURIComponent(projectId)}/assembly/videos/${video.fileId}`,
          { method: "DELETE" }
        );
        setConfirmDeleteId(null);
        setActionNotice(`Deleted ${video.name}.`);
        onDeleted?.(video.fileId);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to delete assembly video.";
        setActionError(msg);
      } finally {
        setDeletingId(null);
      }
    },
    [onDeleted, projectId]
  );

  if (videos.length === 0) {
    return (
      <p className="text-xs text-muted">
        No assembly videos saved yet. Generate a narrated top-down 3D video to preview and download it here.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {actionNotice && (
        <p
          role="status"
          className="rounded-md border border-hairline bg-success-soft px-3 py-2 text-xs text-success"
        >
          {actionNotice}
        </p>
      )}
      {actionError && <ErrorLine>{actionError}</ErrorLine>}

      <div className={compact ? "grid gap-3 md:grid-cols-2" : "grid gap-4 lg:grid-cols-2"}>
        {videos.map((video) => {
          const isWebm = video.mime.toLowerCase().startsWith("video/webm");
          const isMp4 = video.mime.toLowerCase().startsWith("video/mp4");
          const isTranscoding = transcodingId === video.fileId;
          const isDeleting = deletingId === video.fileId;
          const isConfirmingDelete = confirmDeleteId === video.fileId;
          const unitLabel = unitLabels?.[video.unitId] || (video.unitId === "main" ? "Main Unit" : `Unit ${video.unitId}`);
          const transcodeDisabledReason =
            transcode.reason ||
            "Server .webm -> .mp4 conversion requires the Hardware Engine ffmpeg service online.";

          return (
            <Card
              key={video.fileId}
              variant="well"
              className="flex flex-col gap-2.5 p-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-primary" title={video.name}>
                    {video.name}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline" className="text-[10px]">
                      {unitLabel}
                    </Badge>
                    <Badge variant="secondary" className="text-[10px] capitalize">
                      {video.experienceLevel}
                    </Badge>
                    <Badge variant="outline" className="text-[10px]">
                      {isMp4 ? "MP4" : isWebm ? "WebM" : video.mime}
                    </Badge>
                    {(video.voiceTier || video.voiceProvider) && (
                      <Badge variant="outline" className="text-[10px]">
                        {formatSavedVideoVoiceBadge(video)}
                      </Badge>
                    )}
                    {video.stale && (
                      <StatusBadge tone="warning" className="gap-1 text-[10px] py-0 px-2">
                        <AlertTriangle className="h-3 w-3" aria-hidden />
                        Stale
                      </StatusBadge>
                    )}
                  </div>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-muted">
                  {video.durationSec ? formatTimecode(video.durationSec) : "--:--"} · {formatVideoSize(video.size)}
                </span>
              </div>

              <div className="overflow-hidden rounded-lg border border-hairline bg-black">
                <video
                  controls
                  preload="metadata"
                  src={video.videoUrl}
                  aria-label={`Saved assembly video ${video.name}`}
                  className="aspect-video w-full bg-black object-contain"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Button asChild variant="outline" size="xs">
                    <a href={video.downloadUrl} download={video.name}>
                      <Download className="h-3.5 w-3.5" aria-hidden />
                      Download
                    </a>
                  </Button>

                  {isWebm && (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={!transcode.available || isTranscoding || isDeleting}
                      title={!transcode.available ? transcodeDisabledReason : "Convert WebM to H.264/AAC MP4"}
                      onClick={() => void handleTranscode(video)}
                    >
                      {isTranscoding ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                      ) : (
                        <Film className="h-3.5 w-3.5" aria-hidden />
                      )}
                      {isTranscoding ? "Converting…" : "Convert .webm → .mp4"}
                    </Button>
                  )}

                  {!isConfirmingDelete ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      disabled={isDeleting || isTranscoding}
                      aria-label={`Delete ${video.name}`}
                      onClick={() => {
                        setActionError(null);
                        setConfirmDeleteId(video.fileId);
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      Delete
                    </Button>
                  ) : (
                    <div className="inline-flex items-center gap-1">
                      <Button
                        type="button"
                        variant="destructive"
                        size="xs"
                        disabled={isDeleting}
                        aria-label={`Confirm Delete ${video.name}`}
                        onClick={() => void handleDelete(video)}
                      >
                        {isDeleting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        )}
                        {isDeleting ? "Deleting…" : "Confirm Delete"}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        disabled={isDeleting}
                        aria-label={`Cancel delete ${video.name}`}
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  )}
                </div>

                {video.stale && (
                  <span className="text-[11px] text-warning">
                    Design changed since recording
                  </span>
                )}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

/** Props for `SavedAssemblyVideosBanner` mounted on `04 Prototype -> Assembly`. */
export interface SavedAssemblyVideosBannerProps {
  projectId: string;
}

/**
 * Compact saved-video player and transcode banner mounted above `ItemsView` on
 * `04 Prototype -> Assembly` for electronics concepts.
 *
 * Renders nothing when the concept is not applicable for Guided Assembly.
 *
 * @param props - Active Shipwright concept `projectId`.
 * @returns Banner card with saved videos and deep-link to `#virtual-assembly`, or `null`.
 */
export function SavedAssemblyVideosBanner({
  projectId,
}: SavedAssemblyVideosBannerProps): React.JSX.Element | null {
  const [data, setData] = useState<AssemblyReadinessPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const payload = await fetchAssemblyJson<AssemblyReadinessPayload>(
        `/api/projects/${encodeURIComponent(projectId)}/assembly/readiness`
      );
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load saved assembly videos.");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  if (loading) {
    return (
      <Card variant="flat" className="mb-5 p-4">
        <div className="flex items-center gap-2 text-xs text-muted">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
          Loading virtual assembly videos…
        </div>
      </Card>
    );
  }

  if (error) {
    return (
      <div className="mb-5 space-y-2">
        <ErrorLine>{error}</ErrorLine>
      </div>
    );
  }

  if (!data || !data.readiness.applicable) {
    return null;
  }

  const badge = readinessBadgeMeta(data.readiness.state);
  const unitLabels: Record<string, string> = {};
  for (const u of data.plan.units) {
    unitLabels[u.unitId] = u.label;
  }

  return (
    <Card variant="flat" className="mb-6 space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Video className="h-4 w-4 text-link" aria-hidden />
          <h2 className="text-sm font-semibold tracking-tight text-primary">
            Virtual Assembly Videos
          </h2>
          <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
          <Badge variant="outline" className="text-[11px]">
            {voiceTierLabel(data.voice)}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => void load()}
            aria-label="Refresh assembly videos"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden />
            Refresh
          </Button>
          <Button asChild variant="outline" size="xs">
            <Link href="/s/prototype/wiring#virtual-assembly">
              Open Virtual Assembly Studio
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </Button>
        </div>
      </div>

      {data.savedVideos.length > 0 ? (
        <SavedAssemblyVideosGallery
          projectId={projectId}
          videos={data.savedVideos}
          transcode={data.transcode}
          unitLabels={unitLabels}
          onTranscoded={() => void load()}
          onDeleted={() => void load()}
          compact
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-hairline bg-subtle px-3.5 py-3">
          <p className="text-xs text-secondary">
            Generate a top-down translucent 3D wiring &amp; soldering video with synchronized narration from the Build Sheet.
          </p>
          <Button asChild size="xs">
            <Link href="/s/prototype/wiring#virtual-assembly">
              Record Assembly Video
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </Button>
        </div>
      )}
    </Card>
  );
}
