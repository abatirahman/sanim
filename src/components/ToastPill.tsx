import React from "react";
import { Check } from "lucide-react";

interface ToastPillProps {
  message: string | null;
}

export const ToastPill: React.FC<ToastPillProps> = ({ message }) => {
  const visible = Boolean(message);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-4">
      <div
        role="status"
        aria-live="polite"
        className={`sanim-toast-pill ${
          visible ? "is-visible" : "is-hidden"
        } flex items-center gap-2 px-4 py-2.5 rounded-full text-[14px] font-semibold shadow-xl`}
        style={{
          backgroundColor: "var(--sanim-accent)",
          color: "var(--sanim-accent-fg)",
        }}
      >
        <Check className="w-4 h-4 shrink-0" />
        <span className="truncate max-w-[310px]">{message ?? ""}</span>
      </div>
    </div>
  );
};
