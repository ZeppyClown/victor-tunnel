import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

export function createFlight({ sceneApi, trackEl, reducedMotion, onChapterChange }) {
  const state = { progress: reducedMotion ? 1 : 0 };
  const debug = window.__tunnelDebug ??= {};
  const root = document.documentElement;
  let chapter;
  let trigger;
  let animation;
  let scrollLock = null;
  let tour;
  let tourInput;

  function applyProgress() {
    const p = state.progress;
    const current = p < 0.55 ? 1 : p < 0.75 ? 2 : 3;
    sceneApi.setProgress(p);
    debug.progress = p;
    debug.chapter = current;
    if (current !== chapter) {
      chapter = current;
      onChapterChange(chapter);
    }
  }

  if (!reducedMotion) {
    animation = gsap.to(state, {
      progress: 1,
      duration: 1,
      ease: "none",
      paused: true,
      onUpdate: applyProgress,
    });
    trigger = ScrollTrigger.create({
      trigger: trackEl,
      start: "top top",
      end: "bottom bottom",
      scrub: 0.45,
      animation,
    });
  }
  if (chapter === undefined) applyProgress();

  function seek(p, { instant = false } = {}) {
    if (!trigger || scrollLock) return;
    const progress = gsap.utils.clamp(0, 1, p);
    window.scrollTo({ top: trigger.start + (trigger.end - trigger.start) * progress, behavior: "instant" });
    ScrollTrigger.update();
    if (instant) {
      trigger.getTween()?.progress(1);
      // Native scroll offsets can round to a pixel, across a chapter boundary.
      animation.progress(progress);
    }
  }

  function stopTour() {
    tour?.kill();
    tour = null;
    tourInput?.abort();
    tourInput = null;
  }

  function startTour() {
    if (!trigger || scrollLock) return;
    stopTour();
    tourInput = new AbortController();
    const options = { passive: true, capture: true, signal: tourInput.signal };
    for (const event of ["wheel", "pointerdown", "touchstart", "keydown"]) {
      window.addEventListener(event, stopTour, options);
    }
    const position = { progress: trigger.progress };
    tour = gsap.to(position, {
      progress: 1,
      duration: 4.5,
      ease: "power2.inOut",
      onUpdate: () => seek(position.progress),
      onComplete() {
        seek(1, { instant: true });
        stopTour();
      },
    });
  }

  function goTo(p, opts) {
    stopTour();
    seek(p, opts);
  }

  function disable() {
    stopTour();
    if (scrollLock) return;
    scrollLock = {
      y: window.scrollY,
      overflow: root.style.getPropertyValue("overflow-y"),
      priority: root.style.getPropertyPriority("overflow-y"),
      height: window.innerHeight,
    };
    trigger?.disable(false);
    root.style.setProperty("overflow-y", "hidden", "important");
  }

  function unlockScroll() {
    const lock = scrollLock;
    scrollLock = null;
    if (lock.overflow) {
      root.style.setProperty("overflow-y", lock.overflow, lock.priority);
    } else {
      root.style.removeProperty("overflow-y");
    }
    window.scrollTo({ top: lock.y, behavior: "instant" });
    return lock;
  }

  function enable() {
    if (!scrollLock) return;
    const lock = unlockScroll();
    if (!trigger) return;
    trigger.enable(false, false);
    if (lock.height !== window.innerHeight) trigger.refresh();
    ScrollTrigger.update();
    // A scrub that was still catching up when disabled must resume even if
    // the restored scroll coordinate equals ScrollTrigger's last sample.
    if (Math.abs(trigger.progress - state.progress) > 0.001) {
      trigger.getTween()?.resetTo("totalProgress", trigger.progress, animation.totalProgress());
    }
  }

  return {
    getProgress: () => state.progress,
    getChapter: () => chapter,
    goTo, startTour,
    nudge(delta) { goTo((trigger ? trigger.progress : state.progress) + delta); },
    disable,
    enable,
    destroy() {
      stopTour();
      if (scrollLock) unlockScroll();
      trigger?.kill(false);
      animation?.kill();
    },
  };
}
