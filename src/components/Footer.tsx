"use client";

import Link from "next/link";
import { useGsapReveal } from "@/hooks/useGsapReveal";

const links = {
  Product: [
    { label: "How it works", href: "#how-it-works" },
    { label: "Features", href: "#features" },
    { label: "Workspace preview", href: "#product-preview" },
    { label: "FAQ", href: "#faq" },
  ],
  Company: [
    { label: "About", href: "/about" },
    { label: "Blog", href: "/blog" },
    { label: "Careers", href: "/careers" },
  ],
  Resources: [
    { label: "Resume guide", href: "/guides/resume" },
    { label: "Interview tips", href: "/guides/interview" },
    { label: "Job search playbook", href: "/guides/job-search" },
  ],
  Connect: [
    { label: "Twitter / X", href: "https://twitter.com" },
    { label: "LinkedIn", href: "https://linkedin.com" },
    { label: "Contact", href: "/contact" },
  ],
};

export function Footer() {
  const footerRef = useGsapReveal<HTMLElement>({
    preset: "fade-up",
    single: true,
    duration: 0.48,
    start: "top 98%",
  });

  return (
    <footer ref={footerRef} className="bg-[#0F1117] pt-14 pb-10 sm:pt-20 sm:pb-12 text-white border-t border-white/10">
      <div className="max-w-[1140px] mx-auto px-4 sm:px-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 sm:gap-8 mb-10 sm:mb-14">
          <div>
            <Link
              href="/"
              className="block text-[clamp(2.25rem,11vw,4.5rem)] font-bold tracking-tight text-white leading-none hover:text-white/85 transition-colors"
            >
              HUNT DECK
            </Link>
            <p className="text-[15px] text-white/65 mt-3 max-w-sm">
              Smarter job matching, tailored application packs, and role-specific interview prep.
            </p>
          </div>
          <div className="text-left md:text-right">
            <span className="text-[12px] font-mono text-white/45 block">VERSION 2.0</span>
            <span className="text-[13px] font-serif italic text-white/80">From search to offer</span>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-8 sm:gap-10 mb-10 sm:mb-14 border-t border-white/10 pt-10 sm:pt-12">
          {Object.entries(links).map(([category, items]) => (
            <div key={category}>
              <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-white/45 mb-3">
                {category}
              </p>
              <ul className="space-y-1">
                {items.map((item) => (
                  <li key={item.label}>
                    <Link
                      href={item.href}
                      className="inline-flex min-h-10 items-center text-[14px] text-white/65 hover:text-white transition-colors font-medium"
                    >
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="border-t border-white/10 pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left">
          <p className="text-[13px] text-white/45">
            &copy; {new Date().getFullYear()} Hunt Deck. All rights reserved.
          </p>
          <div className="flex items-center gap-6">
            <Link href="/privacy" className="inline-flex min-h-10 items-center text-[13px] text-white/45 hover:text-white transition-colors">
              Privacy Policy
            </Link>
            <Link href="/terms" className="inline-flex min-h-10 items-center text-[13px] text-white/45 hover:text-white transition-colors">
              Terms of Service
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
