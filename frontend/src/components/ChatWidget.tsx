"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { X, Send, Bot, User, Loader2, Sparkles, ChevronDown, RefreshCw, Headset, CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePublicCapabilities } from "@/context/PublicCapabilitiesContext";
import { isPreviewAllowedHref } from "@/lib/preview-policy";

interface Message {
  role: "user" | "assistant";
  content: string;
  actionLink?: string | null;
  actionLabel?: string | null;
  handoffSuggested?: boolean;
  error?: boolean;
}

const INITIAL_EN: Message = {
  role: "assistant",
  content:
    "Namaste! Welcome to SKP Sainik Public School.\n\nI can help you with:\n• Admissions & Published Fees\n• Calendar & Notices\n• Contact Info & Office Requests\n\nWhat would you like to know?",
};

const INITIAL_HI: Message = {
  role: "assistant",
  content:
    "नमस्ते! SKP सैनिक पब्लिक स्कूल में आपका स्वागत है।\n\nमैं आपकी मदद कर सकता हूँ:\n• प्रवेश एवं प्रकाशित शुल्क\n• कैलेंडर व सूचनाएँ\n• कार्यालय संपर्क व अनुरोध\n\nआप क्या जानना चाहते हैं?",
};

function MessageContent({ content }: { content: string }) {
  return (
    <span>
      {content.split("\n").map((line, i, arr) => (
        <span key={i}>
          {line}
          {i < arr.length - 1 && <br />}
        </span>
      ))}
    </span>
  );
}

export default function ChatWidget() {
  const { informationalPreview } = usePublicCapabilities();
  const [isOpen, setIsOpen] = useState(false);
  const [locale, setLocale] = useState<"en" | "hi" | "hinglish">("en");
  const [message, setMessage] = useState("");
  const [history, setHistory] = useState<Message[]>([INITIAL_EN]);
  const [menuState, setMenuState] = useState<Record<string, unknown> | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // Consented office follow-up handoff form
  const [showHandoff, setShowHandoff] = useState(false);
  const [handoffForm, setHandoffForm] = useState({ name: "", phone: "", department: "office", summary: "", consent: false });
  const [handoffRef, setHandoffRef] = useState<string | null>(null);
  const [handoffError, setHandoffError] = useState("");
  const [handoffBusy, setHandoffBusy] = useState(false);
  const handoffKeyRef = useRef<string>("");

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
      setTimeout(() => inputRef.current?.focus(), 200);
    }
  }, [history, isOpen, showHandoff]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) setIsOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen]);

  const handleSend = async (overrideText?: string) => {
    const trimmed = (overrideText ?? message).trim();
    if (!trimmed || isLoading) return;
    if (!overrideText) setMessage("");
    setHistory((prev) => [...prev, { role: "user", content: trimmed }]);
    setIsLoading(true);

    try {
      const response = await fetch("/api/v1/bot/respond", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: trimmed, locale, menuState }),
      });
      const data = (await response.json().catch(() => null)) as {
        success?: boolean;
        reply?: string;
        message?: string;
        actionLink?: string | null;
        actionLabel?: string | null;
        handoffSuggested?: boolean;
        menuState?: Record<string, unknown> | null;
      } | null;

      if (response.ok && data?.success && typeof data.reply === "string") {
        const rawLink = typeof data.actionLink === "string" && data.actionLink.startsWith("/") ? data.actionLink : null;
        const safeLink = rawLink && (!informationalPreview || isPreviewAllowedHref(rawLink)) ? rawLink : null;
        setMenuState(data.menuState ?? null);
        setHistory((prev) => [
          ...prev,
          {
            role: "assistant",
            content: data.reply!,
            actionLink: safeLink,
            actionLabel: safeLink && typeof data.actionLabel === "string" ? data.actionLabel : null,
            handoffSuggested: informationalPreview ? false : Boolean(data.handoffSuggested),
          },
        ]);
      } else {
        setHistory((prev) => [
          ...prev,
          { role: "assistant", content: data?.message || "Sorry, I couldn't get a response. Please try again.", error: true },
        ]);
      }
    } catch {
      setHistory((prev) => [
        ...prev,
        { role: "assistant", content: "I'm having trouble connecting right now. Please try again or visit Contact.", error: true },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const submitHandoff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (informationalPreview) return;
    setHandoffError("");
    if (!handoffForm.consent) {
      setHandoffError("Please tick consent so the school office may follow up.");
      return;
    }
    if (!handoffKeyRef.current) handoffKeyRef.current = `hf-${crypto.randomUUID()}`;
    setHandoffBusy(true);
    try {
      const r = await fetch("/api/v1/bot/handoffs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          consentRecorded: handoffForm.consent,
          locale,
          topic: handoffForm.department,
          department: handoffForm.department,
          contactName: handoffForm.name,
          contactPhone: handoffForm.phone || undefined,
          summary: handoffForm.summary,
          idempotencyKey: handoffKeyRef.current,
        }),
      });
      const j = (await r.json().catch(() => null)) as { success?: boolean; message?: string; handoff?: { handoff_ref?: string } } | null;
      if (!r.ok || !j?.success) {
        setHandoffError(j?.message || "Could not submit your request. Please visit the Contact page.");
        return;
      }
      setHandoffRef(j.handoff?.handoff_ref || "SKP-REQ");
      setHandoffForm({ name: "", phone: "", department: "office", summary: "", consent: false });
      handoffKeyRef.current = "";
    } finally {
      setHandoffBusy(false);
    }
  };

  const handleReset = () => {
    setHistory([locale === "hi" ? INITIAL_HI : INITIAL_EN]);
    setMenuState(null);
    setMessage("");
    setShowHandoff(false);
    setHandoffRef(null);
    setHandoffError("");
    inputRef.current?.focus();
  };

  const switchLocale = (next: "en" | "hi" | "hinglish") => {
    setLocale(next);
    setMenuState(null);
    setHistory([next === "hi" ? INITIAL_HI : INITIAL_EN]);
  };

  return (
    <div className="fixed bottom-3 right-3 lg:bottom-6 lg:right-6 z-[9999] print:hidden">
      <AnimatePresence>
        {isOpen && (
          <motion.div
            role="dialog"
            aria-label="SKP School Assistant"
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.16 }}
            className="absolute bottom-14 right-0 lg:bottom-16 w-[calc(100vw-1.5rem)] max-w-[390px] h-[min(520px,calc(100dvh-6rem))] bg-white rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
          >
            <div className="p-3.5 bg-primary text-white flex items-center justify-between gap-2 flex-shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-gold-500/20 flex items-center justify-center text-gold-500 border border-gold-500/30 shrink-0">
                  <Bot size={18} aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-heading font-bold text-sm leading-none truncate">SKP Assistant</h3>
                  <p className="text-[10px] text-white/75 mt-1">School-run • No external AI</p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <select
                  aria-label="Assistant language"
                  value={locale}
                  onChange={(e) => switchLocale(e.target.value as "en" | "hi" | "hinglish")}
                  className="h-8 rounded-lg bg-white/15 text-white text-[11px] font-semibold px-1.5 border border-white/20 outline-none"
                >
                  <option value="en" className="text-slate-900">EN</option>
                  <option value="hinglish" className="text-slate-900">Hinglish</option>
                  <option value="hi" className="text-slate-900">हिन्दी</option>
                </select>
                <button type="button" onClick={handleReset} aria-label="Start new conversation" title="Reset chat" className="p-1.5 hover:bg-white/10 rounded-lg text-white/80 hover:text-white">
                  <RefreshCw size={15} />
                </button>
                <button type="button" onClick={() => setIsOpen(false)} aria-label="Minimise assistant" className="p-1.5 hover:bg-white/10 rounded-lg">
                  <ChevronDown size={18} />
                </button>
              </div>
            </div>

            <div className="flex-grow overflow-y-auto p-3.5 space-y-3 bg-slate-50/70">
              {history.map((msg, i) => (
                <div key={i} className={cn("flex gap-2", msg.role === "user" ? "flex-row-reverse" : "flex-row")}>
                  <div className={cn("w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-1", msg.role === "user" ? "bg-primary text-white" : msg.error ? "bg-red-100 text-red-600" : "bg-gold-500 text-primary")}>
                    {msg.role === "user" ? <User size={14} aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
                  </div>
                  <div className={cn("px-3.5 py-2.5 rounded-2xl text-[13px] leading-relaxed max-w-[82%] shadow-sm break-words", msg.role === "user" ? "bg-primary text-white rounded-tr-none" : msg.error ? "bg-red-50 text-red-700 border border-red-200 rounded-tl-none" : "bg-white text-slate-800 border border-slate-200 rounded-tl-none")}>
                    <MessageContent content={msg.content} />
                    {(msg.actionLink || (!informationalPreview && msg.handoffSuggested)) && (
                      <div className="mt-2 pt-2 border-t border-slate-100 flex flex-wrap gap-2">
                        {msg.actionLink && (!informationalPreview || isPreviewAllowedHref(msg.actionLink)) && (
                          <Link
                            href={msg.actionLink}
                            onClick={() => setIsOpen(false)}
                            className="inline-flex items-center px-2.5 py-1 rounded-lg bg-slate-100 text-[11px] font-bold text-primary hover:bg-slate-200"
                          >
                            {msg.actionLabel || "Open school page"} →
                          </Link>
                        )}
                        {!informationalPreview && msg.handoffSuggested && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowHandoff(true);
                              setHandoffRef(null);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-primary/25 text-[11px] font-bold text-primary hover:bg-primary/5"
                          >
                            <Headset size={12} aria-hidden="true" /> Request office follow-up
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {!informationalPreview && showHandoff && (
                <div className="bg-white rounded-2xl border border-slate-200 p-3.5 space-y-2.5 shadow-sm">
                  {handoffRef ? (
                    <div className="text-xs text-emerald-800 flex items-start gap-2">
                      <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">Request received: {handoffRef}</p>
                        <p className="mt-0.5">The school office will review your note. Keep this reference number.</p>
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={submitHandoff} className="space-y-2">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-bold text-primary">Request office follow-up</p>
                        <button type="button" onClick={() => setShowHandoff(false)} className="text-[11px] text-slate-500 underline">Cancel</button>
                      </div>
                      {handoffError && <p role="alert" className="text-[11px] text-red-700">{handoffError}</p>}
                      <input required placeholder="Your name" value={handoffForm.name} onChange={(e) => setHandoffForm({ ...handoffForm, name: e.target.value })} className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 text-xs" />
                      <input placeholder="Phone (optional, masked for privacy)" value={handoffForm.phone} onChange={(e) => setHandoffForm({ ...handoffForm, phone: e.target.value })} className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 text-xs" />
                      <select aria-label="Department" value={handoffForm.department} onChange={(e) => setHandoffForm({ ...handoffForm, department: e.target.value })} className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-300 text-xs bg-white">
                        <option value="office">School Office</option>
                        <option value="admissions">Admissions</option>
                        <option value="finance">Fees &amp; Accounts</option>
                        <option value="transport">Transport</option>
                        <option value="academics">Academics</option>
                      </select>
                      <textarea required rows={2} placeholder="How can our office help? (Do not share passwords or Aadhaar.)" value={handoffForm.summary} onChange={(e) => setHandoffForm({ ...handoffForm, summary: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs" />
                      <label className="flex items-start gap-2 text-[11px] text-slate-700">
                        <input type="checkbox" checked={handoffForm.consent} onChange={(e) => setHandoffForm({ ...handoffForm, consent: e.target.checked })} className="mt-0.5" />
                        <span>I agree to share these details with the school office for this enquiry.</span>
                      </label>
                      <button type="submit" disabled={handoffBusy} className="w-full min-h-[38px] rounded-lg bg-primary text-white text-xs font-semibold disabled:opacity-50">
                        {handoffBusy ? "Sending…" : "Submit Request"}
                      </button>
                    </form>
                  )}
                </div>
              )}

              {isLoading && (
                <div className="flex gap-2">
                  <div className="w-7 h-7 rounded-lg bg-gold-500 text-primary flex items-center justify-center">
                    <Loader2 size={14} className="animate-spin" />
                  </div>
                  <div className="px-3.5 py-2.5 rounded-2xl bg-white border border-slate-200 text-xs text-slate-500">Checking published school info…</div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            <div className="p-2.5 bg-white border-t border-slate-200 space-y-2 flex-shrink-0">
              <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                {["Admissions", "Fees", "Calendar", "Contact"].map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => handleSend(chip)}
                    className="shrink-0 px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-primary"
                  >
                    {chip}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  ref={inputRef}
                  type="text"
                  maxLength={500}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      handleSend();
                    }
                  }}
                  placeholder={locale === "hi" ? "प्रवेश, शुल्क या सूचना पूछें..." : "Ask about admissions, fees, calendar..."}
                  aria-label="Type your question"
                  disabled={isLoading}
                  className="flex-grow min-w-0 px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-[13px] outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => handleSend()}
                  disabled={!message.trim() || isLoading}
                  aria-label="Send message"
                  className="p-2.5 bg-primary text-white rounded-xl hover:bg-gold-500 hover:text-primary transition-colors disabled:opacity-40 shrink-0"
                >
                  <Send size={16} />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <motion.button
        onClick={() => setIsOpen(!isOpen)}
        whileHover={{ scale: 1.06 }}
        whileTap={{ scale: 0.94 }}
        className="w-11 h-11 lg:w-14 lg:h-14 bg-primary rounded-2xl shadow-2xl flex items-center justify-center border-2 border-gold-500/30 relative overflow-hidden"
        aria-label={isOpen ? "Close chat" : "Open chat"}
        aria-expanded={isOpen}
      >
        <AnimatePresence mode="wait">
          {isOpen ? (
            <motion.div key="close" initial={{ rotate: -90, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} exit={{ rotate: 90, opacity: 0 }}>
              <X size={24} className="text-gold-500" />
            </motion.div>
          ) : (
            <motion.div key="open" initial={{ rotate: 90, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} exit={{ rotate: -90, opacity: 0 }} className="w-full h-full flex items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/bot-icon-128.webp"
                srcSet="/images/bot-icon-128.webp 128w, /images/bot-icon-256.webp 256w"
                sizes="64px"
                alt="Chat with SKP Assistant"
                width={64}
                height={64}
                className="w-full h-full object-cover"
              />
            </motion.div>
          )}
        </AnimatePresence>
      </motion.button>
    </div>
  );
}
