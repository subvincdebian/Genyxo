import { DownloadPage, downloadMetadata } from "@/pages/download";

export const metadata = downloadMetadata();

export default function Page() {
  return <DownloadPage />;
}
