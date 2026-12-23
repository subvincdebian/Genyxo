"use client";

import { LanguageProvider } from "@/shared/i18n";
import { StatusPage } from "@/shared/ui/StatusPage";

export default function GlobalError({ retry }: { retry: () => void }) {
  return (
    <html lang="en">
      <body>
        <title>Genyxo</title>
        <LanguageProvider>
          <StatusPage kind="error" onRetry={retry} standalone />
        </LanguageProvider>
      </body>
    </html>
  );
}
