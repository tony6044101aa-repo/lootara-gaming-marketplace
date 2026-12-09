import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

export function LootaraMark({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className={className}>
      <defs>
        <linearGradient
          id="lootara-mark"
          x1="6"
          y1="4"
          x2="44"
          y2="44"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#7CFF4E" />
          <stop offset="1" stopColor="#4D8DFF" />
        </linearGradient>
      </defs>
      <path
        d="M24 3.5 42.2 13v22L24 44.5 5.8 35V13L24 3.5Z"
        fill="none"
        stroke="url(#lootara-mark)"
        strokeWidth="2.4"
      />
      <path d="m24 12 8.5 5v10L24 32l-8.5-5V17L24 12Z" fill="url(#lootara-mark)" opacity=".18" />
      <path d="m24 16.2 4.9 2.9v5.8L24 27.8l-4.9-2.9v-5.8l4.9-2.9Z" fill="url(#lootara-mark)" />
      <path
        d="M24 3.5v8.5M42.2 13l-7.5 4.2M5.8 13l7.5 4.2"
        stroke="url(#lootara-mark)"
        strokeWidth="2"
      />
    </svg>
  );
}

/**
 * Site logo. Any image dropped at `public/logo.png` (or `public/logo.svg`
 * renamed to `logo.png`) automatically replaces the built-in SVG wordmark.
 * While no file exists, the generated neon mark is shown instead.
 */
export function LootaraLogo({ compact = false }: { compact?: boolean }) {
  const [imageState, setImageState] = useState<"loading" | "ready" | "missing">("loading");
  const imageRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const image = imageRef.current;
    if (!image) return;
    // The file may have finished loading before hydration attached onLoad.
    if (image.complete) {
      setImageState(image.naturalWidth > 0 ? "ready" : "missing");
    }
  }, []);

  const useImage = imageState === "ready";

  return (
    <Link
      to="/"
      className="group relative flex min-w-0 shrink items-center gap-2.5"
      aria-label="LOOTARA — início"
    >
      {!useImage && (
        <>
          <span className="relative">
            <span className="absolute inset-0 rounded-full bg-primary/20 blur-xl transition group-hover:bg-primary/30" />
            <LootaraMark className="relative h-9 w-9 transition group-hover:scale-105" />
          </span>
          {!compact && (
            <span className="flex flex-col leading-none">
              <span className="font-display text-xl font-bold tracking-[0.18em] text-foreground">
                LOOTARA
              </span>
              <span className="mt-1 text-[9px] font-medium tracking-[0.28em] text-muted-foreground">
                YOUR GAMING UNIVERSE
              </span>
            </span>
          )}
        </>
      )}
      <img
        ref={imageRef}
        src="/logo.png"
        alt="LOOTARA"
        onLoad={() => setImageState("ready")}
        onError={() => setImageState("missing")}
        className={
          useImage
            ? "h-10 w-auto max-w-[132px] object-contain mix-blend-screen transition group-hover:opacity-90 min-[480px]:h-11 min-[480px]:max-w-[160px] sm:h-12 sm:max-w-[220px]"
            : "pointer-events-none absolute h-px w-px opacity-0"
        }
      />
    </Link>
  );
}
