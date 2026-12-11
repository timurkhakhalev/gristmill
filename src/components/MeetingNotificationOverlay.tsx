import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
  type ReactElement,
} from "react";
import { useTranslation } from "react-i18next";
import type {
  MeetingAutoEndAction,
  MeetingNotificationData,
} from "../contracts/meetingCoordinator";
import { MeetingNotificationCard } from "./MeetingNotificationCard";
import {
  getMeetingNotificationPresentation,
  initializeMeetingNotificationOverlay,
  nextMeetingNotificationWheelOffset,
  shouldDismissMeetingNotificationSwipe,
  shouldRestoreAutoEndCard,
  subscribeMeetingAutoEndCountdown,
} from "./meetingNotificationModel";

interface PointerSwipe {
  pointerId: number;
  startX: number;
}

// Distance over which a dragged card fades to its minimum opacity.
const SWIPE_FADE_DISTANCE_PX = 240;

const SWIPE_MIN_OPACITY = 0.4;

// A trackpad swipe has no end event; it ends when the wheel events, including momentum, stop.
const WHEEL_SWIPE_END_MS = 150;

export default function MeetingNotificationOverlay(): ReactElement {
  const { t } = useTranslation();
  const [data, setData] = useState<MeetingNotificationData | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [secondsRemaining, setSecondsRemaining] = useState(0);
  // Live pointer offset while swiping; null when the card is at rest.
  const [dragX, setDragX] = useState<number | null>(null);
  // Which edge the card leaves through: +1 right (also the enter side), -1 left.
  const [exitDirection, setExitDirection] = useState<1 | -1>(1);
  const pointerSwipeRef = useRef<PointerSwipe | null>(null);

  const wheelSwipeRef = useRef<{ offset: number; timer: ReturnType<typeof setTimeout> } | null>(
    null
  );

  useEffect(() => () => clearTimeout(wheelSwipeRef.current?.timer), []);

  useEffect(() => {
    return initializeMeetingNotificationOverlay({
      subscribe: (callback) => window.electronAPI?.onMeetingNotificationData?.(callback),
      getPendingData: () =>
        window.electronAPI?.getMeetingNotificationData?.() ?? Promise.resolve(null),
      onData: setData,
      onVisible: () => setIsVisible(true),
      onReady: () => {
        // Fire-and-forget ready ping; failures only delay main's cleanup.
        void window.electronAPI?.meetingNotificationReady?.().catch(() => undefined);
      },
    });
  }, []);

  useEffect(() => {
    if (data?.kind !== "auto-end") return;

    return subscribeMeetingAutoEndCountdown(data.expiresAt, setSecondsRemaining);
  }, [data]);

  const presentation = getMeetingNotificationPresentation(data, secondsRemaining);

  const respond = useCallback(
    async (action: string): Promise<void> => {
      if (data?.kind !== "detection") return;
      setIsVisible(false);
      await new Promise<void>((resolve) => setTimeout(resolve, 200));
      // Best-effort response; a dropped IPC leaves the detection card state
      // in main unchanged.
      void window.electronAPI
        ?.meetingNotificationRespond?.(data.detectionId, action)
        .catch(() => undefined);
    },
    [data]
  );

  const respondToAutoEnd = useCallback(
    async (action: MeetingAutoEndAction): Promise<void> => {
      if (data?.kind !== "auto-end") return;
      setIsVisible(false);

      // Main closes this window when it accepts the response. Anything else —
      // a rejection, a throw, a preload without the method — leaves it open, so
      // put the card back instead of stranding an invisible, unclickable
      // always-on-top overlay.
      try {
        const result = await window.electronAPI?.meetingAutoEndRespond?.(data.sessionId, action);

        if (shouldRestoreAutoEndCard(result)) setIsVisible(true);
      } catch {
        setIsVisible(true);
      }
    },
    [data]
  );

  const respondToContext = useCallback(
    async (action: "stop" | "dismiss") => {
      if (data?.kind !== "meet-context-lost") return;
      setIsVisible(false);

      try {
        const result = await window.electronAPI?.respondMeetContextReminder({
          recordingId: data.recordingId,
          sessionId: data.sessionId,
          action,
        });

        if (!result?.success) setIsVisible(true);
      } catch {
        setIsVisible(true);
      }
    },
    [data]
  );

  const dismiss = useCallback((): void => {
    if (data?.kind === "meet-context-lost") void respondToContext("dismiss").catch(() => undefined);
    else if (data?.kind === "auto-end") void respondToAutoEnd("dismiss").catch(() => undefined);
    else void respond("dismiss").catch(() => undefined);
  }, [data, respond, respondToAutoEnd, respondToContext]);

  const handleMouseEnter = useCallback((): void => {
    setIsHovered(true);
    // Interactivity toggles are cosmetic; a failed IPC leaves the window as-is.
    void window.electronAPI?.setNotificationInteractivity?.(true).catch(() => undefined);
  }, []);

  const handleMouseLeave = useCallback((): void => {
    setIsHovered(false);

    // A captured pointer keeps dragging outside the card, so the window has to
    // stay interactive until the swipe finishes.
    if (pointerSwipeRef.current) return;
    void window.electronAPI?.setNotificationInteractivity?.(false).catch(() => undefined);
  }, []);

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>): void => {
      if (
        !presentation.dismissible ||
        !isVisible ||
        !event.isPrimary ||
        event.button !== 0 ||
        (event.target instanceof Element && event.target.closest("button"))
      ) {
        return;
      }

      pointerSwipeRef.current = { pointerId: event.pointerId, startX: event.clientX };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    [isVisible, presentation.dismissible]
  );

  const handlePointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>): void => {
    const swipe = pointerSwipeRef.current;

    if (!swipe || swipe.pointerId !== event.pointerId) return;
    setDragX(event.clientX - swipe.startX);
  }, []);

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>): void => {
      const swipe = pointerSwipeRef.current;

      if (!swipe || swipe.pointerId !== event.pointerId) return;

      pointerSwipeRef.current = null;

      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }

      const distance = event.clientX - swipe.startX;
      // Releasing dragX re-enables the transition, so the card either springs
      // back to rest or continues off-screen the way it was already moving.
      setDragX(null);

      // The card may have been replaced mid-drag, so the dismissibility of the
      // card being released is what decides, not the one the swipe started on.
      if (shouldDismissMeetingNotificationSwipe(presentation.dismissible, distance)) {
        setExitDirection(distance < 0 ? -1 : 1);
        dismiss();
      } else if (!isHovered) {
        void window.electronAPI?.setNotificationInteractivity?.(false).catch(() => undefined);
      }
    },
    [dismiss, isHovered, presentation.dismissible]
  );

  const handlePointerCancel = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>): void => {
      if (pointerSwipeRef.current?.pointerId !== event.pointerId) return;
      pointerSwipeRef.current = null;
      setDragX(null);

      if (!isHovered)
        void window.electronAPI?.setNotificationInteractivity?.(false).catch(() => undefined);
    },
    [isHovered]
  );

  const finishSwipe = useCallback(
    (distance: number): void => {
      setDragX(null);

      // The card may have been replaced mid-drag, so the dismissibility of the
      // card being released is what decides, not the one the swipe started on.
      if (shouldDismissMeetingNotificationSwipe(presentation.dismissible, distance)) {
        setExitDirection(distance < 0 ? -1 : 1);
        dismiss();
      }
    },
    [dismiss, presentation.dismissible]
  );

  const handleWheel = useCallback(
    (event: ReactWheelEvent<HTMLDivElement>): void => {
      const swipe = wheelSwipeRef.current;

      if (!presentation.dismissible || !isVisible || pointerSwipeRef.current) return;

      const offset = nextMeetingNotificationWheelOffset(
        swipe?.offset ?? null,
        event.deltaX,
        event.deltaY
      );

      if (offset === null) return;
      clearTimeout(swipe?.timer);
      setDragX(offset);
      wheelSwipeRef.current = {
        offset,
        timer: setTimeout(() => {
          wheelSwipeRef.current = null;
          finishSwipe(offset);
        }, WHEEL_SWIPE_END_MS),
      };
    },
    [finishSwipe, isVisible, presentation.dismissible]
  );

  // presentation.titleKey is a literal union of existing i18n keys; t() takes
  // a plain string, so the cast only widens the key for the i18n call.
  // SAFETY: titleKey is one of the meetingNotification i18n keys declared in
  // meetingNotificationModel.
  const title: string | undefined =
    "title" in presentation ? presentation.title : t(presentation.titleKey as string);

  const body =
    "bodyValues" in presentation
      ? t(presentation.bodyKey, presentation.bodyValues)
      : t(presentation.bodyKey);

  const handleAction = (): void => {
    if (presentation.action === "stop") void respondToContext("stop").catch(() => undefined);
    else if (presentation.action === "restart")
      void respondToAutoEnd("restart").catch(() => undefined);
    else void respond(presentation.action).catch(() => undefined);
  };

  const countdownMs = useMemo(
    () => (data?.kind === "auto-end" ? Math.max(0, data.expiresAt - Date.now()) : undefined),
    [data]
  );

  const isDragging = dragX !== null;

  const motionStyle: CSSProperties = isDragging
    ? {
        transform: `translateX(${dragX}px)`,
        opacity: Math.max(
          SWIPE_MIN_OPACITY,
          1 - (Math.abs(dragX) / SWIPE_FADE_DISTANCE_PX) * (1 - SWIPE_MIN_OPACITY)
        ),
      }
    : isVisible
      ? { transform: "translateX(0) scale(1)", opacity: 1 }
      : { transform: `translateX(${exitDirection * 120}%) scale(0.95)`, opacity: 0 };

  return (
    <div
      className="meeting-notification-window w-full h-full bg-transparent p-2 select-none"
      style={{ touchAction: presentation.dismissible ? "pan-y" : "auto" }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onWheel={handleWheel}
    >
      <div
        className={[
          "will-change-transform",
          isDragging ? "" : "transition-[transform,opacity] duration-300 ease-out",
        ].join(" ")}
        style={motionStyle}
      >
        <MeetingNotificationCard
          title={title ?? ""}
          body={body}
          startLabel={t(presentation.actionKey)}
          onStart={handleAction}
          onDismiss={presentation.dismissible ? dismiss : undefined}
          allowTitleWrap={presentation.allowTitleWrap}
          countdownMs={countdownMs}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
        />
      </div>
    </div>
  );
}
