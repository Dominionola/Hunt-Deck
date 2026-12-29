"use client";

import React, { Suspense, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Lock,
  EnvelopeSimple,
  ArrowRight,
  SpinnerGap,
  WarningCircle,
  CheckCircle,
  Eye,
  EyeSlash,
  ShieldCheck,
} from "@phosphor-icons/react";
import { toast } from "@/components/base/toast/toast";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const confirmationStatus = searchParams.get("confirmation");
  const emailInputRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState(searchParams.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [emailNotConfirmed, setEmailNotConfirmed] = useState(confirmationStatus === "failed");
  const [isResending, setIsResending] = useState(false);
  const [infoMessage, setInfoMessage] = useState<string | null>(
    confirmationStatus === "verified"
      ? "Email verified! Because you opened the link in another app or browser, enter your email and password below to sign in."
      : null
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(
    confirmationStatus === "failed"
      ? "This confirmation link is invalid or has already been used. If you already verified your email, enter your email and password below to sign in — otherwise enter your email and resend a fresh link."
      : null
  );

  const handleResendConfirmation = async () => {
    if (!email.trim() || isResending) {
      setErrorMessage("Enter your email address below first, then click Resend verification email.");
      emailInputRef.current?.focus();
      return;
    }
    setIsResending(true);
    try {
      const res = await fetch("/api/auth/resend-confirmation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = (await res.json()) as { error?: string; message?: string };
      if (!res.ok) {
        setErrorMessage(data.error || "Unable to resend confirmation email.");
      } else {
        setErrorMessage(null);
        setInfoMessage(
          data.message ||
            `If ${email.trim()} still needs verification, a fresh link has been sent. If you already clicked an earlier link, your email is confirmed — sign in with your password below.`
        );
        toast.success("Verification Check Sent", {
          description: `If ${email.trim()} is still unconfirmed, check your inbox and spam folder. Otherwise, sign in below.`,
        });
      }
    } catch {
      setErrorMessage("Network error while resending confirmation link.");
    } finally {
      setIsResending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setInfoMessage(null);
    setEmailNotConfirmed(false);

    if (!email || !password) {
      setErrorMessage("Please enter both your email and password.");
      return;
    }

    setIsLoading(true);

    try {
      const response = await fetch("/api/auth/sign-in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const data = (await response.json()) as {
        error?: string;
        emailNotConfirmed?: boolean;
        onboardingCompleted?: boolean;
      };

      if (!response.ok) {
        setErrorMessage(data.error || "Invalid email or password.");
        if (data.emailNotConfirmed) {
          setEmailNotConfirmed(true);
        }
        setIsLoading(false);
        return;
      }

      if (data.onboardingCompleted === false) {
        toast.success("Welcome!", {
          description: "Let's calibrate your career profile before entering Mission Control.",
        });
        router.push("/onboarding");
      } else {
        toast.success("Welcome back!", {
          description: "Authenticated securely with your Hunt Deck workspace.",
        });
        router.push("/dashboard");
      }
      router.refresh();
    } catch {
      setErrorMessage("Unable to connect to authentication services. Please retry.");
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF7F0] bg-[radial-gradient(ellipse_80%_80%_at_50%_-20%,rgba(45,95,138,0.07),rgba(250,247,240,0))] flex flex-col justify-center py-12 sm:px-6 lg:px-8 selection:bg-[#2D5F8A]/15 selection:text-[#16213A]">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        {/* Brand Mark */}
        <Link
          href="/"
          className="inline-flex items-center gap-2.5 group focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2D5F8A] rounded-xl px-2 py-1 transition-all"
        >
          <div className="w-10 h-10 rounded-xl bg-[#16213A] text-white flex items-center justify-center font-bold text-base shadow-sm group-hover:bg-[#0D1527] group-active:scale-[0.96] transition-all duration-150">
            HD
          </div>
          <span className="text-xl font-bold tracking-tight text-[#16213A]">
            Hunt Deck
          </span>
        </Link>

        <h1 className="mt-7 text-2xl sm:text-3xl font-bold text-[#16213A] tracking-tight">
          Sign in{" "}
          <span className="font-serif italic font-normal text-[#2D5F8A]">
            to your workspace
          </span>
        </h1>
        <p className="mt-2 text-xs sm:text-sm text-[#5B6478] max-w-sm mx-auto leading-relaxed">
          Access your mission control, tailored applications, and interview preparation.
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md px-4 sm:px-0">
        <div className="bg-white/95 backdrop-blur-md border border-[#E5E1D8] py-8 px-6 sm:px-10 shadow-[0_4px_24px_-4px_rgba(22,33,58,0.06),0_1px_2px_rgba(22,33,58,0.04)] rounded-3xl">
          {infoMessage && (
            <div
              role="status"
              className="mb-6 p-4 rounded-xl bg-emerald-50/90 border border-emerald-200/80 text-emerald-950 text-xs flex items-start gap-2.5 animate-in fade-in duration-150"
            >
              <CheckCircle size={18} weight="fill" className="shrink-0 mt-0.5 text-emerald-600" />
              <span className="leading-relaxed font-medium">{infoMessage}</span>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="mb-6 p-4 rounded-xl bg-rose-50/90 border border-rose-200/80 text-rose-900 text-xs space-y-2.5 animate-in fade-in duration-150"
            >
              <div className="flex items-start gap-2.5">
                <WarningCircle size={18} weight="fill" className="shrink-0 mt-0.5 text-rose-600" />
                <span className="leading-relaxed font-medium">{errorMessage}</span>
              </div>
              {emailNotConfirmed && (
                <button
                  type="button"
                  disabled={isResending}
                  onClick={() => void handleResendConfirmation()}
                  className="ml-6 inline-flex items-center min-h-[36px] px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-900 font-semibold hover:bg-rose-100/60 transition-colors cursor-pointer"
                >
                  {isResending ? "Sending..." : "Resend verification email"}
                </button>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="email"
                className="block text-xs font-semibold text-[#16213A] mb-1.5"
              >
                Work or personal email
              </label>
              <div className="relative rounded-xl">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#5B6478]">
                  <EnvelopeSimple size={18} />
                </div>
                <input
                  ref={emailInputRef}
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="alex@example.com"
                  className="block w-full pl-10 pr-3.5 py-3 text-sm text-[#16213A] bg-[#FAF7F0]/60 border border-[#E5E1D8] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2D5F8A]/20 focus:border-[#2D5F8A] focus:bg-white min-h-[46px] transition-all placeholder:text-[#5B6478]/60"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="password"
                  className="block text-xs font-semibold text-[#16213A]"
                >
                  Password
                </label>
              </div>
              <div className="relative rounded-xl">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#5B6478]">
                  <Lock size={18} />
                </div>
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="block w-full pl-10 pr-10 py-3 text-sm text-[#16213A] bg-[#FAF7F0]/60 border border-[#E5E1D8] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2D5F8A]/20 focus:border-[#2D5F8A] focus:bg-white min-h-[46px] transition-all placeholder:text-[#5B6478]/60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-[#5B6478] hover:text-[#16213A] focus:outline-none transition-colors"
                >
                  {showPassword ? <EyeSlash size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-white text-sm font-semibold bg-[#16213A] hover:bg-[#0D1527] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2D5F8A] focus-visible:ring-offset-2 min-h-[46px] transition-all duration-150 active:scale-[0.98] disabled:opacity-50 shadow-sm mt-3"
            >
              {isLoading ? (
                <>
                  <SpinnerGap size={18} className="animate-spin" />
                  <span>Signing in...</span>
                </>
              ) : (
                <>
                  <span>Sign In to Hunt Deck</span>
                  <ArrowRight size={16} weight="bold" />
                </>
              )}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-[#E5E1D8]/80 text-center">
            <p className="text-xs text-[#5B6478]">
              Don&apos;t have an account yet?{" "}
              <Link
                href="/signup"
                className="font-bold text-[#2D5F8A] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2D5F8A] rounded px-1 py-0.5"
              >
                Create an account
              </Link>
            </p>
          </div>
        </div>

        {/* Security Trust Note */}
        <div className="mt-6 flex items-center justify-center gap-2 text-[11px] text-[#5B6478]">
          <ShieldCheck size={15} weight="bold" className="text-[#2D5F8A]" />
          <span>Encrypted with Supabase Auth & short-lived session cookies</span>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return <Suspense fallback={<p className="text-body-regular text-text-secondary">Loading sign in...</p>}><LoginForm /></Suspense>;
}
