"use client";

import { useState } from "react";
import { artUrl, type ArtSize } from "@/lib/format";

const TINTS = ["#E8EAFE", "#EDEEF2", "#F3F0D2", "#E4EEF0", "#F0E6EA", "#E6EDE4"];

/** Picks a stable tint from the name so each missing cover still looks distinct. */
function tintFor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return TINTS[Math.abs(hash) % TINTS.length];
}

interface ArtworkProps {
  art: string | null;
  name: string;
  size?: number;
  imageSize?: ArtSize;
  className?: string;
}

/** Album artwork with a lettered fallback when there is no image or it fails to load. */
export function Artwork({ art, name, size = 44, imageSize = "174s", className = "" }: ArtworkProps) {
  const [failed, setFailed] = useState(false);
  const url = failed ? null : artUrl(art, imageSize);
  const letter = (name.trim()[0] ?? "?").toUpperCase();
  return (
    <div
      className={`relative shrink-0 overflow-hidden rounded-[3px] bg-wash ${className}`}
      style={{ width: size, height: size, background: url ? undefined : tintFor(name) }}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          width={size}
          height={size}
          className="h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="flex h-full w-full items-center justify-center font-display font-bold text-ink/60" style={{ fontSize: size * 0.42 }}>
          {letter}
        </span>
      )}
    </div>
  );
}
