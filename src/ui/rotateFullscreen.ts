/*
 * Full screen when a phone turns sideways, as video sites do, and back out
 * when it turns upright again - only if this is what put it in full screen.
 *
 * Browsers want a tap before they allow full screen. Chrome on Android lets
 * the turn itself count; where it does not, the first tap in landscape does it.
 * iPhone Safari has no full screen for a page at all, so nothing happens there.
 */
import { onMounted, onUnmounted, type Ref } from "vue";

function phoneSideways(): boolean {
  const coarse = window.matchMedia?.("(pointer: coarse)").matches;
  const phone = Math.min(screen.width, screen.height) <= 640;
  const type = screen.orientation?.type;
  const landscape = type ? type.startsWith("landscape") : window.innerWidth > window.innerHeight;
  return !!coarse && phone && landscape;
}

export function useRotateFullscreen(opts: { enabled: Ref<boolean> }) {
  let ours = false; /* full screen was entered by turning the phone */
  let armed = false; /* waiting for a tap to enter */

  async function enter() {
    disarm();
    try {
      await document.documentElement.requestFullscreen();
      ours = true;
    } catch {
      if (phoneSideways()) arm();
    }
  }
  function arm() {
    if (armed) return;
    armed = true;
    window.addEventListener("pointerup", onTap, true);
  }
  function disarm() {
    if (!armed) return;
    armed = false;
    window.removeEventListener("pointerup", onTap, true);
  }
  function onTap() {
    if (phoneSideways() && !document.fullscreenElement) void enter();
    else disarm();
  }

  function onTurn() {
    if (!opts.enabled.value || !document.fullscreenEnabled) return;
    if (phoneSideways()) {
      if (!document.fullscreenElement && document.visibilityState === "visible") void enter();
    } else {
      disarm();
      if (ours && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      ours = false;
    }
  }
  function onFullscreen() {
    if (!document.fullscreenElement) ours = false;
  }

  const so = typeof screen !== "undefined" ? screen.orientation : undefined;
  onMounted(() => {
    if (so) so.addEventListener("change", onTurn);
    else window.addEventListener("orientationchange", onTurn);
    document.addEventListener("fullscreenchange", onFullscreen);
  });
  onUnmounted(() => {
    disarm();
    if (so) so.removeEventListener("change", onTurn);
    else window.removeEventListener("orientationchange", onTurn);
    document.removeEventListener("fullscreenchange", onFullscreen);
  });
}
