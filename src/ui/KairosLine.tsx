"use client";
/* Kairos speaking outside the chat (Home "says", Plan reads), drawn the same way the chat draws him:
   his small face beside each message, a soft pastel bubble whose colour says how urgent it is, and a typing indicator while he thinks. */
import type { ReactNode } from "react";
import { motion } from "motion/react";
import type { Face } from "@/lib/mood";

/** priority → pastel tone: red needs you now, amber is a move to make, blue a heads-up, green well done, plum his general word */
export type Tone = "flag" | "do" | "info" | "good" | "plain";
export const TONE: Record<Tone, string> = { flag: "#D0543F", do: "#C9861A", info: "#3E86B5", good: "#2E9A68", plain: "#8B456F" };

export function Face({ face, size = 32 }: { face: Face; size?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/brand/kairos-${face}.webp`} alt="" aria-hidden width={size} height={size} className="kc-face" style={{ width: size, height: size }} />
  );
}

export function KLine({ face, tone = "plain", label, note, actions, children, i = 0, tail = true }: {
  face: Face; tone?: Tone; label?: ReactNode; note?: ReactNode; actions?: ReactNode; children: ReactNode; i?: number; tail?: boolean;
}) {
  return (
    // done: it fades and folds its own height away while the ones below glide up into its place, no jump, no refresh
    <motion.div className="kc-row" layout="position" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0, marginTop: 0, overflow: "hidden", transition: { opacity: { duration: 0.18 }, height: { duration: 0.38, ease: [0.23, 1, 0.32, 1] }, marginTop: { duration: 0.38, ease: [0.23, 1, 0.32, 1] } } }}
      transition={{ duration: 0.32, ease: [0.23, 1, 0.32, 1], delay: i * 0.06, layout: { duration: 0.38, ease: [0.23, 1, 0.32, 1], delay: 0 } }}>
      <Face face={face} />
      <div className={`kc-bub ${tail ? "kc-tail" : ""}`} style={{ ["--k" as string]: TONE[tone] }}>
        {(label || actions) && (
          <div className="kc-head">
            <span className="kc-label">{label}{note && <span className="kc-note"> · {note}</span>}</span>
            {actions && <span className="kc-acts">{actions}</span>}
          </div>
        )}
        <div className="kc-text">{typeof children === "string" ? <Bold text={children} /> : children}</div>
      </div>
    </motion.div>
  );
}

/** three soft dots and a line of what he's doing, the way the chat shows him thinking */
export function KTyping({ text }: { text: string }) {
  return (
    <div className="kc-row">
      <Face face="thinking" />
      <div className="kc-bub kc-tail kc-typing" style={{ ["--k" as string]: TONE.plain }} aria-live="polite">
        <span className="kc-dots" aria-hidden><i /><i /><i /></span>
        <span key={text} className="kc-wait">{text}</span>
      </div>
    </div>
  );
}

/** **bold** in his words becomes real bold; nothing else from the model is treated as markup */
export function Bold({ text }: { text: string }) {
  return <>{text.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <b key={i}>{p.slice(2, -2)}</b> : <span key={i}>{p}</span>))}</>;
}
