"use client";

import { motion } from "framer-motion";
import { Zap, Check, Loader2 } from "lucide-react";

import type { GeneratingState, GeneratingStage } from "./types";

export const GENERATION_STAGES: {
  key: GeneratingStage;
  label: string;
  description: string;
}[] = [
  {
    key: "enrich",
    label: "Analyzing your sources",
    description:
      "Scraping GitHub, website, and LinkedIn for context...",
  },
  {
    key: "research",
    label: "Researching your market",
    description:
      "Analyzing TAM, competitors, and ideal customer profiles...",
  },
  {
    key: "generate",
    label: "Generating your pitch",
    description:
      "Crafting 5 compelling slides tailored to your audience...",
  },
];

function PulsingOrb({
  active,
  complete,
}: {
  active: boolean;
  complete: boolean;
}) {
  return (
    <div className="relative flex items-center justify-center w-10 h-10">
      {active && !complete && (
        <div
          className="absolute inset-0 rounded-full animate-[orb-halo_2.2s_ease-in-out_infinite]"
          style={{ background: "var(--accent)" }}
          aria-hidden="true"
        />
      )}
      <div
        className={`relative z-10 w-10 h-10 rounded-full flex items-center justify-center${
          active && !complete ? " animate-[orb-pulse_1.2s_ease-in-out_infinite]" : ""
        }`}
        style={{
          background: complete
            ? "var(--teal)"
            : active
              ? "var(--accent)"
              : "var(--border)",
        }}
      >
        {complete ? (
          <Check
            className="w-5 h-5 text-white"
            aria-hidden="true"
          />
        ) : active ? (
          <Loader2
            className="w-5 h-5 text-white animate-spin"
            aria-hidden="true"
          />
        ) : (
          <div
            className="w-2.5 h-2.5 rounded-full"
            style={{ background: "var(--muted)" }}
            aria-hidden="true"
          />
        )}
      </div>
    </div>
  );
}

export function GeneratingScreen({
  state,
}: {
  state: GeneratingState;
}) {
  const stageIndex = GENERATION_STAGES.findIndex(
    (s) => s.key === state.stage
  );

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={{ duration: 0.5, ease: "easeOut" }}
      style={{ display: "flex", flexDirection: "column", gap: "40px" }}
      aria-live="polite"
      aria-atomic="true"
    >
      {/* Header */}
      <div className="text-center">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
          }}
        >
          <Zap
            className="w-12 h-12"
            style={{ color: "var(--accent)", marginBottom: "16px" }}
            aria-hidden="true"
          />
          <h1
            className="text-3xl sm:text-4xl font-bold"
            style={{ color: "var(--foreground)" }}
          >
            Crafting your{" "}
            <span style={{ color: "var(--accent)" }}>pitch</span>
          </h1>
          <p
            className="text-lg"
            style={{
              color: "var(--foreground)",
              opacity: 0.7,
              marginTop: "12px",
            }}
          >
            Hang tight — this takes about 30 seconds.
          </p>
        </motion.div>
      </div>

      {/* Progress stages */}
      <div
        role="list"
        aria-label="Generation progress"
        style={{ display: "flex", flexDirection: "column" }}
      >
        {GENERATION_STAGES.map((stage, i) => {
          const isComplete = i < stageIndex;
          const isActive = i === stageIndex;
          const isPending = i > stageIndex;

          return (
            <motion.div
              key={stage.key}
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.2 + i * 0.12 }}
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: "16px",
              }}
              role="listitem"
              aria-label={`${stage.label}: ${isComplete ? "completed" : isActive ? "in progress" : "pending"}`}
            >
              {/* Vertical connector + orb */}
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                }}
                aria-hidden="true"
              >
                <PulsingOrb active={isActive} complete={isComplete} />
                {i < GENERATION_STAGES.length - 1 && (
                  <motion.div
                    style={{
                      width: "2px",
                      height: "40px",
                      borderRadius: "1px",
                      background: isComplete
                        ? "var(--teal)"
                        : "var(--border)",
                    }}
                    animate={
                      isComplete
                        ? { background: "var(--teal)" }
                        : {}
                    }
                    transition={{ duration: 0.4 }}
                  />
                )}
              </div>

              {/* Label + description */}
              <div style={{ paddingTop: "8px" }}>
                <motion.p
                  className="text-base font-semibold"
                  style={{
                    color: isPending
                      ? "var(--muted)"
                      : "var(--foreground)",
                  }}
                  animate={
                    isActive ? { opacity: [0.8, 1, 0.8] } : {}
                  }
                  transition={
                    isActive
                      ? {
                          duration: 2,
                          repeat: Infinity,
                          ease: "easeInOut",
                        }
                      : {}
                  }
                >
                  {stage.label}
                  {isActive && (
                    <motion.span
                      animate={{ opacity: [0, 1, 0] }}
                      transition={{
                        duration: 1.5,
                        repeat: Infinity,
                      }}
                      aria-hidden="true"
                    >
                      ...
                    </motion.span>
                  )}
                </motion.p>
                <p
                  className="text-sm"
                  style={{
                    color: isPending
                      ? "var(--muted)"
                      : "var(--foreground)",
                    opacity: isPending ? 0.6 : 0.7,
                    marginTop: "2px",
                  }}
                >
                  {stage.description}
                </p>
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* Animated gradient bar at bottom */}
      <motion.div
        style={{
          height: "8px",
          borderRadius: "9999px",
          overflow: "hidden",
          background: "var(--border)",
        }}
        role="progressbar"
        aria-valuenow={stageIndex + 1}
        aria-valuemin={1}
        aria-valuemax={GENERATION_STAGES.length}
        aria-label={`Generation progress: stage ${stageIndex + 1} of ${GENERATION_STAGES.length}`}
      >
        <motion.div
          style={{
            height: "100%",
            borderRadius: "9999px",
            overflow: "hidden",
          }}
          animate={{
            width: `${((stageIndex + 1) / GENERATION_STAGES.length) * 100}%`,
          }}
          transition={{ width: { duration: 0.8, ease: "easeInOut" } }}
        >
          {/* 3x wide and slid with transform: compositor only, no repaint */}
          <div
            className="h-full will-change-transform animate-[bar-slide_5s_linear_infinite]"
            style={{
              width: "300%",
              background:
                "linear-gradient(90deg, var(--accent), var(--coral), var(--accent), var(--teal))",
            }}
          />
        </motion.div>
      </motion.div>
    </motion.div>
  );
}
