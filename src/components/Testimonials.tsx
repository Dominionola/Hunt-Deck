"use client";

import { Star, CheckCircle } from "@phosphor-icons/react";
import { useGsapReveal } from "@/hooks/useGsapReveal";

const testimonials = [
  {
    name: "Tobi A.",
    role: "Software Engineer",
    location: "Abuja",
    initial: "T",
    quote:
      "Hunt Deck tailored my resume perfectly for a Senior Frontend role. I got the interview the next day. It completely removed the anxiety of rewriting my CV.",
    highlight: false,
    outcome: "Landed Senior Frontend Role",
  },
  {
    name: "Sarah M.",
    role: "Product Manager",
    location: "London",
    initial: "S",
    quote:
      "The interview prep is uncanny. It asked me three behavioral questions that actually came up word-for-word in my final round. Worth every penny.",
    highlight: true,
    outcome: "3 Callbacks in 1 Week",
  },
  {
    name: "David K.",
    role: "Marketing Director",
    location: "Remote",
    initial: "D",
    quote:
      "I was pivoting industries and struggling to position myself. The tailored cover letters bridged the gap flawlessly. Saved me 15+ hours of manual labor.",
    highlight: false,
    outcome: "Successfully Switched Industries",
  },
];

export function Testimonials() {
  const headerRef = useGsapReveal<HTMLDivElement>({
    preset: "fade-up",
    single: true,
    duration: 0.52,
    start: "top 90%",
  });
  const gridRef = useGsapReveal<HTMLDivElement>({
    preset: "stagger-grid",
    staggerSelector: ".testimonial-card",
    staggerAmount: 0.08,
    duration: 0.56,
    start: "top 88%",
  });

  return (
    <section className="py-14 sm:py-24 bg-white border-b border-[#E5E1D8]/60">
      <div className="max-w-[1140px] mx-auto px-4 sm:px-6">
        <div ref={headerRef} className="text-center mb-8 sm:mb-16">
          <span className="text-xs font-semibold uppercase tracking-[0.08em] text-[#2D5F8A] inline-block px-3 py-1 rounded-full bg-[#FAF7F0] border border-[#E5E1D8] mb-4">
            Testimonials
          </span>
          <h2
            className="text-3xl sm:text-5xl font-bold text-[#16213A] leading-[1.12] tracking-[-0.02em]"
            style={{ textWrap: "balance" }}
          >
            Real job seekers. <span className="font-serif italic font-normal text-[#2D5F8A]">Real results.</span>
          </h2>
        </div>

        <div
          ref={gridRef}
          className="flex overflow-x-auto snap-x snap-mandatory gap-4 -mx-4 px-4 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:grid md:grid-cols-3 md:gap-6 md:mx-0 md:px-0 md:pb-0 md:overflow-visible"
        >
          {testimonials.map((t) => (
            <div
              key={t.name}
              className={`testimonial-card w-[84vw] max-w-[340px] shrink-0 snap-center md:w-auto md:max-w-none p-5 sm:p-8 rounded-2xl border flex flex-col justify-between transition-[transform,box-shadow] duration-250 ease-out hover:-translate-y-1 ${
                t.highlight
                  ? "bg-[#16213A] border-[#16213A] text-white shadow-xl shadow-[#16213A]/15 hover:shadow-2xl"
                  : "bg-[#FAF7F0] border-[#E5E1D8] hover:shadow-lg hover:shadow-[#16213A]/8"
              }`}
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-6">
                  <div className="flex items-center gap-1" aria-label="5 out of 5 stars">
                    {Array.from({ length: 5 }).map((_, si) => (
                      <Star
                        key={si}
                        weight="fill"
                        size={14}
                        className={t.highlight ? "text-amber-400" : "text-amber-500"}
                      />
                    ))}
                  </div>
                  <span
                    className={`text-xs font-bold px-2.5 py-0.5 rounded-full inline-flex items-center gap-1 ${
                      t.highlight
                        ? "bg-white/15 text-white border border-white/20"
                        : "bg-white text-[#2D5F8A] border border-[#E5E1D8]"
                    }`}
                  >
                    <CheckCircle size={12} weight="fill" />
                    {t.outcome}
                  </span>
                </div>

                <p
                  className={`text-base leading-relaxed mb-8 font-normal ${
                    t.highlight ? "text-white/90" : "text-[#16213A]"
                  }`}
                >
                  &ldquo;{t.quote}&rdquo;
                </p>
              </div>

              <div className="flex items-center gap-3.5 pt-4 border-t border-current/10">
                <div
                  className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0 ${
                    t.highlight
                      ? "bg-white/15 text-white border border-white/20"
                      : "bg-white text-[#16213A] border border-[#E5E1D8]"
                  }`}
                >
                  {t.initial}
                </div>
                <div>
                  <p className={`font-bold text-sm ${t.highlight ? "text-white" : "text-[#16213A]"}`}>
                    {t.name}
                  </p>
                  <p className={`text-xs font-medium ${t.highlight ? "text-white/65" : "text-[#5B6478]"}`}>
                    {t.role} &middot; {t.location}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
