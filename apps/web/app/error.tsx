"use client";

import { useEffect } from "react";
import { StatusPage } from "@/shared/ui/StatusPage";

export default function ErrorPage({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return <StatusPage kind="error" onRetry={retry} />;
}
