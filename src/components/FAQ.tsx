"use client";

import { useState } from "react";
import { Plus } from "@phosphor-icons/react";
import { useGsapReveal } from "@/hooks/useGsapReveal";
import { cx } from "@/utils/cx";

const faqs = [
  {
    q: "How does the pricing work?",
    a: "Hunt Deck offers a free tier that lets you upload your resume and explore matched jobs. Paid plans unlock tailored resume generation, cover letters, interview prep, and pipeline tracking. Cancel anytime — no lock-in.",
  },
  {
    q: "How does job matching actually work?",
    a: "We parse your resume to extract skills, experience, seniority, and role trajectory, then score live job listings against your profile using semantic embeddings, keyword alignment, experience fit, and location match.",
  },
  {
    q: "Is my resume data private?",
    a: "Yes. Your resume is stored securely and is never shared with third parties or used to train AI models. You can delete your data at any time from your account settings.",
  },
  {
    q: "Can I cancel anytime?",
    a: "Absolutely. There are no long-term commitments. Cancel from your dashboard in seconds — your data is retained for 30 days after cancellation in case you change your mind.",
  },
  {
    q: "What job boards and company pages do you pull from?",
    a: "Hunt Deck ingests verified postings directly from Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee, remote feeds, and official company & university career pages — prioritizing fresh direct employer roles over expired listings.",
  },
];

export function FAQ() {
  const [open, setOpen] = useState<number | null>(0);

  const headerRef = useGsapReveal<HTMLDivElement>({
    preset: "fade-up",
    single: true,
    duration: 0.52,
    start: "top 90%",
  });

  const listRef = useGsapReveal<HTMLDivElement>({
    preset: "stagger-grid",
    staggerSelector: ".faq-item",
    staggerAmount: 0.06,
    duration: 0.5,
    start: "top 88%",
  });

  return (
    <section id="faq" className="py-14 sm:py-24 bg-white border-b border-[#E5E1D8]/60">
      <div className="max-w-[780px] mx-auto px-4 sm:px-6">
        <div ref={headerRef} className="text-center mb-8 sm:mb-16">
          <span className="text-xs font-semibold uppercase tracking-[0.08em] text-[#2D5F8A] inline-block px-3 py-1 rounded-full bg-[#FAF7F0] border border-[#E5E1D8] mb-4">
            FAQ
          </span>
          <h2 className="text-3xl sm:text-5xl font-bold text-[#16213A] leading-[1.12] tracking-[-0.02em]">
            Common <span className="font-serif italic font-normal text-[#2D5F8A]">questions</span>
          </h2>
        </div>

        <div ref={listRef} className="space-y-3.5">
          {faqs.map((faq, i) => {
            const isOpen = open === i;
            return (
              <div
                key={faq.q}
                className={cx(
                  "faq-item rounded-2xl border transition-colors duration-200 overflow-hidden",
                  isOpen
                    ? "border-[#2D5F8A]/40 bg-[#FAF7F0]/70 shadow-sm"
                    : "border-[#E5E1D8] bg-[#FAF7F0]/30 hover:border-[#2D5F8A]/30 hover:bg-[#FAF7F0]/55"
                )}
              >
                <button
                  type="button"
                  id={`faq-${i}`}
                  className="w-full min-h-14 flex items-center justify-between gap-4 px-5 py-4 sm:px-6 sm:py-5 text-left group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2D5F8A] focus-visible:ring-inset rounded-2xl"
                  onClick={() => setOpen(isOpen ? null : i)}
                  aria-expanded={isOpen}
                  aria-controls={`faq-answer-${i}`}
                >
                  <span
                    className={cx(
                      "text-base sm:text-lg font-bold transition-colors duration-150",
                      isOpen ? "text-[#2D5F8A]" : "text-[#16213A] group-hover:text-[#2D5F8A]"
                    )}
                  >
                    {faq.q}
                  </span>
                  <span
                    aria-hidden="true"
                    className={cx(
                      "shrink-0 w-9 h-9 rounded-full border flex items-center justify-center transition-[transform,background-color,color,border-color] duration-200 ease-out",
                      isOpen
                        ? "rotate-45 bg-[#16213A] text-white border-[#16213A]"
                        : "bg-white border-[#E5E1D8] text-[#16213A] group-hover:border-[#2D5F8A]/40"
                    )}
                  >
                    <Plus size={14} weight="bold" />
                  </span>
                </button>

                {/* GPU-smooth CSS grid-template-rows accordion — zero height:auto layout jitter */}
                <div
                  id={`faq-answer-${i}`}
                  role="region"
                  aria-labelledby={`faq-${i}`}
                  className={cx(
                    "grid transition-[grid-template-rows,opacity] duration-250 ease-out",
                    isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                  )}
                >
                  <div className="overflow-hidden">
                    <div className="px-5 pb-5 pt-2 sm:px-6 sm:pb-6 text-sm sm:text-base text-[#5B6478] leading-relaxed border-t border-[#E5E1D8]/50 bg-white">
                      {faq.a}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
