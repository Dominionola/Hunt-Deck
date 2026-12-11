"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "@phosphor-icons/react";
import { useGsapReveal } from "@/hooks/useGsapReveal";

export function FinalCTA() {
  const contentRef = useGsapReveal<HTMLDivElement>({
    preset: "stagger-grid",
    staggerSelector: ".cta-stagger",
    staggerAmount: 0.08,
    duration: 0.55,
    start: "top 88%",
  });

  return (
    <section className="relative py-14 sm:py-32 overflow-hidden border-t border-[#E5E1D8]/60">
      <div className="absolute inset-0 z-0">
        <Image
          src="/assets/cta-meadow.jpg"
          alt="Lush wildflower meadow under an open sky"
          fill
          className="object-cover object-center"
          sizes="100vw"
        />
      </div>

      <div
        ref={contentRef}
        className="relative z-10 max-w-[760px] mx-4 sm:mx-auto px-5 py-7 sm:px-10 sm:py-12 text-center rounded-3xl border border-white/80 bg-white/85 backdrop-blur-md shadow-xl"
      >
        <div className="cta-stagger inline-block mb-4 sm:mb-6">
          <span className="text-xs font-semibold uppercase tracking-[0.08em] text-[#2D5F8A] inline-block px-3.5 py-1.5 rounded-full bg-[#FAF7F0] border border-[#E5E1D8]">
            Start your search today
          </span>
        </div>

        <h2
          className="cta-stagger text-3xl sm:text-6xl font-bold text-[#16213A] leading-[1.08] tracking-[-0.025em] mb-4 sm:mb-6"
          style={{ textWrap: "balance" }}
        >
          Your next job is{" "}
          <span className="font-serif italic font-normal text-[#2D5F8A]">
            closer than you think.
          </span>
        </h2>

        <p className="cta-stagger text-base sm:text-lg text-[#5B6478] max-w-lg mx-auto mb-7 sm:mb-10 leading-relaxed">
          Start free. No credit card required. Cancel anytime.
        </p>

        <div className="cta-stagger flex flex-col sm:flex-row items-center justify-center gap-4">
          <Link
            href="/signup"
            className="inline-flex min-h-12 w-full sm:w-auto px-8 items-center justify-center rounded-full bg-[#16213A] text-white text-base font-bold shadow-md gap-2 group hover:bg-[#0D1527] hover:-translate-y-0.5 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2D5F8A] focus-visible:ring-offset-2 transition-[transform,background-color] duration-150"
          >
            <span>Start for free</span>
            <ArrowRight size={16} weight="bold" className="transition-transform duration-150 group-hover:translate-x-1" />
          </Link>
        </div>
      </div>
    </section>
  );
}
