"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

export type RevealPreset =
  | "fade-up"
  | "fade-left"
  | "fade-right"
  | "scale-up"
  | "clip-up"
  | "stagger-grid";

interface UseGsapRevealOptions {
  preset?: RevealPreset;
  staggerSelector?: string | null;
  staggerAmount?: number;
  duration?: number;
  delay?: number;
  ease?: string;
  start?: string;
  once?: boolean;
  single?: boolean;
}

function normalizeGsapEase(ease: string): string {
  // GSAP 3 does not parse CSS cubic-bezier(...) strings natively; map cleanly to power3.out
  if (ease.startsWith("cubic-bezier")) return "power3.out";
  return ease;
}

export function useGsapReveal<T extends HTMLElement = HTMLDivElement>(
  options: UseGsapRevealOptions = {}
) {
  const {
    preset = "fade-up",
    staggerSelector = null,
    staggerAmount = 0.08,
    duration = 0.56,
    delay = 0,
    ease = "power3.out",
    start = "top 90%",
    once = true,
    single = false,
  } = options;

  const ref = useRef<T>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const targets =
      staggerSelector && !single
        ? Array.from(el.querySelectorAll<HTMLElement>(staggerSelector))
        : [el];

    if (!targets.length) return;

    const toVars = buildToVars(preset);
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReducedMotion) {
      gsap.set(targets, { ...toVars, clearProps: "transform,opacity" });
      return;
    }

    const fromVars = buildFromVars(preset);
    const gsapEase = normalizeGsapEase(ease);

    const ctx = gsap.context(() => {
      gsap.set(targets, { ...fromVars, force3D: true });

      const tl = gsap.timeline({
        scrollTrigger: {
          trigger: el,
          start,
          once,
          invalidateOnRefresh: true,
        },
        onComplete: () => {
          // Clear inline transforms so CSS/Framer hover effects never conflict
          gsap.set(targets, { clearProps: "transform,opacity" });
        },
      });

      if (targets.length === 1) {
        tl.to(targets[0], { ...toVars, duration, delay, ease: gsapEase, force3D: true });
      } else {
        tl.to(targets, {
          ...toVars,
          duration,
          delay,
          ease: gsapEase,
          stagger: staggerAmount,
          force3D: true,
        });
      }
    }, el);

    return () => {
      ctx.revert();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return ref;
}

function buildFromVars(preset: RevealPreset): gsap.TweenVars {
  switch (preset) {
    case "fade-left":
      return { opacity: 0, x: 20, y: 0 };
    case "fade-right":
      return { opacity: 0, x: -20, y: 0 };
    case "scale-up":
      return { opacity: 0, scale: 0.97, y: 12 };
    case "clip-up":
      return { clipPath: "inset(0 0 100% 0)", opacity: 1, y: 0 };
    case "stagger-grid":
      return { opacity: 0, y: 18, scale: 0.985 };
    default:
      return { opacity: 0, y: 16, x: 0 };
  }
}

function buildToVars(preset: RevealPreset): gsap.TweenVars {
  switch (preset) {
    case "fade-left":
    case "fade-right":
      return { opacity: 1, x: 0 };
    case "scale-up":
      return { opacity: 1, scale: 1, y: 0 };
    case "clip-up":
      return { clipPath: "inset(0 0 0% 0)" };
    case "stagger-grid":
      return { opacity: 1, y: 0, scale: 1 };
    default:
      return { opacity: 1, y: 0 };
  }
}
