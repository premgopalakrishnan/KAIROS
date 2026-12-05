"use client";
/* The money guide's name, as set in Settings › Personality. Every label that names him reads it from here. */
import { useStore } from "@/lib/store";

export function useGuideName(): string {
  const { data } = useStore();
  const n = (data?.hh as unknown as { kairos_persona?: { name?: string } } | undefined)?.kairos_persona?.name?.trim();
  return n || "Kairos";
}
