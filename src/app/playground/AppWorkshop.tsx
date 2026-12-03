"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { AppWorkshop as Workshop } from "../../../compiler/src/react/workshop.mjs";
import { createWorkshopExecutor } from "../../../compiler/src/workshop-worker.mjs";
const execute = createWorkshopExecutor(
  () =>
    new Worker(new URL("./workshop.worker.ts", import.meta.url), {
      type: "module",
    }),
);
export function AppWorkshop() {
  const router = useRouter();
  useEffect(() => {
    // Preserve program links shared before the app workshop became the default.
    const openSharedProgram = () => {
      if (/^#code=[\w-]+$/.test(window.location.hash))
        router.replace(`/playground/programs${window.location.hash}`);
    };
    openSharedProgram();
    window.addEventListener("hashchange", openSharedProgram);
    return () => window.removeEventListener("hashchange", openSharedProgram);
  }, [router]);
  return <Workshop execute={execute} />;
}
