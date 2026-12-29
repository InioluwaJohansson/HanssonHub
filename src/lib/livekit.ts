import {
  ConnectionState,
  DisconnectReason,
  LocalTrackPublication,
  Participant,
  RemoteParticipant,
  Room,
  RoomEvent,
  RoomOptions,
  Track,
  TrackPublishOptions,
} from 'livekit-client';
import { apiFetch } from '../api/client';
import {
  CallParticipantDto,
  LiveKitEnsureRoomResponseDto,
  LiveKitParticipantDto,
  LiveKitTokenResponseDto,
} from '../types';

export const LIVEKIT_MAX_DATA_CHANNEL_BYTES = 16 * 1024;
const LIVEKIT_JOIN_CANCELLED_MESSAGE = 'LIVEKIT_JOIN_CANCELLED';
const disconnectingRooms = new WeakSet<Room>();
const roomIceCleanupMap = new WeakMap<Room, () => void>();
const roomPublishQueues = new WeakMap<Room, Promise<unknown>>();

const SINGLE_TRACK_PUBLISH_OPTIONS: TrackPublishOptions = {
  simulcast: false,
  backupCodec: false,
  stopMicTrackOnMute: false,
  red: false,
};

export interface LiveKitMappedParticipantTrack {
  identity: string;
  name: string;
  personId: number;
  hasAudio: boolean;
  hasVideo: boolean;
  isScreenSharing: boolean;
  isMuted: boolean;
  isSpeaking: boolean;
  audioTrackIds: string[];
  videoTrackIds: string[];
  mediaStream: MediaStream | null;
  trackSignature: string;
}

export interface LiveKitLocalMediaSnapshot {
  localMediaStream: MediaStream | null;
  localTrackSignature: string;
  screenMediaStream: MediaStream | null;
  screenTrackSignature: string;
}

export interface LiveKitTrackPublicationStatus {
  source: Track.Source;
  published: boolean;
  sid: string | null;
  isMuted: boolean;
  readyState: MediaStreamTrackState | 'none';
  hasLiveTrack: boolean;
}

export function isLiveKitJoinCancelledError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.message === LIVEKIT_JOIN_CANCELLED_MESSAGE || err.name === 'LiveKitJoinCancelled')
  );
}

function createJoinCancelledError(): Error {
  const err = new Error(LIVEKIT_JOIN_CANCELLED_MESSAGE);
  err.name = 'LiveKitJoinCancelled';
  return err;
}

function isLiveKitDebugEnabled(): boolean {
  try {
    if (import.meta.env?.DEV) return true;
    if (typeof window !== 'undefined') {
      if (window.localStorage?.getItem('livekit_debug') === 'true') return true;
      const params = new URLSearchParams(window.location.search);
      if (params.get('livekitDebug') === '1') return true;
    }
  } catch {}
  return false;
}

/**
 * Optional diagnostic mode to force TURN/relay ICE transport.
 * Disabled by default; never forced permanently.
 * Enable via localStorage.setItem('livekit_force_relay', 'true') or ?livekitRelay=1.
 */
export function shouldForceLiveKitRelay(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    if (window.localStorage?.getItem('livekit_force_relay') === 'true') return true;
    const params = new URLSearchParams(window.location.search);
    if (params.get('livekitRelay') === '1') return true;
  } catch {}
  return false;
}

function redactServerUrlForLog(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
  } catch {
    return rawUrl ? rawUrl.split('?')[0] : '';
  }
}

function sanitizeErrorForLog(err: unknown): Record<string, unknown> {
  if (!err) return { message: 'unknown' };
  if (typeof err === 'object') {
    const e = err as Record<string, unknown>;
    return {
      name: typeof e.name === 'string' ? e.name : undefined,
      message: typeof e.message === 'string' ? e.message.slice(0, 300) : String(err).slice(0, 300),
      code: e.code,
    };
  }
  return { message: String(err).slice(0, 300) };
}

function formatDisconnectReason(reason?: DisconnectReason | unknown): string {
  if (reason === undefined || reason === null) return 'UNKNOWN';
  if (typeof reason === 'number' && reason in DisconnectReason) {
    return String(DisconnectReason[reason]);
  }
  return String(reason);
}

export function logLiveKit(event: string, details?: Record<string, unknown>): void {
  if (!isLiveKitDebugEnabled()) return;
  if (details) {
    console.info(`[LiveKit] ${event}`, details);
  } else {
    console.info(`[LiveKit] ${event}`);
  }
}

export function warnLiveKit(event: string, details?: Record<string, unknown>): void {
  if (!isLiveKitDebugEnabled()) return;
  if (details) {
    console.warn(`[LiveKit] ${event}`, details);
  } else {
    console.warn(`[LiveKit] ${event}`);
  }
}

/**
 * Guard helper for any future data-channel sends so oversized payloads
 * or base64 media never trigger SCTP failures.
 */
export function validateDataChannelPayload(payload: Uint8Array | string): {
  ok: boolean;
  byteLength: number;
  reason?: string;
} {
  const byteLength =
    typeof payload === 'string'
      ? new TextEncoder().encode(payload).byteLength
      : payload.byteLength;
  if (byteLength > LIVEKIT_MAX_DATA_CHANNEL_BYTES) {
    return {
      ok: false,
      byteLength,
      reason: `Payload (${byteLength} bytes) exceeds safe SCTP limit (${LIVEKIT_MAX_DATA_CHANNEL_BYTES} bytes).`,
    };
  }
  return { ok: true, byteLength };
}

function unwrapEnvelope<T>(raw: any): T {
  if (raw && typeof raw === 'object' && 'data' in raw && raw.data !== undefined && raw.data !== null) {
    return raw.data as T;
  }
  return raw as T;
}

function normalizeTokenResponse(raw: any): LiveKitTokenResponseDto {
  const src = unwrapEnvelope<any>(raw) || {};
  return {
    serverUrl: src.serverUrl ?? src.ServerUrl ?? '',
    participantToken: src.participantToken ?? src.ParticipantToken ?? '',
    roomName: src.roomName ?? src.RoomName ?? '',
    identity: src.identity ?? src.Identity ?? '',
    expiresAtUtc: src.expiresAtUtc ?? src.ExpiresAtUtc ?? '',
  };
}

function normalizeParticipantList(raw: any): LiveKitParticipantDto[] {
  const unwrapped = unwrapEnvelope<any>(raw);
  const list = Array.isArray(unwrapped)
    ? unwrapped
    : Array.isArray(unwrapped?.participants)
      ? unwrapped.participants
      : [];
  return list
    .map((item: any) => ({
      identity: String(item?.identity ?? item?.Identity ?? '').trim(),
      name: String(item?.name ?? item?.Name ?? '').trim(),
    }))
    .filter((p: LiveKitParticipantDto) => Boolean(p.identity));
}

function normalizeEnsureRoomResponse(raw: any, fallbackCallId: number): LiveKitEnsureRoomResponseDto {
  const src = unwrapEnvelope<any>(raw) || {};
  return {
    callId: Number(src.callId ?? src.CallId ?? fallbackCallId),
    roomName: String(src.roomName ?? src.RoomName ?? ''),
    createdOrAlreadyExists: Boolean(
      src.createdOrAlreadyExists ?? src.CreatedOrAlreadyExists ?? true
    ),
  };
}

export async function ensureLiveKitRoom(callId: number): Promise<LiveKitEnsureRoomResponseDto> {
  const res = await apiFetch<any>(`/Live/EnsureRoom?callId=${encodeURIComponent(String(callId))}`, {
    method: 'POST',
    body: '',
  });
  return normalizeEnsureRoomResponse(res, callId);
}

export async function getLiveKitToken(callId: number): Promise<LiveKitTokenResponseDto> {
  const res = await apiFetch<any>(`/Live/Token?callId=${encodeURIComponent(String(callId))}`, {
    method: 'POST',
    body: '',
  });
  const credentials = normalizeTokenResponse(res);
  if (!credentials.serverUrl || !credentials.participantToken) {
    throw new Error('LiveKit token response is missing serverUrl or participantToken');
  }
  logLiveKit('Token received', {
    callId,
    roomName: credentials.roomName,
    identity: credentials.identity,
    serverUrl: redactServerUrlForLog(credentials.serverUrl),
    expiresAtUtc: credentials.expiresAtUtc,
  });
  return credentials;
}

export async function getLiveKitParticipants(callId: number): Promise<LiveKitParticipantDto[]> {
  const res = await apiFetch<any>(`/Live/Participants?callId=${encodeURIComponent(String(callId))}`, {
    method: 'GET',
  });
  return normalizeParticipantList(res);
}

function hashIdentityToNegativeId(identity: string): number {
  let hash = 0;
  for (let i = 0; i < identity.length; i += 1) {
    hash = (hash * 31 + identity.charCodeAt(i)) | 0;
  }
  const positive = Math.abs(hash) || 1;
  return -positive;
}

export interface KnownCallParticipantIdentity {
  personId?: number;
  externalPersonId?: string;
  userId?: string;
  fullName?: string;
  userName?: string;
  email?: string;
  profileImage?: string;
}

/**
 * Maps a LiveKit participant identity/name to the app's numeric personId.
 * Re-evaluates cached negative fallback IDs if a real positive ID can now be resolved.
 */
export function resolveLiveKitPersonId(
  identity: string,
  name: string,
  knownParticipants: KnownCallParticipantIdentity[],
  existingMap?: Record<string, number>,
  options?: { isGroup?: boolean; currentUserId?: number }
): number {
  const cleanId = String(identity || '').trim();
  if (!cleanId) return 0;

  if (existingMap && existingMap[cleanId] !== undefined && existingMap[cleanId] > 0) {
    return existingMap[cleanId];
  }

  // Exact numeric identity (e.g. "42")
  if (/^\d+$/.test(cleanId)) {
    const parsed = Number(cleanId);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }

  // Prefixed numeric identity (e.g. "person-42", "person:42", "user_42", "p42", "42:web")
  const match =
    cleanId.match(/^(?:person|user|member|p)[:_-]?(\d+)(?:[:_-].*)?$/i) ||
    cleanId.match(/^(\d+)[:_-]/);
  if (match && match[1]) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }

  const normalize = (v?: string) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const lowerIdentity = normalize(cleanId);
  const lowerName = normalize(name);

  for (const p of knownParticipants) {
    const pid = Number(p.personId);
    if (!Number.isFinite(pid) || pid <= 0) continue;
    const extId = normalize(p.externalPersonId);
    const uId = normalize(p.userId);
    const uName = normalize(p.userName);
    const email = normalize(p.email);
    const fName = normalize(p.fullName);
    if (extId && (extId === lowerIdentity || (lowerName && extId === lowerName))) return pid;
    if (uId && uId === lowerIdentity) return pid;
    if (uName && (uName === lowerIdentity || (lowerName && uName === lowerName))) return pid;
    if (email && (email === lowerIdentity || (lowerName && email === lowerName))) return pid;
    if (lowerName && fName && fName === lowerName) return pid;
    if (fName && fName === lowerIdentity) return pid;
  }

  // For 1-on-1 calls, if there is exactly one remote known participant, map directly to them
  // so a single remote user never splits into two separate participant routes.
  if (options && options.isGroup === false) {
    const remoteIds = new Set<number>();
    for (const p of knownParticipants) {
      const pid = Number(p.personId);
      if (Number.isFinite(pid) && pid > 0 && (!options.currentUserId || pid !== options.currentUserId)) {
        remoteIds.add(pid);
      }
    }
    if (remoteIds.size === 1) {
      const [onlyRemotePid] = Array.from(remoteIds);
      if (onlyRemotePid > 0) return onlyRemotePid;
    }
  }

  return hashIdentityToNegativeId(cleanId);
}

function getLiveMediaStreamTrack(
  participant: Participant,
  source: Track.Source
): MediaStreamTrack | null {
  const pub = participant.getTrackPublication(source);
  const track = pub?.track?.mediaStreamTrack;
  if (!track || track.readyState === 'ended' || pub?.isMuted) return null;
  return track;
}

export function verifyLocalTrackPublication(
  room: Room,
  source: Track.Source
): LiveKitTrackPublicationStatus {
  const pub = room.localParticipant.getTrackPublication(source);
  const msTrack = pub?.track?.mediaStreamTrack;
  const readyState: MediaStreamTrackState | 'none' = msTrack ? msTrack.readyState : 'none';
  return {
    source,
    published: Boolean(pub && pub.track),
    sid: pub?.trackSid || null,
    isMuted: pub ? pub.isMuted : true,
    readyState,
    hasLiveTrack: Boolean(msTrack && msTrack.readyState === 'live'),
  };
}

export function extractLocalMediaSnapshot(room: Room): LiveKitLocalMediaSnapshot {
  const lp = room.localParticipant;
  const micTrack = getLiveMediaStreamTrack(lp, Track.Source.Microphone);
  const camTrack = getLiveMediaStreamTrack(lp, Track.Source.Camera);
  const screenTrack = getLiveMediaStreamTrack(lp, Track.Source.ScreenShare);

  const localTracks: MediaStreamTrack[] = [];
  if (micTrack) localTracks.push(micTrack);
  if (camTrack) localTracks.push(camTrack);

  const localTrackSignature = localTracks.map((t) => `${t.kind}:${t.id}`).sort().join('|');
  const localMediaStream = localTracks.length > 0 ? new MediaStream(localTracks) : null;

  const screenTrackSignature = screenTrack ? `${screenTrack.kind}:${screenTrack.id}` : '';
  const screenMediaStream = screenTrack ? new MediaStream([screenTrack]) : null;

  return {
    localMediaStream,
    localTrackSignature,
    screenMediaStream,
    screenTrackSignature,
  };
}

export function extractRemoteParticipantTracks(
  participant: RemoteParticipant,
  personId: number,
  activeSpeakerIdentities: Set<string>
): LiveKitMappedParticipantTrack {
  let primaryMicAudioTrack: MediaStreamTrack | null = null;
  let fallbackAudioTrack: MediaStreamTrack | null = null;
  let primaryCameraVideoTrack: MediaStreamTrack | null = null;
  let primaryScreenVideoTrack: MediaStreamTrack | null = null;
  let hasCameraPub = false;
  let hasScreenPub = false;
  let isMicMuted = true;
  let sawMicPub = false;

  participant.trackPublications.forEach((pub) => {
    if (pub.source === Track.Source.Microphone) {
      sawMicPub = true;
      isMicMuted = pub.isMuted;
    }
    const msTrack = pub.track?.mediaStreamTrack;
    const isLive = Boolean(msTrack && msTrack.readyState !== 'ended' && pub.isSubscribed && !pub.isMuted);

    if (pub.kind === Track.Kind.Audio && isLive && msTrack) {
      if (pub.source === Track.Source.Microphone) {
        if (!primaryMicAudioTrack) primaryMicAudioTrack = msTrack;
      } else if (!fallbackAudioTrack) {
        fallbackAudioTrack = msTrack;
      }
    } else if (pub.kind === Track.Kind.Video) {
      if (pub.source === Track.Source.ScreenShare) {
        if (!pub.isMuted) hasScreenPub = true;
        if (isLive && msTrack && !primaryScreenVideoTrack) primaryScreenVideoTrack = msTrack;
      } else {
        if (!pub.isMuted) hasCameraPub = true;
        if (isLive && msTrack && !primaryCameraVideoTrack) primaryCameraVideoTrack = msTrack;
      }
    }
  });

  // Streamline to at most ONE canonical audio track and ONE canonical video track per participant
  const selectedAudioTrack = primaryMicAudioTrack || fallbackAudioTrack;
  const selectedVideoTrack = primaryScreenVideoTrack || primaryCameraVideoTrack;
  const audioTracks: MediaStreamTrack[] = selectedAudioTrack ? [selectedAudioTrack] : [];
  const activeVideoTracks: MediaStreamTrack[] = selectedVideoTrack ? [selectedVideoTrack] : [];
  const combinedTracks = [...audioTracks, ...activeVideoTracks];
  const audioTrackIds = audioTracks.map((t) => t.id);
  const videoTrackIds = activeVideoTracks.map((t) => t.id);
  const trackSignature = combinedTracks.map((t) => `${t.kind}:${t.id}`).sort().join('|');

  return {
    identity: participant.identity,
    name: participant.name || participant.identity,
    personId,
    hasAudio: audioTracks.length > 0,
    hasVideo: activeVideoTracks.length > 0 || hasCameraPub || hasScreenPub,
    isScreenSharing: Boolean(primaryScreenVideoTrack) || hasScreenPub,
    isMuted: sawMicPub ? isMicMuted : !participant.isMicrophoneEnabled,
    isSpeaking: activeSpeakerIdentities.has(participant.identity) || participant.isSpeaking,
    audioTrackIds,
    videoTrackIds,
    mediaStream: combinedTracks.length > 0 ? new MediaStream(combinedTracks) : null,
    trackSignature,
  };
}

export interface CallMediaPermissionResult {
  stream: MediaStream | null;
  audioGranted: boolean;
  cameraGranted: boolean;
  error?: string;
}

/**
 * Explicitly requests camera and microphone permissions from the browser.
 * Stops probe tracks immediately unless `keepVideoTrack` (video preview) or `keepAudioTrack` is requested,
 * so LiveKit remains the single owner of active media tracks during calls.
 */
export async function requestCallMediaPermissions(options: {
  keepVideoTrack: boolean;
  keepAudioTrack?: boolean;
}): Promise<CallMediaPermissionResult> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return {
      stream: null,
      audioGranted: false,
      cameraGranted: false,
      error: 'Camera and microphone are not supported in this browser.',
    };
  }

  const keepAudio = Boolean(options.keepAudioTrack);
  const keepVideo = Boolean(options.keepVideoTrack);

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: true,
    });
    const audioGranted = stream.getAudioTracks().length > 0;
    const cameraGranted = stream.getVideoTracks().length > 0;

    if (!keepAudio) {
      stream.getAudioTracks().forEach((track) => {
        try {
          track.stop();
          stream.removeTrack(track);
        } catch {}
      });
    }
    if (!keepVideo) {
      stream.getVideoTracks().forEach((track) => {
        try {
          track.stop();
          stream.removeTrack(track);
        } catch {}
      });
    }
    const retainedTracks = stream.getTracks();
    return {
      stream: retainedTracks.length > 0 ? stream : null,
      audioGranted,
      cameraGranted,
    };
  } catch (err: any) {
    const errName = String(err?.name || '');
    const isDenied = errName === 'NotAllowedError' || errName === 'PermissionDeniedError';
    warnLiveKit('Combined camera+mic permission request failed', sanitizeErrorForLog(err));

    // Try audio-only fallback so the call can still proceed if camera is missing/unavailable
    try {
      const audioStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false,
      });
      const audioGranted = audioStream.getAudioTracks().length > 0;
      if (!keepAudio) {
        audioStream.getAudioTracks().forEach((track) => {
          try {
            track.stop();
            audioStream.removeTrack(track);
          } catch {}
        });
      }
      const retainedTracks = audioStream.getTracks();
      return {
        stream: retainedTracks.length > 0 ? audioStream : null,
        audioGranted,
        cameraGranted: false,
        error: isDenied
          ? 'Camera permission was denied. Please allow camera access for video calls.'
          : 'Camera could not be accessed.',
      };
    } catch (audioErr: any) {
      warnLiveKit('Audio permission request failed', sanitizeErrorForLog(audioErr));
      return {
        stream: null,
        audioGranted: false,
        cameraGranted: false,
        error: isDenied
          ? 'Camera and microphone permissions were denied. Please allow access in your browser settings.'
          : err?.message || 'Unable to access camera and microphone.',
      };
    }
  }
}

/**
 * Unlocks LiveKit remote audio playback in response to browser autoplay policies.
 */
export async function ensureRoomAudioPlayback(room: Room | null): Promise<boolean> {
  if (!room) return true;
  if (room.canPlaybackAudio) return true;
  try {
    await room.startAudio();
    logLiveKit('startAudio resolved', {
      roomName: room.name,
      canPlaybackAudio: room.canPlaybackAudio,
    });
    return room.canPlaybackAudio;
  } catch (err) {
    warnLiveKit('startAudio blocked (awaiting user gesture)', {
      roomName: room.name,
      ...sanitizeErrorForLog(err),
    });
    return room.canPlaybackAudio;
  }
}

function attachIceStateDiagnostics(room: Room): void {
  if (!isLiveKitDebugEnabled()) return;
  try {
    const existingCleanup = roomIceCleanupMap.get(room);
    if (existingCleanup) {
      existingCleanup();
      roomIceCleanupMap.delete(room);
    }

    const engine = (room as any)?.engine;
    const pcManager = engine?.pcManager;
    if (!pcManager) return;

    const cleanups: Array<() => void> = [];
    const bindPc = (role: 'publisher' | 'subscriber', transport: any) => {
      const pc: RTCPeerConnection | undefined = transport?.pc ?? transport;
      if (!pc || typeof pc.addEventListener !== 'function') return;

      const onIceStateChange = () => {
        logLiveKit(`ICE state (${role})`, {
          roomName: room.name,
          iceConnectionState: pc.iceConnectionState,
          connectionState: pc.connectionState,
          signalingState: pc.signalingState,
        });
      };
      const onIceCandidateError = (ev: Event) => {
        const errEv = ev as RTCPeerConnectionIceErrorEvent;
        warnLiveKit(`ICE candidate error (${role})`, {
          roomName: room.name,
          errorCode: errEv.errorCode,
          errorText: errEv.errorText,
        });
      };

      pc.addEventListener('iceconnectionstatechange', onIceStateChange);
      pc.addEventListener('icecandidateerror', onIceCandidateError);
      cleanups.push(() => {
        pc.removeEventListener('iceconnectionstatechange', onIceStateChange);
        pc.removeEventListener('icecandidateerror', onIceCandidateError);
      });
    };

    bindPc('publisher', pcManager.publisher);
    bindPc('subscriber', pcManager.subscriber);

    if (cleanups.length > 0) {
      roomIceCleanupMap.set(room, () => {
        cleanups.forEach((fn) => {
          try { fn(); } catch {}
        });
      });
    }
  } catch {}
}

/**
 * Safely disconnects a LiveKit room exactly once, preserving disconnect reason logging
 * and avoiding mid-negotiation User-Initiated Abort / closed peer connection races.
 */
export async function safeDisconnectLiveKitRoom(
  room: Room | null | undefined,
  reason = 'cleanup'
): Promise<void> {
  if (!room) return;
  if (disconnectingRooms.has(room)) {
    return;
  }
  disconnectingRooms.add(room);

  logLiveKit('Disconnecting room', {
    roomName: room.name,
    state: room.state,
    reason,
  });

  const cleanupIce = roomIceCleanupMap.get(room);
  if (cleanupIce) {
    cleanupIce();
    roomIceCleanupMap.delete(room);
  }

  try {
    if (room.state !== ConnectionState.Disconnected) {
      await room.disconnect(true);
    }
  } catch (err) {
    warnLiveKit('Error while disconnecting room', {
      roomName: room.name,
      reason,
      ...sanitizeErrorForLog(err),
    });
  } finally {
    try {
      room.removeAllListeners();
    } catch {}
  }
}

function enqueueRoomPublishTask<T>(room: Room, task: () => Promise<T>): Promise<T> {
  const prev = roomPublishQueues.get(room) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(() => task());
  const tracked = next.catch(() => undefined);
  roomPublishQueues.set(room, tracked);
  return next;
}

async function prunePublicationsForSource(
  room: Room,
  source: Track.Source,
  keepPublication?: LocalTrackPublication | null
): Promise<void> {
  const lp = room.localParticipant;
  const duplicates: LocalTrackPublication[] = [];
  lp.trackPublications.forEach((pub) => {
    if (pub.source !== source) return;
    if (keepPublication && pub === keepPublication) return;
    if (keepPublication && keepPublication.trackSid && pub.trackSid === keepPublication.trackSid) return;
    const msTrack = pub.track?.mediaStreamTrack;
    const isEnded = !msTrack || msTrack.readyState === 'ended';
    if (keepPublication || isEnded) {
      duplicates.push(pub);
    }
  });

  // Also ensure screen share never leaves behind a stray screen-share audio track
  if (source === Track.Source.ScreenShare) {
    lp.trackPublications.forEach((pub) => {
      if (pub.source === Track.Source.ScreenShareAudio) {
        duplicates.push(pub);
      }
    });
  }

  for (const pub of duplicates) {
    try {
      if (pub.track) {
        await lp.unpublishTrack(pub.track, true);
      }
    } catch (err) {
      warnLiveKit('Failed to prune duplicate/stale local publication', {
        roomName: room.name,
        source,
        sid: pub.trackSid,
        ...sanitizeErrorForLog(err),
      });
    }
  }
}

function getAllSourcePublications(room: Room, source: Track.Source): LocalTrackPublication[] {
  const matches: LocalTrackPublication[] = [];
  room.localParticipant.trackPublications.forEach((pub) => {
    if (pub.source === source) matches.push(pub);
  });
  return matches;
}

export async function setLiveKitMicrophoneEnabled(
  room: Room,
  enabled: boolean
): Promise<LocalTrackPublication | undefined> {
  return enqueueRoomPublishTask(room, async () => {
    if (disconnectingRooms.has(room) || room.state === ConnectionState.Disconnected) {
      return undefined;
    }

    const pubs = getAllSourcePublications(room, Track.Source.Microphone);
    const livePub = pubs.find((p) => p.track?.mediaStreamTrack?.readyState === 'live');
    if (pubs.length > (livePub ? 1 : 0)) {
      await prunePublicationsForSource(room, Track.Source.Microphone, livePub ?? null);
    }

    if (enabled) {
      if (livePub && !livePub.isMuted) {
        await prunePublicationsForSource(room, Track.Source.Microphone, livePub);
        return livePub;
      }
      const pub = await room.localParticipant.setMicrophoneEnabled(
        true,
        undefined,
        SINGLE_TRACK_PUBLISH_OPTIONS
      );
      await prunePublicationsForSource(room, Track.Source.Microphone, pub ?? livePub ?? null);
      return pub ?? livePub;
    }

    if (!livePub && pubs.length === 0) {
      return undefined;
    }
    const pub = await room.localParticipant.setMicrophoneEnabled(
      false,
      undefined,
      SINGLE_TRACK_PUBLISH_OPTIONS
    );
    return pub ?? livePub;
  });
}

export async function setLiveKitCameraEnabled(
  room: Room,
  enabled: boolean
): Promise<LocalTrackPublication | undefined> {
  return enqueueRoomPublishTask(room, async () => {
    if (disconnectingRooms.has(room) || room.state === ConnectionState.Disconnected) {
      return undefined;
    }

    const pubs = getAllSourcePublications(room, Track.Source.Camera);
    const livePub = pubs.find((p) => p.track?.mediaStreamTrack?.readyState === 'live');
    if (pubs.length > (livePub ? 1 : 0)) {
      await prunePublicationsForSource(room, Track.Source.Camera, livePub ?? null);
    }

    if (enabled) {
      if (livePub && !livePub.isMuted) {
        await prunePublicationsForSource(room, Track.Source.Camera, livePub);
        return livePub;
      }
      const pub = await room.localParticipant.setCameraEnabled(
        true,
        undefined,
        SINGLE_TRACK_PUBLISH_OPTIONS
      );
      await prunePublicationsForSource(room, Track.Source.Camera, pub ?? livePub ?? null);
      return pub ?? livePub;
    }

    if (!livePub && pubs.length === 0) {
      return undefined;
    }
    const pub = await room.localParticipant.setCameraEnabled(
      false,
      undefined,
      SINGLE_TRACK_PUBLISH_OPTIONS
    );
    return pub ?? livePub;
  });
}

export async function setLiveKitScreenShareEnabled(
  room: Room,
  enabled: boolean
): Promise<LocalTrackPublication | undefined> {
  return enqueueRoomPublishTask(room, async () => {
    if (disconnectingRooms.has(room) || room.state === ConnectionState.Disconnected) {
      return undefined;
    }

    const pubs = getAllSourcePublications(room, Track.Source.ScreenShare);
    const livePub = pubs.find((p) => p.track?.mediaStreamTrack?.readyState === 'live');
    if (pubs.length > (livePub ? 1 : 0)) {
      await prunePublicationsForSource(room, Track.Source.ScreenShare, livePub ?? null);
    }

    if (enabled) {
      if (livePub && !livePub.isMuted) {
        await prunePublicationsForSource(room, Track.Source.ScreenShare, livePub);
        return livePub;
      }
      const pub = await room.localParticipant.setScreenShareEnabled(
        true,
        { audio: false },
        SINGLE_TRACK_PUBLISH_OPTIONS
      );
      await prunePublicationsForSource(room, Track.Source.ScreenShare, pub ?? livePub ?? null);
      return pub ?? livePub;
    }

    if (!livePub && pubs.length === 0) {
      await prunePublicationsForSource(room, Track.Source.ScreenShare, null);
      return undefined;
    }
    const pub = await room.localParticipant.setScreenShareEnabled(
      false,
      undefined,
      SINGLE_TRACK_PUBLISH_OPTIONS
    );
    await prunePublicationsForSource(room, Track.Source.ScreenShare, null);
    return pub;
  });
}

async function publishAndVerifyLocalMedia(
  room: Room,
  desired: { enableMicrophone: boolean; enableCamera: boolean },
  callbacks: {
    onMediaError?: (kind: 'microphone' | 'camera', error: unknown) => void;
    isCancelled?: () => boolean;
  }
): Promise<void> {
  if (callbacks.isCancelled?.()) return;

  try {
    const currentMic = verifyLocalTrackPublication(room, Track.Source.Microphone);
    if (desired.enableMicrophone && currentMic.published && currentMic.hasLiveTrack && !currentMic.isMuted) {
      logLiveKit('Local microphone already published', { roomName: room.name, ...currentMic });
    } else if (desired.enableMicrophone || currentMic.published) {
      await setLiveKitMicrophoneEnabled(room, desired.enableMicrophone);
      const micStatus = verifyLocalTrackPublication(room, Track.Source.Microphone);
      logLiveKit('Local microphone state updated', {
        roomName: room.name,
        requested: desired.enableMicrophone,
        ...micStatus,
      });
      if (desired.enableMicrophone && !micStatus.published) {
        warnLiveKit('Microphone enabled requested but no published track found', {
          roomName: room.name,
        });
      }
    }
  } catch (err) {
    warnLiveKit('Failed to set local microphone state', sanitizeErrorForLog(err));
    callbacks.onMediaError?.('microphone', err);
  }

  if (callbacks.isCancelled?.()) return;

  try {
    const currentCam = verifyLocalTrackPublication(room, Track.Source.Camera);
    if (desired.enableCamera && currentCam.published && currentCam.hasLiveTrack && !currentCam.isMuted) {
      logLiveKit('Local camera already published', { roomName: room.name, ...currentCam });
    } else if (desired.enableCamera || currentCam.published) {
      await setLiveKitCameraEnabled(room, desired.enableCamera);
      const camStatus = verifyLocalTrackPublication(room, Track.Source.Camera);
      logLiveKit('Local camera state updated', {
        roomName: room.name,
        requested: desired.enableCamera,
        ...camStatus,
      });
      if (desired.enableCamera && !camStatus.published) {
        warnLiveKit('Camera enabled requested but no published track found', {
          roomName: room.name,
        });
      }
    }
  } catch (err) {
    warnLiveKit('Failed to update local camera state', sanitizeErrorForLog(err));
    callbacks.onMediaError?.('camera', err);
  }
}

async function republishLocalMediaIfNeeded(
  room: Room,
  desired: { enableMicrophone: boolean; enableCamera: boolean },
  onMediaError?: (kind: 'microphone' | 'camera', error: unknown) => void
): Promise<void> {
  if (room.state !== ConnectionState.Connected || disconnectingRooms.has(room)) return;

  const micStatus = verifyLocalTrackPublication(room, Track.Source.Microphone);
  if (desired.enableMicrophone && (!micStatus.published || !micStatus.hasLiveTrack || micStatus.isMuted)) {
    logLiveKit('Reconciling microphone after reconnect', { roomName: room.name, ...micStatus });
    try {
      await setLiveKitMicrophoneEnabled(room, true);
    } catch (err) {
      warnLiveKit('Failed to republish microphone after reconnect', sanitizeErrorForLog(err));
      onMediaError?.('microphone', err);
    }
  } else if (!desired.enableMicrophone && micStatus.published && !micStatus.isMuted) {
    try {
      await setLiveKitMicrophoneEnabled(room, false);
    } catch (err) {
      warnLiveKit('Failed to mute microphone after reconnect', sanitizeErrorForLog(err));
    }
  }

  const camStatus = verifyLocalTrackPublication(room, Track.Source.Camera);
  if (desired.enableCamera && (!camStatus.published || !camStatus.hasLiveTrack || camStatus.isMuted)) {
    logLiveKit('Reconciling camera after reconnect', { roomName: room.name, ...camStatus });
    try {
      await setLiveKitCameraEnabled(room, true);
    } catch (err) {
      warnLiveKit('Failed to republish camera after reconnect', sanitizeErrorForLog(err));
      onMediaError?.('camera', err);
    }
  } else if (!desired.enableCamera && camStatus.published && !camStatus.isMuted) {
    try {
      await setLiveKitCameraEnabled(room, false);
    } catch (err) {
      warnLiveKit('Failed to disable camera after reconnect', sanitizeErrorForLog(err));
    }
  }
}

export interface JoinLiveKitCallCallbacks {
  onStateChange: (room: Room) => void;
  onConnectionStateChange?: (state: ConnectionState, room: Room) => void;
  onAudioPlaybackChanged?: (canPlayback: boolean, room: Room) => void;
  onParticipantConnected?: (participant: RemoteParticipant) => void;
  onParticipantDisconnected?: (participant: RemoteParticipant) => void;
  onDisconnected?: (reason?: DisconnectReason | unknown) => void;
  onMediaError?: (kind: 'microphone' | 'camera', error: unknown) => void;
  onBeforePublishLocalMedia?: () => void;
  getDesiredMediaState?: () => { enableMicrophone: boolean; enableCamera: boolean };
  isCancelled?: () => boolean;
}

export async function joinLiveKitCallRoom(
  callId: number,
  options: {
    enableMicrophone: boolean;
    enableCamera: boolean;
  },
  callbacks: JoinLiveKitCallCallbacks
): Promise<{
  room: Room;
  credentials: LiveKitTokenResponseDto;
  ensureRoomData: LiveKitEnsureRoomResponseDto;
  participants: LiveKitParticipantDto[];
}> {
  const isCancelled = () => Boolean(callbacks.isCancelled?.());

  // 1. Get EnsureRoom data using callId before requesting participant token
  let ensureRoomData: LiveKitEnsureRoomResponseDto;
  try {
    ensureRoomData = await ensureLiveKitRoom(callId);
  } catch (err) {
    warnLiveKit('EnsureRoom failed before token fetch', {
      callId,
      ...sanitizeErrorForLog(err),
    });
    throw err;
  }

  const ensuredCallId = Number(ensureRoomData?.callId || callId);
  logLiveKit('EnsureRoom data received', {
    callId: ensuredCallId,
    roomName: ensureRoomData.roomName,
    createdOrAlreadyExists: ensureRoomData.createdOrAlreadyExists,
  });

  if (isCancelled()) throw createJoinCancelledError();

  // 2. Get participant token using the ensured callId
  const rawCredentials = await getLiveKitToken(ensuredCallId);
  const credentials: LiveKitTokenResponseDto = {
    ...rawCredentials,
    roomName: rawCredentials.roomName || ensureRoomData.roomName || '',
  };

  if (isCancelled()) throw createJoinCancelledError();

  const forceRelay = shouldForceLiveKitRelay();
  const roomOptions: RoomOptions = {
    adaptiveStream: false,
    dynacast: false,
    singlePeerConnection: true,
    stopLocalTrackOnUnpublish: true,
    publishDefaults: SINGLE_TRACK_PUBLISH_OPTIONS,
    ...(forceRelay ? { rtcConfig: { iceTransportPolicy: 'relay' } } : {}),
  };

  logLiveKit('Creating LiveKit room', {
    callId,
    roomName: credentials.roomName,
    identity: credentials.identity,
    serverUrl: redactServerUrlForLog(credentials.serverUrl),
    forceRelay,
  });

  const room = new Room(roomOptions);
  let reconnectAttempts = 0;

  const triggerSync = () => {
    if (disconnectingRooms.has(room) || isCancelled()) return;
    callbacks.onStateChange(room);
  };

  room.on(RoomEvent.ConnectionStateChanged, (state) => {
    logLiveKit('Connection state changed', {
      roomName: room.name || credentials.roomName,
      state,
      localIdentity: room.localParticipant.identity || credentials.identity,
      remoteCount: room.remoteParticipants.size,
    });
    callbacks.onConnectionStateChange?.(state, room);
  });

  room.on(RoomEvent.Connected, () => {
    logLiveKit('Room connected', {
      roomName: room.name || credentials.roomName,
      identity: room.localParticipant.identity || credentials.identity,
      remoteCount: room.remoteParticipants.size,
    });
    attachIceStateDiagnostics(room);
    callbacks.onConnectionStateChange?.(ConnectionState.Connected, room);
    triggerSync();
  });

  room.on(RoomEvent.SignalConnected, () => {
    logLiveKit('Signal connected', {
      roomName: room.name || credentials.roomName,
      identity: room.localParticipant.identity || credentials.identity,
    });
  });

  room.on(RoomEvent.Reconnecting, () => {
    reconnectAttempts += 1;
    warnLiveKit('Reconnecting', {
      roomName: room.name || credentials.roomName,
      attempt: reconnectAttempts,
    });
    callbacks.onConnectionStateChange?.(ConnectionState.Reconnecting, room);
  });

  room.on(RoomEvent.SignalReconnecting, () => {
    reconnectAttempts += 1;
    warnLiveKit('Signal reconnecting', {
      roomName: room.name || credentials.roomName,
      attempt: reconnectAttempts,
    });
    callbacks.onConnectionStateChange?.(ConnectionState.SignalReconnecting, room);
  });

  room.on(RoomEvent.Reconnected, () => {
    logLiveKit('Reconnected', {
      roomName: room.name || credentials.roomName,
      afterAttempts: reconnectAttempts,
    });
    reconnectAttempts = 0;
    attachIceStateDiagnostics(room);
    callbacks.onConnectionStateChange?.(ConnectionState.Connected, room);
    const desired = callbacks.getDesiredMediaState?.() ?? options;
    void republishLocalMediaIfNeeded(room, desired, callbacks.onMediaError).finally(() => {
      triggerSync();
    });
    void ensureRoomAudioPlayback(room).then((canPlay) => {
      callbacks.onAudioPlaybackChanged?.(canPlay, room);
    });
  });

  room.on(RoomEvent.ParticipantConnected, (participant) => {
    logLiveKit('Participant connected', {
      roomName: room.name,
      identity: participant.identity,
      name: participant.name,
    });
    callbacks.onParticipantConnected?.(participant);
    triggerSync();
  });

  room.on(RoomEvent.ParticipantDisconnected, (participant) => {
    logLiveKit('Participant disconnected', {
      roomName: room.name,
      identity: participant.identity,
    });
    callbacks.onParticipantDisconnected?.(participant);
    triggerSync();
  });

  room.on(RoomEvent.TrackSubscribed, (track, pub, participant) => {
    logLiveKit('Remote track subscribed', {
      roomName: room.name,
      participantIdentity: participant.identity,
      kind: track.kind,
      source: pub.source,
      sid: pub.trackSid,
    });
    if (track.kind === Track.Kind.Audio && !room.canPlaybackAudio) {
      callbacks.onAudioPlaybackChanged?.(false, room);
    }
    triggerSync();
  });

  room.on(RoomEvent.TrackUnsubscribed, (track, pub, participant) => {
    logLiveKit('Remote track unsubscribed', {
      roomName: room.name,
      participantIdentity: participant.identity,
      kind: track.kind,
      source: pub.source,
      sid: pub.trackSid,
    });
    triggerSync();
  });

  room.on(RoomEvent.TrackSubscriptionFailed, (trackSid, participant, reason) => {
    warnLiveKit('Remote track subscription failed', {
      roomName: room.name,
      participantIdentity: participant.identity,
      trackSid,
      reason: String(reason ?? 'unknown'),
    });
  });

  room.on(RoomEvent.TrackPublished, (pub, participant) => {
    logLiveKit('Remote track published', {
      roomName: room.name,
      participantIdentity: participant.identity,
      kind: pub.kind,
      source: pub.source,
      sid: pub.trackSid,
    });
    triggerSync();
  });

  room.on(RoomEvent.TrackUnpublished, (pub, participant) => {
    logLiveKit('Remote track unpublished', {
      roomName: room.name,
      participantIdentity: participant.identity,
      kind: pub.kind,
      source: pub.source,
      sid: pub.trackSid,
    });
    triggerSync();
  });

  room.on(RoomEvent.TrackMuted, triggerSync);
  room.on(RoomEvent.TrackUnmuted, triggerSync);

  room.on(RoomEvent.LocalTrackPublished, (pub) => {
    logLiveKit('Local track published', {
      roomName: room.name,
      kind: pub.kind,
      source: pub.source,
      sid: pub.trackSid,
    });
    triggerSync();
  });

  room.on(RoomEvent.LocalTrackUnpublished, (pub) => {
    logLiveKit('Local track unpublished', {
      roomName: room.name,
      kind: pub.kind,
      source: pub.source,
      sid: pub.trackSid,
    });
    triggerSync();
  });

  room.on(RoomEvent.ActiveSpeakersChanged, triggerSync);

  room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
    logLiveKit('Audio playback status changed', {
      roomName: room.name,
      canPlaybackAudio: room.canPlaybackAudio,
    });
    callbacks.onAudioPlaybackChanged?.(room.canPlaybackAudio, room);
  });

  room.on(RoomEvent.MediaDevicesError, (error) => {
    const errMsg = String((error as any)?.message || error || '').toLowerCase();
    const kind: 'microphone' | 'camera' = errMsg.includes('video') || errMsg.includes('cam')
      ? 'camera'
      : 'microphone';
    warnLiveKit('Media device error', {
      roomName: room.name,
      kind,
      ...sanitizeErrorForLog(error),
    });
    callbacks.onMediaError?.(kind, error);
  });

  room.on(RoomEvent.MediaDevicesChanged, () => {
    logLiveKit('Media devices changed', { roomName: room.name });
    triggerSync();
  });

  room.on(RoomEvent.DCBufferStatusChanged, (isLow, kind) => {
    if (isLow) {
      warnLiveKit('DataChannel buffer status low', { roomName: room.name, kind });
    }
  });

  room.on(RoomEvent.DataReceived, (payload, participant, kind, topic) => {
    // Never let unexpected/oversized data-channel payloads disrupt media playback
    logLiveKit('Data packet received', {
      roomName: room.name,
      from: participant?.identity || 'server',
      kind,
      topic: topic || undefined,
      byteLength: payload?.byteLength ?? 0,
    });
  });

  room.on(RoomEvent.Disconnected, (reason) => {
    logLiveKit('Room disconnected', {
      roomName: room.name || credentials.roomName,
      reason: formatDisconnectReason(reason),
    });
    callbacks.onConnectionStateChange?.(ConnectionState.Disconnected, room);
    callbacks.onDisconnected?.(reason);
  });

  try {
    await room.connect(credentials.serverUrl, credentials.participantToken);
  } catch (err) {
    warnLiveKit('room.connect failed', {
      callId,
      roomName: credentials.roomName,
      ...sanitizeErrorForLog(err),
    });
    await safeDisconnectLiveKitRoom(room, 'connect-failed');
    throw err;
  }

  attachIceStateDiagnostics(room);

  if (isCancelled()) {
    await safeDisconnectLiveKitRoom(room, 'join-cancelled-after-connect');
    throw createJoinCancelledError();
  }

  // Stop any pre-LiveKit preview stream only after connect succeeded and right before publishing
  callbacks.onBeforePublishLocalMedia?.();

  await publishAndVerifyLocalMedia(room, callbacks.getDesiredMediaState?.() ?? options, {
    onMediaError: callbacks.onMediaError,
    isCancelled,
  });

  if (isCancelled()) {
    await safeDisconnectLiveKitRoom(room, 'join-cancelled-after-publish');
    throw createJoinCancelledError();
  }

  const canPlayback = await ensureRoomAudioPlayback(room);
  callbacks.onAudioPlaybackChanged?.(canPlayback, room);

  triggerSync();

  let participants: LiveKitParticipantDto[] = [];
  try {
    participants = await getLiveKitParticipants(ensuredCallId);
  } catch (err) {
    warnLiveKit('Could not fetch initial participants list', sanitizeErrorForLog(err));
  }

  if (isCancelled()) {
    await safeDisconnectLiveKitRoom(room, 'join-cancelled-after-participants');
    throw createJoinCancelledError();
  }

  return { room, credentials, ensureRoomData, participants };
}

export function mergeLiveKitParticipantsIntoCallParticipants(
  baseParticipants: CallParticipantDto[],
  liveKitList: LiveKitParticipantDto[],
  remoteTracks: Record<string, LiveKitMappedParticipantTrack>,
  knownParticipants: KnownCallParticipantIdentity[],
  currentUserId: number,
  localIdentity?: string | null,
  identityToPersonIdMap?: Record<string, number>,
  options?: { isGroup?: boolean }
): CallParticipantDto[] {
  const byPersonId = new Map<number, CallParticipantDto>();
  const orderedIds: number[] = [];

  const resolvedKnownParticipants: KnownCallParticipantIdentity[] = [
    ...knownParticipants,
    ...baseParticipants.map((p) => ({
      personId: p.personId,
      fullName: p.fullName,
      profileImage: p.profileImage,
    })),
  ];

  for (const p of baseParticipants) {
    const pid = Number(p.personId);
    if (!Number.isFinite(pid)) continue;
    byPersonId.set(pid, { ...p });
    if (!orderedIds.includes(pid)) orderedIds.push(pid);
  }

  const upsertFromIdentity = (
    identity: string,
    name: string,
    trackState?: LiveKitMappedParticipantTrack
  ) => {
    const cleanIdentity = String(identity || '').trim();
    if (!cleanIdentity) return;
    if (localIdentity && cleanIdentity === localIdentity) return;

    const mappedId = resolveLiveKitPersonId(
      cleanIdentity,
      name,
      resolvedKnownParticipants,
      identityToPersonIdMap,
      { isGroup: options?.isGroup, currentUserId }
    );
    if (!mappedId || mappedId === currentUserId) return;
    if (identityToPersonIdMap) {
      identityToPersonIdMap[cleanIdentity] = mappedId;
    }

    const known = resolvedKnownParticipants.find((kp) => Number(kp.personId) === mappedId);
    const existing = byPersonId.get(mappedId);
    if (existing) {
      byPersonId.set(mappedId, {
        ...existing,
        fullName: existing.fullName || name || known?.fullName || cleanIdentity,
        profileImage: existing.profileImage || known?.profileImage || '',
        status: existing.status === 1 ? existing.status : 1,
        isMuted: trackState ? trackState.isMuted : existing.isMuted,
        isCameraEnabled: trackState ? trackState.hasVideo && !trackState.isScreenSharing : existing.isCameraEnabled,
        isScreenSharing: trackState ? trackState.isScreenSharing : existing.isScreenSharing,
      });
    } else {
      byPersonId.set(mappedId, {
        personId: mappedId,
        fullName: name || known?.fullName || cleanIdentity,
        profileImage: known?.profileImage || '',
        status: 1,
        isMuted: trackState ? trackState.isMuted : false,
        isCameraEnabled: trackState ? trackState.hasVideo && !trackState.isScreenSharing : false,
        isScreenSharing: trackState ? trackState.isScreenSharing : false,
      });
      orderedIds.push(mappedId);
    }
  };

  // Process active remote track owners first so each live media route binds cleanly
  Object.keys(remoteTracks).forEach((identity) => {
    const trackState = remoteTracks[identity];
    upsertFromIdentity(identity, trackState.name, trackState);
  });

  for (const lkP of liveKitList) {
    if (!remoteTracks[lkP.identity]) {
      upsertFromIdentity(lkP.identity, lkP.name, undefined);
    }
  }

  return orderedIds
    .map((id) => byPersonId.get(id))
    .filter((p): p is CallParticipantDto => Boolean(p));
}
